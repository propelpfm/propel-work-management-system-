const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { PGlite } = require('@electric-sql/pglite');

(async () => {
  const db = new PGlite();
  let checks = 0;
  const check = (condition, message) => { assert.ok(condition, message); checks++; };
  const rows = async (sql, values = []) => (await db.query(sql, values)).rows;
  const denied = async (sql, values = []) => { let rejected = false; try { await db.query(sql, values); } catch { rejected = true; } check(rejected, 'Invalid reference operation rejected'); };
  const actor = async suffix => db.query("select set_config('fixture.auth_id',$1,false)", [`00000000-0000-4000-8000-${suffix.padStart(12, '0')}`]);
  const issue = async id => (await rows('select public.ensure_request_po($1) as request', [id]))[0].request;
  try {
    await db.exec(`
      create role anon; create role authenticated;
      create schema auth;
      create function auth.uid() returns uuid language sql as $$select nullif(current_setting('fixture.auth_id',true),'')::uuid$$;
      create table profiles(id text primary key,auth_user_id uuid,role text,name text,department text default '',active boolean default true);
      insert into profiles(id,auth_user_id,role,name) values
        ('proc','00000000-0000-4000-8000-000000000001','procurement','Procurement Person'),
        ('sup','00000000-0000-4000-8000-000000000002','supervisor','Supervisor Person'),
        ('fin','00000000-0000-4000-8000-000000000003','finance','Finance Person'),
        ('md','00000000-0000-4000-8000-000000000004','admin','MD Person');
      create table sites(id text primary key,name text);
      insert into sites values('SITE-OSD','Fixture facility');
      create table requests(id text primary key,request_number text unique,site_id text default 'SITE-OSD',
        status text default 'PROCUREMENT_REVIEW',purchase_order jsonb,description text default 'Fixture scope',
        invoice_amount numeric default 100,vendor_id text default 'vendor',audit_trail jsonb default '[]',
        updated_at timestamptz default now(),procurement_handled_at timestamptz,supervisor_received_at timestamptz);
      insert into requests(id,request_number,purchase_order) values('legacy','LEGACY-REQUEST',
        '{"id":"legacy-po","poNumber":"LEGACY-PO","requestId":"legacy","generatedAt":"2026-01-01","generatedBy":"Historical Staff","description":"Fixture scope","amount":100,"vendorId":"vendor"}');
    `);
    await db.exec(fs.readFileSync(path.join(__dirname, '../supabase/migrations/20261021000000_po_numbering.sql'), 'utf8'));
    const migration = fs.readFileSync(path.join(__dirname, '../supabase/migrations/20261119000000_stable_request_po_references.sql'), 'utf8');
    await db.exec(migration);
    await db.exec(migration);
    const legacy = (await rows("select request_number,purchase_order from requests where id='legacy'"))[0];
    check(legacy.request_number === 'LEGACY-REQUEST' && legacy.purchase_order.poNumber === 'LEGACY-PO', 'Migration never renumbers historical records');
    await db.exec("insert into requests(id,request_number) values('one','PRP-ORIGINAL-0042'),('two','PRP-ORIGINAL-0043'),('three','PRP-ORIGINAL-0044'),('four','PRP-ORIGINAL-0045'),('five','PRP-ORIGINAL-0046')");
    await denied('select ensure_request_po($1)', ['one']);
    await actor('3');
    await denied('select ensure_request_po($1)', ['one']);
    await actor('2');
    await denied('select ensure_request_po($1)', ['one']);
    await actor('1');
    const first = await issue('one');
    const original = first.purchase_order;
    check(first.request_number === 'PRP-ORIGINAL-0042', 'Issuing PO preserves original request reference');
    check(original.requestId === first.id && /^PO-OSD-\d{4}-0001$/.test(original.poNumber), 'PO is allocated and linked to its request');
    check(first.audit_trail.length === 1 && first.audit_trail[0].userId === 'proc', 'PO and attributed audit event are saved together');
    const retries = await Promise.all([issue('one'), issue('one')]);
    check(retries.every(request => request.purchase_order.poNumber === original.poNumber && request.purchase_order.id === original.id), 'Repeated issuance reuses the original document');
    check(retries.every(request => request.audit_trail.length === 1), 'Repeated issuance does not append duplicate generation events');
    const second = await issue('two');
    check(second.purchase_order.poNumber !== original.poNumber, 'Different requests receive distinct PO numbers');
    await denied("update requests set request_number='REPLACEMENT' where id='one'");
    await denied("update requests set purchase_order=null where id='one'");
    for (const [key, value] of Object.entries({ poNumber: 'DIFFERENT-PO', id: 'different-id', requestId: 'two', generatedBy: 'Other Actor', generatedAt: '2027-01-01' })) {
      await denied('update requests set purchase_order=jsonb_set(purchase_order,array[$1]::text[],to_jsonb($2::text)) where id=$3', [key, value, 'one']);
    }
    await denied("update requests set purchase_order=$1 where id='three'", [{ ...original, id: 'new-document', requestId: 'three' }]);
    await denied("update requests set purchase_order=$1 where id='three'", [{ ...original, id: 'new-document', poNumber: 'UNIQUE-PO', requestId: 'one' }]);
    await db.exec("update requests set status='PAYMENT_PENDING' where id='one'");
    const approved = await issue('one');
    check(approved.status === 'PAYMENT_PENDING' && approved.purchase_order.poNumber === original.poNumber, 'Late issuance retry cannot regress Supervisor approval');
    await db.exec("update requests set status='PAID' where id='one'");
    const paid = await issue('one');
    check(paid.status === 'PAID' && paid.purchase_order.poNumber === original.poNumber, 'Finance settlement retains PO and request references');
    await db.exec("update requests set status='PROCUREMENT_REVIEW',description='Updated scope',invoice_amount=120 where id='one'");
    await denied('select ensure_request_po($1)', ['one']);
    await db.query("update requests set purchase_order=purchase_order || $1::jsonb where id='one'", [{ description: 'Updated scope', amount: 120 }]);
    const resubmitted = await issue('one');
    check(resubmitted.purchase_order.poNumber === original.poNumber && resubmitted.purchase_order.id === original.id, 'Reapproval reuses the existing PO identity');
    check(resubmitted.purchase_order.generatedBy === original.generatedBy && resubmitted.purchase_order.generatedAt === original.generatedAt, 'Original issuer and creation timestamp are preserved');
    check(resubmitted.audit_trail.length === 2 && resubmitted.audit_trail[1].action.includes('resubmitted'), 'Resubmission has its own event, not a new PO number');
    check(JSON.stringify(resubmitted.audit_trail[0]) === JSON.stringify(first.audit_trail[0]), 'Original generation history remains intact');
    await db.exec("update profiles set active=false where id='proc'");
    await actor('2');
    const fallback = await issue('three');
    check(fallback.audit_trail[0].userRole === 'supervisor', 'Supervisor fallback is limited to no active Procurement');
    await db.exec("update profiles set active=true where id='proc'");
    await denied('select ensure_request_po($1)', ['four']);
    await actor('4');
    check((await issue('four')).audit_trail[0].userRole === 'admin', 'Admin purchasing authority is preserved');
    await actor('1');
    await db.exec("update profiles set active=false where id='proc'");
    await denied('select ensure_request_po($1)', ['five']);
    await db.exec('set role anon');
    await denied('select public.ensure_request_po($1)', ['five']);
    await db.exec('reset role');
    console.log(`PASS: ${checks} database checks for stable request/PO references, retry safety, amendments and role controls. In-memory database only.`);
  } finally {
    await db.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
