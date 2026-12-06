const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { PGlite } = require('@electric-sql/pglite');

(async () => {
  const db = new PGlite();
  let checks = 0;
  const check = (condition, message) => { assert.ok(condition, message); checks++; };
  const rows = async (sql, values = []) => (await db.query(sql, values)).rows;
  const denied = async (sql, values, message) => { let rejected = false; try { await db.query(sql, values); } catch { rejected = true; } check(rejected, message); };
  const pay = (request, amount, reference, date = '2026-11-02') => rows("select public.record_facility_payment($1,'00000000-0000-4000-8000-0000000000c1'::uuid,$2::date,$3,null,$4) as id", [request, date, reference, amount]);
  const journals = async request => rows("select e.id,e.no,e.source,e.ref,l.account_id,l.debit::numeric as debit,l.credit::numeric as credit from public.fin_journal_entries e join public.fin_journal_lines l on l.entry_id=e.id where e.source_id=$1 order by e.created_at,e.id,l.account_id", [request]);
  const balance = async (account, request) => Number((await rows("select coalesce(sum(l.debit-l.credit),0) as b from public.fin_journal_lines l join public.fin_journal_entries e on e.id=l.entry_id where l.account_id=$1 and e.source_id=$2 and e.status<>'void'", [account, request]))[0].b);
  try {
    await db.exec(`
      create role anon; create role authenticated;
      create function public.current_role() returns text language sql as $$select current_setting('fixture.role',true)$$;
      create function public.current_profile_id() returns text language sql as $$select 'fin'$$;
      create table public.profiles(id text primary key,name text,role text,department text);
      insert into public.profiles values('fin','Finance Person','finance','Finance');
      create table public.requests(id text primary key,request_number text,site_id text,status text,tax_type text,invoice_amount numeric,amount_paid numeric default 0,
        budget_category_id uuid,gross_amount numeric,tax_amount numeric,net_payment numeric,payment_receipt_url text,paid_at timestamptz,description text,purchase_order jsonb,audit_trail jsonb default '[]');
      create table public.facility_budget_categories(id uuid primary key,site_id text,name text,account_id text);
      create table public.facility_budget_allocations(category_id uuid,year int,month int,amount numeric);
      create table public.facility_budget_payments(id uuid primary key default gen_random_uuid(),request_id text,category_id uuid,site_id text,paid_on date,gross_amount numeric,tax_amount numeric,net_amount numeric,reference text,receipt_url text,recorded_by text,created_at timestamptz default clock_timestamp());
      create table public.fin_documents(id text primary key,kind text,status text,date date);
      create table public.fin_accounts(id text primary key);
      insert into public.fin_accounts values('acc_6030'),('acc_2000'),('acc_1100'),('acc_2110');
      create table public.fin_journal_entries(id text primary key,no text not null unique,source text not null,source_id text,date date not null,ref text,notes text,status text not null default 'published',created_by text not null,created_at timestamptz not null default clock_timestamp());
      create table public.fin_journal_lines(id text primary key default ('jl_'||gen_random_uuid()::text),entry_id text not null references public.fin_journal_entries(id) on delete cascade,account_id text not null references public.fin_accounts(id),debit numeric not null default 0,credit numeric not null default 0,memo text,site_id text);
      create table public.fin_activity(actor text,action text,ref text);
      insert into public.facility_budget_categories values('00000000-0000-4000-8000-0000000000c1','OSD','HVAC',null);
      insert into public.facility_budget_allocations values('00000000-0000-4000-8000-0000000000c1',2026,11,1000000);
      insert into public.requests(id,request_number,site_id,status,tax_type,invoice_amount,description,purchase_order) values
        ('r1','PRP-OSD-1126-0001','OSD','PAYMENT_PENDING','5pct_wht',800000,'AC servicing','{"poNumber":"OSD-PO-00146"}'),
        ('r2','PRP-OSD-1126-0002','OSD','PAYMENT_PENDING','none',50000,'Plumbing',null);
      select set_config('fixture.role','finance',false);
    `);
    const migration = fs.readFileSync(path.join(__dirname, '../supabase/migrations/20261121000000_facility_bill_payment_posting.sql'), 'utf8');
    await db.exec(migration);
    await db.exec(migration);
    check(true, 'Migration is re-runnable');

    await pay('r1', 400000, 'TRF-001');
    let lines = await journals('r1');
    const bills = [...new Set(lines.filter(l => l.source === 'facility_bill').map(l => l.id))];
    check(bills.length === 1 && lines.find(l => l.source === 'facility_bill' && l.account_id === 'acc_6030').debit == 800000, 'First part payment creates one bill for the full PO amount');
    check(lines.find(l => l.source === 'facility_bill').no === 'FB-OSD-PO-00146' && lines.find(l => l.source === 'facility_bill').ref === 'OSD-PO-00146', 'Bill uses the PO number');
    check(lines.some(l => l.source === 'facility_bill' && l.account_id === 'acc_2000' && Number(l.credit) === 800000), 'Bill credits Accounts Payable');
    const p1 = lines.filter(l => l.source === 'payment');
    check(p1.some(l => l.account_id === 'acc_2000' && Number(l.debit) === 400000) && p1.some(l => l.account_id === 'acc_1100' && Number(l.credit) === 380000) && p1.some(l => l.account_id === 'acc_2110' && Number(l.credit) === 20000), 'Part payment debits AP gross, credits bank net and WHT');
    check(!p1.some(l => l.account_id === 'acc_6030'), 'Part payment does not debit expense again');
    check(await balance('acc_2000', 'r1') === -400000, 'AP shows the outstanding bill balance');

    await pay('r1', 325000, 'TRF-002', '2026-11-05');
    lines = await journals('r1');
    check(new Set(lines.filter(l => l.source === 'facility_bill').map(l => l.id)).size === 1, 'Second part payment reuses the same bill');
    check(Number((await rows("select coalesce(sum(debit),0) d from public.fin_journal_lines where account_id='acc_6030'"))[0].d) === 800000, 'Expense is recognised once in total');
    check(await balance('acc_2000', 'r1') === -75000, 'Remaining payable equals the unpaid balance');
    check((await rows("select status from public.requests where id='r1'"))[0].status === 'PAYMENT_PENDING', 'Request stays open while balance remains');

    await denied("select public.record_facility_payment('r1','00000000-0000-4000-8000-0000000000c1'::uuid,'2026-11-06','TRF-X',null,75000.01)", [], 'Overpayment is rejected');
    check(Number((await rows("select count(*) c from public.fin_journal_entries where source_id='r1'"))[0].c) === 3, 'Rejected overpayment leaves no partial journals');

    await pay('r1', null, 'TRF-003', '2026-11-07');
    check(await balance('acc_2000', 'r1') === 0, 'Final payment clears Accounts Payable');
    check((await rows("select status from public.requests where id='r1'"))[0].status === 'PAID', 'Final payment marks request paid');
    check(Number((await rows("select coalesce(sum(credit),0) c from public.fin_journal_lines l join public.fin_journal_entries e on e.id=l.entry_id where e.source_id='r1' and l.account_id='acc_2110'"))[0].c) === 40000, 'WHT totals 5% of the full invoice across instalments');
    check(Number((await rows("select count(*) c from public.facility_budget_payments where request_id='r1'"))[0].c) === 3, 'Budget payment records remain one per instalment');

    await pay('r2', null, 'TRF-004');
    const r2 = await journals('r2');
    check(r2.find(l => l.source === 'facility_bill').no === 'FB-PRP-OSD-1126-0002', 'Requests without a PO fall back to the request reference');
    check(await balance('acc_2000', 'r2') === 0 && !r2.some(l => l.account_id === 'acc_2110'), 'Full payment with no WHT settles its bill');

    await db.exec("insert into public.requests(id,request_number,site_id,status,tax_type,invoice_amount,description) values('r3','PRP-3','OSD','PAYMENT_PENDING','none',1000,'Voided'); insert into public.fin_journal_entries(id,no,source,source_id,date,status,created_by) values('jb_r3','FB-PRP-3','facility_bill','r3','2026-11-01','void','Finance')");
    await denied("select public.record_facility_payment('r3','00000000-0000-4000-8000-0000000000c1'::uuid,'2026-11-02','TRF-5',null,null)", [], 'Payment against a voided bill is rejected');
    check(Number((await rows("select count(*) c from public.facility_budget_payments where request_id='r3'"))[0].c) === 0, 'Rejected payment rolls back its budget record');

    await db.exec("select set_config('fixture.role','procurement',false)");
    await denied("select public.record_facility_payment('r2','00000000-0000-4000-8000-0000000000c1'::uuid,'2026-11-02','TRF-6',null,null)", [], 'Non-Finance roles cannot record payments');
    console.log(`PASS: ${checks} facility bill/payment posting checks (single bill per PO, AP settlement, WHT, overpayment and rollback). In-memory database only.`);
  } finally {
    await db.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
