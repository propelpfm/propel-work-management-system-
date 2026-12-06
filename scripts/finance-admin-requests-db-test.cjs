const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { PGlite } = require('@electric-sql/pglite');

(async () => {
  const db = new PGlite();
  let checks = 0;
  const check = (value, message) => { assert.ok(value, message); checks++; };
  const rows = async (sql, values = []) => (await db.query(sql, values)).rows;
  const denied = async (sql, values = []) => {
    let error;
    try { await db.query(sql, values); } catch (err) { error = err; }
    check(error, `Must reject: ${sql}`);
  };
  const uid = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
  const actor = async n => { await db.exec('reset role'); await db.query("select set_config('fixture.actor',$1,false)", [n ? uid(n) : '']); await db.exec('set role authenticated'); };
  const submit = "select * from submit_finance_admin_request($1,'Office supplies','Printer cartridges','propel_expenses',12500,null,null)";
  try {
    await db.exec(`
      create role anon; create role authenticated; create schema auth; create schema storage;
      create function auth.uid() returns uuid language sql as $$select nullif(current_setting('fixture.actor',true),'')::uuid$$;
      create table profiles(id text primary key,auth_user_id uuid,role text,name text,active boolean default true);
      create table vendors(id text primary key,name text);
      insert into vendors values('vendor','Stationery supplier');
      create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);
      create table storage.objects(bucket_id text,name text,primary key(bucket_id,name));
      alter table storage.objects enable row level security;
      grant usage on schema public, auth, storage to authenticated, anon;
      grant select,insert,update,delete on storage.objects to authenticated;
      grant select on profiles to authenticated;
    `);
    const roles = ['finance','finance','admin','supervisor','procurement','facility_manager','technician','ict_admin'];
    for (let n = 1; n <= roles.length; n++) await db.query('insert into profiles values($1,$2,$3,$4,true)', [`profile-${n}`,uid(n),roles[n-1],`Actor ${n}`]);
    const migration = fs.readFileSync(path.join(__dirname, '../supabase/migrations/20261120000000_finance_admin_requests.sql'), 'utf8');
    await db.exec(migration);
    await db.exec(migration);
    check((await rows("select public from storage.buckets where id='finance-admin-invoices'"))[0].public === false, 'Private invoice bucket');
    await actor(1);
    const request = (await rows(submit, [uid(101)]))[0];
    check(request.status === 'pending' && request.submitted_by === uid(1), 'Finance creates pending request with authenticated attribution');
    check(Number(request.amount) === 12500 && request.request_number === 1, 'Amount and separate request number');
    const retry = (await rows(submit,[uid(101)]))[0];
    check(retry.id === request.id && (await rows('select id from finance_admin_requests')).length === 1, 'Retry is idempotent');
    await denied("select submit_finance_admin_request($1,'Changed','Printer cartridges','propel_expenses',12500,null,null)",[uid(101)]);
    await denied("update finance_admin_requests set status='approved'");
    await denied('delete from finance_admin_requests');
    await denied("insert into finance_admin_requests(id) values($1)",[uid(102)]);
    await denied("select review_finance_admin_request($1,'approved','')",[uid(101)]);
    for (const amount of ['0','-1','1.001','NaN','Infinity','1000000000000']) {
      await denied("select submit_finance_admin_request($1,'Test','','propel_expenses',$2,null,null)",[uid(102),amount]);
    }
    await denied("select submit_finance_admin_request($1,'   ','','propel_expenses',1,null,null)",[uid(102)]);
    await denied("select submit_finance_admin_request($1,'Test','','facility',1,null,null)",[uid(102)]);
    await denied("select submit_finance_admin_request($1,'Test','','propel_expenses',1,'missing',null)",[uid(102)]);
    const invoice = `${uid(1)}/${uid(102)}/${uid(201)}.pdf`;
    await rows("insert into storage.objects values('finance-admin-invoices',$1)",[invoice]);
    await rows("select submit_finance_admin_request($1,'Invoice','','administrative_cost',500,'vendor',$2)",[uid(102),invoice]);
    check((await rows('select vendor_name from finance_admin_requests where id=$1',[uid(102)]))[0].vendor_name === 'Stationery supplier','Vendor snapshot');
    check((await rows('select name from storage.objects')).length === 1,'Owner reads linked attachment');
    await denied("insert into storage.objects values('finance-admin-invoices',$1)",[`${uid(1)}/${uid(102)}/${uid(202)}.pdf`]);
    check((await rows("update storage.objects set name='replacement' returning name")).length === 0, 'Submitted attachment cannot be replaced');
    await actor(2);
    check((await rows('select * from finance_admin_requests')).length === 0,'Other Finance user cannot read requests');
    check((await rows('select * from storage.objects')).length === 0,'Other Finance user cannot read attachment');
    await denied(submit,[uid(101)]);
    await denied("select submit_finance_admin_request($1,'Test','','propel_expenses',1,null,$2)",[uid(103),invoice]);
    for (const n of [4,5,6,7,8]) {
      await actor(n);
      check((await rows('select * from finance_admin_requests')).length === 0,`${roles[n-1]} cannot read requests`);
      check((await rows('select * from storage.objects')).length === 0,`${roles[n-1]} cannot read invoices`);
      await denied(submit,[uid(104)]);
      await denied("select review_finance_admin_request($1,'approved','')",[uid(101)]);
      await denied("insert into storage.objects values('finance-admin-invoices',$1)",[`${uid(n)}/${uid(104)}/${uid(202)}.pdf`]);
    }
    await actor(3);
    check((await rows('select * from finance_admin_requests')).length === 2,'Admin reads all Finance requests');
    check((await rows('select * from storage.objects')).length === 1,'Admin reads linked invoices');
    await denied(submit,[uid(104)]);
    await denied("select review_finance_admin_request($1,'rejected','   ')",[uid(101)]);
    await denied("select review_finance_admin_request($1,'paid','')",[uid(101)]);
    await denied("select review_finance_admin_request($1,'approved','')",[uid(999)]);
    const approved = (await rows("select * from review_finance_admin_request($1,'approved','Proceed')",[uid(101)]))[0];
    check(approved.status === 'approved' && approved.reviewed_by === uid(3) && approved.reviewed_at && approved.review_note === 'Proceed','Admin decision is attributed');
    await denied("select review_finance_admin_request($1,'rejected','Changed my mind')",[uid(101)]);
    const rejected = (await rows("select * from review_finance_admin_request($1,'rejected','Need supporting information')",[uid(102)]))[0];
    check(rejected.status === 'rejected' && rejected.review_note === 'Need supporting information','Rejection is recorded');
    await actor(1);
    check((await rows('select status from finance_admin_requests')).every(row => row.status !== 'pending'),'Finance sees decisions');
    await db.exec('reset role; update profiles set active=false where id=\'profile-1\'');
    await actor(1);
    check((await rows('select * from finance_admin_requests')).length === 0,'Inactive Finance cannot read');
    check((await rows('select * from storage.objects')).length === 0,'Inactive Finance cannot read invoices');
    await denied(submit,[uid(105)]);
    await db.exec('reset role; update profiles set active=false where id=\'profile-3\'');
    await actor(3);
    await denied("select review_finance_admin_request($1,'approved','')",[uid(102)]);
    await actor(null);
    await denied(submit,[uid(105)]);
    await db.exec('reset role; set role anon');
    await denied('select * from finance_admin_requests');
    await denied(submit,[uid(105)]);
    await denied("select review_finance_admin_request($1,'approved','')",[uid(102)]);
    console.log(`PASS: ${checks} private Finance request, invoice-access, validation, retry, attribution and decision-lock checks. In-memory database only.`);
  } finally { await db.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
