const assert = require('node:assert/strict'); const fs = require('fs'); const path = require('path');
const { PGlite } = require('@electric-sql/pglite');
(async () => {
  const db = new PGlite(); const q = async (s, a = []) => (await db.query(s, a)).rows;
  await db.exec(`create role authenticated;
create function public.current_role() returns text language sql as $$select coalesce(nullif(current_setting('app.role',true),''),'facility_manager')$$;
create table public.vendors(
  id text primary key, name text not null, category text not null default '', type text not null default 'one_time',
  bank_name text not null default '', account_number text not null default '', account_name text not null default '',
  total_jobs_completed int not null default 0, total_amount_paid numeric not null default 0,
  avg_completion_days numeric not null default 0, last_job_date date, risk_score text not null default 'low',
  email text not null default '', phone text not null default '', contact_person text not null default '',
  alias text, tin text not null default '', rc_number text, exemption_notes text,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now());
alter table public.vendors enable row level security;
create policy vendors_read on public.vendors for select to authenticated using (true);
create policy vendors_manage on public.vendors for all to authenticated
  using (public.current_role() in ('facility_manager','procurement','admin'))
  with check (public.current_role() in ('facility_manager','procurement','admin'));
create table public.fin_contacts(
  id text primary key default ('ct_'||gen_random_uuid()::text), name text not null, type text not null default 'customer',
  email text, phone text, address text, bank_name text, bank_account_no text, bank_code text,
  created_at timestamptz not null default now());
alter table public.fin_contacts enable row level security;
create policy fc_read on public.fin_contacts for select to authenticated using (true);
create policy fc_write on public.fin_contacts for all to authenticated using (public.current_role() in ('finance','admin')) with check (public.current_role() in ('finance','admin'));
-- vendor that predates the migration (backfill must pick it up)
insert into public.vendors(id,name,category,bank_name,account_number) values('v_old','Old Vendor','Cleaning','GTBank','0123456789');
grant all on all tables in schema public to authenticated;`);

  const sql = fs.readFileSync(path.join(__dirname, '../supabase/migrations/20261210000000_finance_vendors.sql'), 'utf8');
  await db.exec(sql); await db.exec(sql); // idempotent
  await db.exec('grant all on all tables in schema public to authenticated');

  // Backfill created a fin contact for the pre-existing vendor
  let rows = await q("select * from fin_contacts where vendor_id='v_old'");
  assert.equal(rows.length, 1); assert.equal(rows[0].type, 'vendor'); assert.equal(rows[0].bank_name, 'GTBank');

  // New vendor -> contact created automatically
  await q("insert into vendors(id,name,email,phone,bank_name,account_number) values('v1','Diesel Co','d@x.com','0801','Access','111')");
  rows = await q("select * from fin_contacts where vendor_id='v1'");
  assert.equal(rows.length, 1); assert.equal(rows[0].email, 'd@x.com'); assert.equal(rows[0].bank_account_no, '111');

  // Vendor update syncs the contact; a contact that is also a customer keeps 'both'
  await q("update fin_contacts set type='both' where vendor_id='v1'");
  await q("update vendors set name='Diesel Company', phone='0802' where id='v1'");
  rows = await q("select * from fin_contacts where vendor_id='v1'");
  assert.equal(rows[0].name, 'Diesel Company'); assert.equal(rows[0].phone, '0802'); assert.equal(rows[0].type, 'both');

  // Finance can insert/update vendors; technician cannot
  await db.exec("set role authenticated; set app.role='finance'");
  await q("insert into vendors(id,name) values('v_fin','Audit Vendor')");
  await q("update vendors set tin='TIN1' where id='v_fin'").catch(() => { throw new Error('finance update failed'); });
  await db.exec("set app.role='technician'");
  await assert.rejects(q("insert into vendors(id,name) values('v_x','X')"), /row-level security|policy/i);
  await db.exec('reset role');

  // Custom field defs: finance/admin write, everyone reads
  await db.exec("set role authenticated; set app.role='finance'");
  await q("insert into vendor_field_defs(label,required) values('Pension PIN',true)");
  await db.exec("set app.role='facility_manager'");
  rows = await q("select * from vendor_field_defs");
  assert.equal(rows.length, 1); assert.equal(rows[0].required, true);
  await assert.rejects(q("insert into vendor_field_defs(label) values('X')"), /row-level security|policy/i);
  await db.exec('reset role');

  // vendors.custom_fields stores values
  await q("update vendors set custom_fields='{\"a\":\"b\"}' where id='v1'");
  assert.equal((await q("select custom_fields->>'a' v from vendors where id='v1'"))[0].v, 'b');

  console.log('PASS: finance vendors — finance RLS, field defs, vendor→fin_contact sync + backfill, idempotent');
  process.exit(0);
})().catch(e => { console.error('FAIL', e); process.exit(1); });
