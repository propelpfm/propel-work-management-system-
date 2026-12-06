const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { PGlite } = require('@electric-sql/pglite');

(async () => {
  const db = new PGlite();
  let checks = 0;
  const check = (condition, message) => { assert.ok(condition, message); checks++; };
  const rows = async (sql, params = []) => (await db.query(sql, params)).rows;
  const scalar = async sql => Object.values((await rows(sql))[0])[0];
  try {
    await db.exec(`
      create role anon; create role authenticated; create role service_role bypassrls;
      create schema net;
      create function net.http_post(url text, headers jsonb, body jsonb, timeout_milliseconds integer) returns bigint language sql as 'select 1::bigint';
      create table public.profiles (id text primary key, email text, name text, role text, active boolean default true);
      insert into profiles (id,email,role) values
        ('fm','fm@example.test','facility_manager'),('proc','proc@example.test','procurement'),
        ('sup','sup@example.test','supervisor'),('md','md@example.test','admin'),('fin','fin@example.test','finance'),
        ('inactive','inactive@example.test','supervisor');
      update profiles set active=false where id='inactive';
      create table public.requests (id text primary key, request_number text, site_name text default 'Test site',
        priority text default 'medium',status text default 'REQUEST_CREATED',supervisor_received_at timestamptz,
        created_at timestamptz default now(),updated_at timestamptz default now(),sla_deadline timestamptz default now()+interval '1 day',sla_breached boolean default false);
    `);
    const migration = fs.readFileSync(path.join(__dirname, '../supabase/migrations/20261118000000_priority_workflow_email.sql'), 'utf8');
    await db.exec(migration);
    await db.exec(migration);
    await db.exec("insert into requests(id,request_number,priority) values ('disabled','TEST-0','critical')");
    check(await scalar('select count(*)::int from workflow_email_outbox') === 0, 'Disabled rollout must not queue emails');
    await db.exec('update workflow_email_settings set enabled=true, enabled_at=now()');
    await db.exec("insert into requests(id,request_number) values ('routine','TEST-1')");
    check(await scalar('select count(*)::int from workflow_email_outbox') === 0, 'Routine requests must not consume emails');
    await db.exec("insert into requests(id,request_number,priority) values ('urgent','TEST-2','critical')");
    check((await rows("select profile_id from workflow_email_outbox where request_id='urgent' order by profile_id")).map(row => row.profile_id).join(',') === 'md,proc', 'Urgent request routes only to Procurement and MD');
    await db.exec("update requests set status='PO_GENERATED', supervisor_received_at=now() where id='routine'");
    check((await rows("select profile_id from workflow_email_outbox where request_id='routine' order by profile_id")).map(row => row.profile_id).join(',') === 'md,sup', 'Supervisor and MD both receive approval-review alerts');
    await db.exec("update requests set status='SUPERVISOR_APPROVAL' where id='routine'");
    check(await scalar("select count(*)::int from workflow_email_outbox where request_id='routine'") === 2, 'Two status labels in the same approval stage must not double-email');
    await db.exec("update requests set updated_at=now() where id='routine'");
    check(await scalar("select count(*)::int from workflow_email_outbox where request_id='routine'") === 2, 'Non-status updates must not email');
    const job = (await rows("select id,delivery_token from workflow_email_outbox where request_id='routine' and profile_id='sup'"))[0];
    check((await rows('select claim_workflow_email($1,$2) as job', [job.id, '00000000-0000-0000-0000-000000000000']))[0].job === null, 'Wrong token must not claim or spend allowance');
    const claim = async item => (await rows('select claim_workflow_email($1,$2) as job', [item.id, item.delivery_token]))[0].job;
    const claimed = await claim(job);
    check(claimed?.to === 'sup@example.test' && claimed.attempt === 1, 'Claim supplies database-selected recipient and attempt');
    check(await claim(job) === null, 'Simultaneous/replayed delivery must not claim a leased job');
    check(await scalar('select attempts from workflow_email_daily_usage') === 1, 'A duplicate claim must not consume allowance');
    const finish = async (item, attempt, provider, retry) => (await rows('select finish_workflow_email($1,$2,$3,$4,$5,$6) as saved', [item.id, item.delivery_token, attempt, provider, retry, provider ? null : 'Provider returned HTTP 429']))[0].saved;
    check(await finish(job, 1, 'provider-1', false), 'Accepted delivery can be persisted');
    check(await claim(job) === null, 'Sent job cannot be resent');
    check(!await finish(job, 1, 'provider-again', false), 'Stale completion cannot overwrite terminal result');
    const inactiveJob = (await rows("select id,delivery_token from workflow_email_outbox where request_id='urgent' and profile_id='proc'"))[0];
    await db.exec("update profiles set active=false where id='proc'");
    check(await claim(inactiveJob) === null, 'Deactivated recipients must be suppressed');
    check(await scalar(`select state from workflow_email_outbox where id='${inactiveJob.id}'`) === 'cancelled', 'Suppression must remain auditable');
    await db.exec("update profiles set active=true where id='proc'");
    await db.exec("update requests set status='PAYMENT_PENDING' where id='routine'");
    const staleJob = (await rows("select id,delivery_token from workflow_email_outbox where request_id='routine' and profile_id='md'"))[0];
    check(await claim(staleJob) === null, 'Completed approval stages must not send stale alerts');
    await db.exec("update requests set status='PO_GENERATED', supervisor_received_at=now()+interval '1 second' where id='routine'");
    check(await scalar("select count(*)::int from workflow_email_outbox where request_id='routine'") === 4, 'A genuine new approval cycle may create new alerts');
    await db.exec("update requests set sla_deadline=now()-interval '1 hour', sla_breached=true where id='urgent'");
    check(await scalar("select count(*)::int from workflow_email_outbox where event_kind='overdue'") === 2, 'A new breach routes one escalation to Supervisor and MD');
    await db.exec("update requests set updated_at=now() where id='urgent'");
    check(await scalar("select count(*)::int from workflow_email_outbox where event_kind='overdue'") === 2, 'Unchanged breach must not repeatedly email');
    const retryJob = (await rows("select id,delivery_token from workflow_email_outbox where event_kind='overdue' and profile_id='sup'"))[0];
    check((await claim(retryJob))?.attempt === 1, 'Retry test starts with a claimed job');
    await finish(retryJob, 1, null, true);
    check(await claim(retryJob) === null, 'Backoff prevents immediate provider retry');
    await db.exec(`update workflow_email_outbox set next_attempt_at=now()-interval '1 second' where id='${retryJob.id}'`);
    check((await claim(retryJob))?.attempt === 2, 'Retriable failure is claimable after backoff');
    check(!await finish(retryJob, 1, 'stale-result', false), 'Old attempt cannot complete a newer attempt');
    await finish(retryJob, 2, null, true);
    await db.exec(`update workflow_email_outbox set next_attempt_at=now()-interval '1 second',first_attempt_at=now()-interval '23 hours' where id='${retryJob.id}'`);
    check(await claim(retryJob) === null, 'No retry outside provider idempotency safety window');
    await db.exec("insert into requests(id,request_number,sla_deadline) values ('scanner','TEST-SCAN',now()-interval '1 hour')");
    await db.exec("update requests set sla_deadline=now()-interval '1 hour' where id='disabled'");
    check(await scalar('select enqueue_overdue_workflow_emails()') === 2, 'Scheduler discovers new overdue requests without a browser update');
    check(await scalar('select enqueue_overdue_workflow_emails()') === 0, 'Repeated overdue scans do not duplicate escalation');
    check(await scalar("select count(*)::int from workflow_email_outbox where request_id='disabled'") === 0, 'Activation does not backfill historical requests');
    await db.exec('update workflow_email_daily_usage set attempts=80');
    const quotaJob = (await rows("select id,delivery_token from workflow_email_outbox where state='pending' and event_kind='approval' limit 1"))[0];
    check(await claim(quotaJob) === null, 'Daily cap blocks additional sends');
    check(await scalar('select attempts from workflow_email_daily_usage') === 80, 'Cap cannot be exceeded');
    let capRejected = false;
    try { await db.exec('update workflow_email_settings set daily_limit=100'); } catch { capRejected = true; }
    check(capRejected, 'Database enforces 80-attempt maximum workflow allocation');
    await db.exec('set role authenticated');
    let denied = false;
    try { await db.exec('select * from public.workflow_email_outbox'); } catch { denied = true; }
    check(denied, 'Clients cannot read recipients or dispatch tokens');
    denied = false;
    try { await db.query('select public.claim_workflow_email($1,$2)', [job.id, job.delivery_token]); } catch { denied = true; }
    check(denied, 'Clients cannot directly invoke dispatch RPC');
    await db.exec('reset role');
    await db.exec('update workflow_email_settings set enabled=false');
    check(await scalar('select dispatch_workflow_emails()') === 0, 'Disabled scheduler performs no network requests');

    const { createWorkflowEmailHandler } = await import(pathToFileURL(path.join(__dirname, '../supabase/functions/send-workflow-email/handler.mjs')).href);
    const id = '00000000-0000-4000-8000-000000000001';
    const token = '00000000-0000-4000-8000-000000000002';
    const request = extra => new Request('https://local.test/email', { method: 'POST', body: JSON.stringify({ id, token, ...extra }) });
    const calls = [];
    const handler = createWorkflowEmailHandler({ supabaseUrl: 'https://db.test', serviceKey: 'test-service', resendKey: 'test-resend', fetchImpl: async (url, options) => {
      calls.push({ url, options });
      if (url.endsWith('/claim_workflow_email')) return Response.json({ id, to: 'approved@example.test', subject: 'Approval', message: 'Review in portal', attempt: 1 });
      if (url.endsWith('/finish_workflow_email')) return Response.json(true);
      return Response.json({ id: 'accepted-1' });
    } });
    check((await handler(new Request('https://local.test/email'))).status === 405, 'Worker only accepts dispatch POST');
    check((await handler(new Request('https://local.test/email', { method: 'POST', body: '{}' }))).status === 400, 'Worker rejects missing capability token');
    const result = await (await handler(request({ to: 'attacker@example.test' }))).json();
    check(result.accepted, 'Worker records provider acceptance');
    const sent = calls.find(call => call.url === 'https://api.resend.com/emails');
    check(JSON.parse(sent.options.body).to[0] === 'approved@example.test', 'Caller cannot choose arbitrary email recipients');
    check(sent.options.headers['Idempotency-Key'] === `propel-workflow-${id}`, 'Stable per-job provider idempotency key');
    check(JSON.parse(sent.options.body).from === 'Propel Works <notifications@propelwms.com>', 'Uses the verified sender domain');
    let finished;
    const retryHandler = createWorkflowEmailHandler({ supabaseUrl: 'https://db.test', serviceKey: 'test-service', resendKey: 'test-resend', fetchImpl: async (url, options) => {
      if (url.endsWith('/claim_workflow_email')) return Response.json({ to: 'approved@example.test', subject: 'Approval', message: 'Review', attempt: 2 });
      if (url.endsWith('/finish_workflow_email')) { finished = JSON.parse(options.body); return Response.json(true); }
      return Response.json({ message: 'Rate limit' }, { status: 429 });
    } });
    await retryHandler(request());
    check(finished.p_retry && finished.p_attempt === 2, 'Provider rate limits use bounded retry path');
    const rejectHandler = createWorkflowEmailHandler({ supabaseUrl: 'https://db.test', serviceKey: 'test-service', resendKey: 'test-resend', fetchImpl: async (url, options) => {
      if (url.endsWith('/claim_workflow_email')) return Response.json({ to: 'approved@example.test', subject: 'Approval', message: 'Review', attempt: 1 });
      if (url.endsWith('/finish_workflow_email')) { finished = JSON.parse(options.body); return Response.json(true); }
      return Response.json({ message: 'Invalid key' }, { status: 401 });
    } });
    await rejectHandler(request());
    check(!finished.p_retry && finished.p_error === 'Provider returned HTTP 401', 'Permanent provider errors are recorded without secret-bearing response bodies');
    const nullHandler = createWorkflowEmailHandler({ supabaseUrl: 'https://db.test', serviceKey: 'test-service', resendKey: 'test-resend', fetchImpl: async () => Response.json(null) });
    check((await (await nullHandler(request())).json()).processed === false, 'Invalid/duplicate/disabled jobs never reach provider');
    console.log(`PASS: ${checks} workflow email checks (database guards and mocked provider; no real email sent).`);
  } finally {
    await db.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
