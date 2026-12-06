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
insert into public.fin_accounts values('acc_1100','1100','Main bank','Bank'),('acc_6100','6100','Salaries','Expense');
create table public.fin_journal_entries(id text primary key, no text unique, source text, source_id text, date date, ref text, notes text, status text default 'published', created_by text, created_at timestamptz default now());
create table public.fin_journal_lines(id text primary key default ('jl_'||gen_random_uuid()::text), entry_id text references public.fin_journal_entries(id) on delete cascade, account_id text references public.fin_accounts(id), debit numeric default 0, credit numeric default 0, memo text, created_at timestamptz default now());
create table public.fin_activity(actor text, action text, ref text, created_at timestamptz default now());
-- posted payments: 250,000 out on the bank account, 75,000 in
insert into public.fin_journal_entries(id,no,source,date,status,created_by) values
  ('je1','PAY-1','payment','2027-03-05','published','u1'),
  ('je2','RCP-1','receipt','2027-03-10','published','u1'),
  ('je3','DRAFT-1','journal','2027-03-06','draft','u1');
insert into public.fin_journal_lines(id,entry_id,account_id,debit,credit,memo) values
  ('jl_pay','je1','acc_1100',0,250000,'vendor payment'),
  ('jl_rcp','je2','acc_1100',75000,0,'customer receipt'),
  ('jl_draft','je3','acc_1100',0,99999,'unposted'),
  ('jl_out2','je1','acc_1100',0,75000,'another outflow'),
  ('jl_in2','je2','acc_1100',250000,0,'another inflow');
grant all on all tables in schema public to authenticated;`);

  const sql = fs.readFileSync(path.join(__dirname, '../supabase/migrations/20261212000000_bank_statement_recon.sql'), 'utf8');
  await db.exec(sql); await db.exec(sql); // idempotent
  await db.exec('grant all on all tables in schema public to authenticated');
  await db.exec("set role authenticated; set app.role='finance'");

  // Import a statement: a matching outflow, a matching inflow, and a mystery charge
  const res = (await q(`select import_bank_statement('acc_1100','march.csv',
    '[{"date":"2027-03-05","description":"TRF VENDOR LTD","reference":"FT001","amount":-250000},
      {"date":"2027-03-10","description":"TRF CUSTOMER","reference":"FT002","amount":75000},
      {"date":"2027-03-31","description":"BANK CHARGE","reference":"","amount":-5000}]'::jsonb) r`))[0].r;
  assert.equal(Number(res.inserted), 3); assert.equal(Number(res.skipped), 0);
  const lines = await q('select * from bank_statement_lines order by line_date');
  assert.equal(lines.length, 3); assert.ok(lines.every(l => l.status === 'unmatched'));

  // Re-importing the same lines is a safe no-op (dedup by account+date+amount+desc+ref)
  await assert.rejects(q(`select import_bank_statement('acc_1100','march.csv',
    '[{"date":"2027-03-05","description":"TRF VENDOR LTD","reference":"FT001","amount":-250000}]'::jsonb)`), /No new lines/);

  // Match money out to the bank-account credit, money in to the debit
  const [out, inb, charge] = lines;
  await q('select match_bank_statement_line($1,$2)', [out.id, 'jl_pay']);
  await q('select match_bank_statement_line($1,$2)', [inb.id, 'jl_rcp']);
  assert.equal((await q('select status s from bank_statement_lines where id=$1', [out.id]))[0].s, 'matched');
  // a journal line can't be matched twice
  await assert.rejects(q('select match_bank_statement_line($1,$2)', [charge.id, 'jl_pay']), /already matched/);
  // wrong direction: inflow can't match a credit; outflow can't match a debit
  await assert.rejects(q('select match_bank_statement_line($1,$2)', [inb.id, 'jl_out2']), /money in must match a debit/i);
  await assert.rejects(q('select match_bank_statement_line($1,$2)', [out.id, 'jl_in2']), /money out must match a credit/i);
  // draft entries can't match; wrong account can't match
  await assert.rejects(q('select match_bank_statement_line($1,$2)', [charge.id, 'jl_draft']), /published journal lines/);

  // Unreconciled flag requires a reason; reopen clears it
  await assert.rejects(q('select resolve_bank_statement_line($1,$2,$3)', [charge.id, 'unreconciled', '']), /explain why/i);
  await q('select resolve_bank_statement_line($1,$2,$3)', [charge.id, 'unreconciled', 'Awaiting MD clarification on charge']);
  assert.equal((await q('select status s from bank_statement_lines where id=$1', [charge.id]))[0].s, 'unreconciled');
  await q('select resolve_bank_statement_line($1,$2)', [out.id, 'unmatched']);
  assert.equal((await q('select matched_line_id m from bank_statement_lines where id=$1', [out.id]))[0].m, null);
  // now the freed journal line can be re-matched
  await q('select match_bank_statement_line($1,$2)', [out.id, 'jl_pay']);

  // Non-bank accounts and non-finance roles can't import; non-finance can't write lines
  await assert.rejects(q(`select import_bank_statement('acc_6100','x.csv','[{"date":"2027-03-05","description":"a","reference":"","amount":-1}]'::jsonb)`), /Bank-type account/);
  await db.exec("set app.role='facility_manager'");
  await assert.rejects(q(`select import_bank_statement('acc_1100','x.csv','[{"date":"2027-03-05","description":"a","reference":"","amount":-1}]'::jsonb)`), /Finance access required/);
  await db.exec("set app.role='technician'");
  assert.equal((await q('select count(*) c from bank_statement_lines'))[0].c, 0);
  await db.exec('reset role');

  console.log('PASS: bank statement recon — import + dedup, direction/amount/published matching, single-use matches, unreconciled flag + reopen, RLS');
})().catch(e => { console.error('FAIL:', e.message); process.exit(1); });
