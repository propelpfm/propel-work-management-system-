const assert = require('node:assert/strict'); const fs = require('fs'); const path = require('path');
const { PGlite } = require('@electric-sql/pglite');
(async () => {
  const db = new PGlite(); const q = async (s, a = []) => (await db.query(s, a)).rows;
  await db.exec(`create role authenticated; create publication supabase_realtime;
create function public.current_role() returns text language sql as $$select coalesce(nullif(current_setting('app.role',true),''),'facility_manager')$$;
create function public.current_profile_id() returns text language sql as $$select 'u1'$$;
create table public.profiles(id text primary key, name text);
insert into public.profiles values('u1','Finance User');
create table public.fin_accounts(id text primary key, code text unique, name text, type text, locked boolean default false, created_at timestamptz default now());
insert into public.fin_accounts values('acc_6100','6100','Salaries','Expense');
create table public.fin_journal_entries(id text primary key, no text unique, source text, source_id text, date date, ref text, notes text, status text default 'published', created_by text, created_at timestamptz default now());
create table public.fin_journal_lines(id text primary key default ('jl_'||gen_random_uuid()::text), entry_id text references public.fin_journal_entries(id) on delete cascade, account_id text references public.fin_accounts(id), debit numeric default 0, credit numeric default 0, memo text, created_at timestamptz default now());
create table public.fin_activity(actor text, action text, ref text, created_at timestamptz default now());
create table public.facility_budget_categories(id uuid primary key default gen_random_uuid(), site_id text, name text, active boolean default true, account_id text);
create table public.facility_budget_allocations(category_id uuid, year int, month int, amount numeric, updated_by text, updated_at timestamptz default now(), primary key(category_id,year,month));
create table public.facility_budget_payments(id uuid primary key default gen_random_uuid(), request_id text, category_id uuid, site_id text, paid_on date, gross_amount numeric, tax_amount numeric, net_amount numeric);
create table public.facility_budget_line_items(id uuid primary key default gen_random_uuid(), category_id uuid, site_id text, code text, name text, item_type text);
create table public.facility_budget_line_item_allocations(line_item_id uuid, year int, month int, amount numeric, updated_by text, updated_at timestamptz default now(), primary key(line_item_id,year,month));
create table public.requests(id text primary key, budget_line_item_id uuid, budget_category_id uuid, site_id text);
-- posted salary spend in Jan and Feb 2027, plus a draft that must not count
insert into public.fin_journal_entries(id,no,source,date,status,created_by) values
  ('je1','MJ-1','journal','2027-01-10','published','u1'),
  ('je2','MJ-2','journal','2027-02-05','published','u1'),
  ('je3','MJ-3','journal','2027-02-20','draft','u1'),
  ('je4','MJ-4','journal','2026-12-20','published','u1');
insert into public.fin_journal_lines(entry_id,account_id,debit,credit) values
  ('je1','acc_6100',500000,0),
  ('je2','acc_6100',400000,0),('je2','acc_6100',0,50000),
  ('je3','acc_6100',999999,0),
  ('je4','acc_6100',700000,0);
grant all on all tables in schema public to authenticated;`);

  const sql = fs.readFileSync(path.join(__dirname, '../supabase/migrations/20261211000000_company_budget.sql'), 'utf8');
  const sql2 = fs.readFileSync(path.join(__dirname, '../supabase/migrations/20261215000000_budget_ledger_links_approval.sql'), 'utf8');
  const sql3 = fs.readFileSync(path.join(__dirname, '../supabase/migrations/20261216000000_remove_company_budget_approval.sql'), 'utf8');
  const sql4 = fs.readFileSync(path.join(__dirname, '../supabase/migrations/20261218000000_budget_audit_amounts.sql'), 'utf8');
  await db.exec(sql); await db.exec(sql); // idempotent
  await db.exec(sql2); await db.exec(sql2); // idempotent
  await db.exec(sql3); await db.exec(sql3); // idempotent
  await db.exec(sql4); await db.exec(sql4); // idempotent
  await db.exec('grant all on all tables in schema public to authenticated');

  // Finance creates a Salaries category linked to acc_6100
  await db.exec("set role authenticated; set app.role='finance'");
  await q("insert into company_budget_categories(name,account_id) values('Salaries','acc_6100')");
  const cat = (await q("select * from company_budget_categories"))[0];
  assert.equal(cat.name, 'Salaries');

  // Actual spend = posted debit-credit for the month only (drafts excluded)
  assert.equal(Number((await q("select company_budget_actual('acc_6100',2027,1) a"))[0].a), 500000);
  assert.equal(Number((await q("select company_budget_actual('acc_6100',2027,2) a"))[0].a), 350000);
  assert.equal(Number((await q("select company_budget_actual('acc_6100',2027,null) a"))[0].a), 850000);

  // Save 12 monthly allocations from Jan 2027; a month below posted spend must fail
  const months = Array.from({ length: 12 }, () => 600000); months[1] = 300000; // Feb below 350k spent
  await assert.rejects(q('select save_company_budget($1,$2,$3,$4)', [cat.id, 2027, 1, months]), /below posted spending/i);
  months[1] = 600000;
  await q('select save_company_budget($1,$2,$3,$4)', [cat.id, 2027, 1, months]);
  assert.equal((await q('select count(*) c from company_budget_allocations'))[0].c, 12);
  assert.equal(Number((await q('select sum(amount) s from company_budget_allocations'))[0].s), 7200000);
  // activity logged, with old → new totals for review
  const act = (await q("select action from fin_activity where action like 'Updated company%'"))[0];
  assert.equal((await q("select count(*) c from fin_activity where action like 'Updated company%'"))[0].c, 1);
  assert.match(act.action, /₦0 → ₦7200000/);
  // re-save idempotent (upsert, no duplicates)
  await q('select save_company_budget($1,$2,$3,$4)', [cat.id, 2027, 1, months]);
  assert.equal((await q('select count(*) c from company_budget_allocations'))[0].c, 12);

  // Facility sub-items must link a ledger account
  const fcat = (await q("insert into facility_budget_categories(site_id,name) values('site1','Ops') returning id"))[0];
  await assert.rejects(q("insert into facility_budget_line_items(category_id,site_id,code,name,item_type) values($1,'site1','LI1','Diesel','Utility')", [fcat.id]), /ledger account/i);
  await q("insert into facility_budget_line_items(category_id,site_id,code,name,item_type,account_id) values($1,'site1','LI1','Diesel','Utility','acc_6100')", [fcat.id]);

  // Rolling fiscal year: Oct 2027 start writes Oct–Dec 2027 + Jan–Sep 2028
  await q('select save_company_budget($1,$2,$3,$4)', [cat.id, 2027, 10, Array(12).fill(100000)]);
  const octDec27 = (await q("select count(*) c from company_budget_allocations where year=2027 and month>=10"))[0].c;
  const janSep28 = (await q("select count(*) c from company_budget_allocations where year=2028 and month<=9"))[0].c;
  assert.equal(Number(octDec27), 3); assert.equal(Number(janSep28), 9);

  // Category without a linked account can be budgeted below any spend
  await q("insert into company_budget_categories(name) values('Misc')");
  const misc = (await q("select id from company_budget_categories where name='Misc'"))[0];
  await q('select save_company_budget($1,$2,$3,$4)', [misc.id, 2027, 1, Array(12).fill(0)]);

  // RLS: facility manager cannot write, technician cannot even read
  await db.exec("set app.role='facility_manager'");
  await assert.rejects(q("insert into company_budget_categories(name) values('X')"), /row-level security|policy/i);
  await db.exec("set app.role='technician'");
  assert.equal((await q('select count(*) c from company_budget_categories'))[0].c, 0);
  await db.exec('reset role');

  console.log('PASS: company budget — categories, ledger-linked actuals, save RPC guard, RLS, idempotent');
})().catch(e => { console.error('FAIL:', e.message); process.exit(1); });
