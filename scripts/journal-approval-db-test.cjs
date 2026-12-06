const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { PGlite } = require('@electric-sql/pglite');

(async () => {
  const db = new PGlite();
  let checks = 0;
  const query = async (sql, args = []) => (await db.query(sql, args)).rows;
  const check = (condition, message) => { assert.ok(condition, message); checks++; };
  const rejects = async (sql, args = [], pattern) => { await assert.rejects(query(sql, args), pattern); checks++; };
  try {
    await db.exec(`
      create role authenticated; create role anon;
      create function public.current_role() returns text language sql as $$select coalesce(nullif(current_setting('app.role',true),''),'finance')$$;
      create function public.current_profile_id() returns text language sql as $$select coalesce(nullif(current_setting('app.profile',true),''),'finance1')$$;
      create function public.fin_require_role() returns void language plpgsql as $$begin if public.current_role() not in ('finance','admin') then raise exception 'Finance access required'; end if; end$$;
      create function public.fin_locked_until() returns date language sql as $$select nullif(current_setting('app.lock',true),'')::date$$;
      create table public.profiles(id text primary key, name text, role text);
      insert into public.profiles values('finance1','CFO','finance'),('accountant1','accountant','finance'),('fm1','FM','facility_manager');
      create table public.fin_accounts(id text primary key, code text, name text, type text);
      insert into public.fin_accounts values('cash','1000','Cash','Cash'),('expense','6000','Expenses','Expense');
      create table public.fin_journal_entries(id text primary key, no text, source text, source_id text, date date, ref text, notes text, status text, created_by text);
      create table public.fin_journal_lines(entry_id text references public.fin_journal_entries(id), account_id text, debit numeric, credit numeric, memo text, contact_id text, site_id text);
      create table public.fin_documents(id text primary key, kind text, no text, date date, status text, contact_id text, site_id text, project_id text, total numeric default 0, paid numeric default 0, due_date date, payload jsonb default '{}', created_by text);
      create table public.fin_activity(actor text, action text, ref text);
    `);
    const sql = fs.readFileSync(path.join(__dirname, '../supabase/migrations/20261205000000_journal_approval_workflow.sql'), 'utf8');
    await db.exec(sql); await db.exec(sql); // idempotent
    check((await query("select finance_level from profiles where id='finance1'"))[0].finance_level === 'cfo', 'Existing finance users default to manager');
    await db.exec("update profiles set finance_level='accountant' where id='accountant1'");
    const lines = JSON.stringify([{ accountId: 'expense', dr: 100, cr: 0 }, { accountId: 'cash', dr: 0, cr: 100 }]);
    const post = (no, sourceId = null, status = 'published') =>
      query('select public.post_journal($1,$2,$3,$4,$5,$6,$7,$8::jsonb,$9) id', [no, sourceId ? 'bill' : 'journal', sourceId, '2026-01-10', null, null, status, lines, null]);

    // CFO posts directly.
    const mgr = await post('MJ-MGR');
    check((await query('select status from fin_journal_entries where id=$1', [mgr[0].id]))[0].status === 'published', 'CFO journal publishes immediately');

    // accountant posts: journal queues for approval, document waits.
    await db.exec("insert into fin_documents(id,kind,no,date,status,payload) values('doc_b1','bill','BILL-1','2026-01-10','issued','{}')");
    await db.exec("set app.profile='accountant1'");
    const pending = await post('BILL-1', 'doc_b1');
    const prow = (await query('select status,submitted_by from fin_journal_entries where id=$1', [pending[0].id]))[0];
    check(prow.status === 'pending_approval' && prow.submitted_by === 'accountant', 'accountant journal queues as pending_approval with submitter');
    const doc = (await query("select status,payload->>'pendingStatus' ps from fin_documents where id='doc_b1'"))[0];
    check(doc.status === 'pending_approval' && doc.ps === 'issued', 'Linked bill waits as pending_approval keeping intended status');
    await rejects('select public.publish_fin_journal($1)', [pending[0].id], /accountants submit/);
    await rejects('select public.approve_fin_journal($1)', [pending[0].id], /CFO approval required/);
    await rejects("update fin_documents set status='issued' where id='doc_b1'", [], /awaiting CFO approval/);
    check(true, 'Document cannot leave pending state before a decision');

    // accountant can still save drafts and submit them.
    const draft = await post('MJ-A2', null, 'draft');
    await query('select public.submit_fin_journal($1)', [draft[0].id]);
    check((await query('select status from fin_journal_entries where id=$1', [draft[0].id]))[0].status === 'pending_approval', 'accountant draft submits for approval');
    await rejects('select public.submit_fin_journal($1)', [pending[0].id], /draft/);

    // CFO rejects the bill's journal: journal returns to draft with reason, doc returns to draft.
    await db.exec("set app.profile='finance1'");
    await rejects('select public.reject_fin_journal($1,$2)', [pending[0].id, ''], /reason/);
    await query('select public.reject_fin_journal($1,$2)', [pending[0].id, 'Wrong expense account']);
    const rej = (await query('select status,approval_note from fin_journal_entries where id=$1', [pending[0].id]))[0];
    check(rej.status === 'draft' && rej.approval_note === 'Wrong expense account', 'Rejection returns journal to draft with reason');
    const rdoc = (await query("select status,payload->>'pendingStatus' ps from fin_documents where id='doc_b1'"))[0];
    check(rdoc.status === 'draft' && rdoc.ps === null, 'Rejection returns document to draft');

    // Resubmit and approve: journal publishes, bill issues.
    await query('select public.submit_fin_journal($1)', [pending[0].id]);
    await query('select public.approve_fin_journal($1)', [pending[0].id]);
    const approved = (await query('select status,approved_by from fin_journal_entries where id=$1', [pending[0].id]))[0];
    check(approved.status === 'published' && approved.approved_by === 'CFO', 'Approval publishes with approver recorded');
    check((await query("select status from fin_documents where id='doc_b1'"))[0].status === 'issued', 'Approved bill restores issued status');
    await rejects('select public.approve_fin_journal($1)', [pending[0].id], /awaiting approval/);

    // Approve the accountant's standalone submission too.
    await query('select public.approve_fin_journal($1)', [draft[0].id]);
    check((await query('select status from fin_journal_entries where id=$1', [draft[0].id]))[0].status === 'published', 'Standalone pending journal approved');
    check(Number((await query("select count(*) n from fin_activity where action like '%Approved journal%'"))[0].n) === 2, 'Approvals write attributed activity');

    // Unbalanced accountant post rejected before queueing.
    await rejects('select public.post_journal($1,$2,$3,$4,$5,$6,$7,$8::jsonb,$9)',
      ['MJ-BAD', 'journal', null, '2026-01-10', null, null, 'published', JSON.stringify([{ accountId: 'expense', dr: 100, cr: 0 }, { accountId: 'cash', dr: 0, cr: 50 }]), null], /unbalanced/);

    // Level management: accountants cannot assign levels; managers can; finance-only targets.
    await db.exec("set app.profile='accountant1'");
    await rejects('select public.set_finance_level($1,$2)', ['fm1', 'cfo'], /approval level required/);
    await db.exec("set app.profile='finance1'");
    await rejects('select public.set_finance_level($1,$2)', ['fm1', 'cfo'], /finance accounts only/);
    await query('select public.set_finance_level($1,$2)', ['accountant1', 'cfo']);
    check((await query("select finance_level from profiles where id='accountant1'"))[0].finance_level === 'cfo', 'Promotion takes effect');
    const promoted = await post('MJ-NEW');
    check((await query('select status from fin_journal_entries where id=$1', [promoted[0].id]))[0].status === 'published', 'Promoted user publishes directly');
    await query('select public.set_finance_level($1,$2)', ['accountant1', 'accountant']);

    // Locked period still blocks approval publish.
    await db.exec("set app.profile='accountant1'");
    const locked = await post('MJ-LOCK', null, 'published');
    check((await query('select status from fin_journal_entries where id=$1', [locked[0].id]))[0].status === 'pending_approval', 'Re-demoted accountant queues again');
    await db.exec("set app.profile='finance1'; set app.lock='2026-01-31'");
    await rejects('select public.approve_fin_journal($1)', [locked[0].id], /locked/);
    await db.exec("set app.lock=''; set app.role='facility_manager'");
    await rejects('select public.approve_fin_journal($1)', [locked[0].id], /Finance access/);
    await rejects('select public.submit_fin_journal($1)', [locked[0].id], /Finance access/);

    console.log(`PASS: ${checks} journal/bill approval database checks, migration applied twice; scratch PGlite only.`);
  } finally { await db.close(); }
})().catch(e => { console.error(e); process.exitCode = 1; });
