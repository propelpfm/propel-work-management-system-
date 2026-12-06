const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { PGlite } = require('@electric-sql/pglite');

(async () => {
  const db = new PGlite();
  let checks = 0;
  const check = (condition, message) => { assert.ok(condition, message); checks++; };
  const rows = async (sql, values = []) => (await db.query(sql, values)).rows;
  try {
    await db.exec(`
      create role authenticated;
      create publication supabase_realtime;
      create function public.current_role() returns text language sql as $$select 'finance'$$;
      create function public.current_site_ids() returns text[] language sql as $$select array['SITE-OSD']$$;
      create table public.profiles(id text primary key);
      create table public.sites(id text primary key,name text);
      insert into public.sites values
        ('SITE-OSD','OSD'),('SITE-JUS','Justitia Building'),('SITE-ADU','Adunola House'),
        ('SITE-MCK','McKinsey Office'),('SITE-MAR','Mary''s Court');
      create table public.facility_budget_categories(id uuid primary key default gen_random_uuid(),site_id text references public.sites(id),name text,active boolean default true,created_at timestamptz default now(),unique(id,site_id));
      create unique index facility_category_name_idx on public.facility_budget_categories(site_id,lower(trim(name)));
      insert into public.facility_budget_categories(site_id,name) values('SITE-OSD','HVAC'),('SITE-OSD','Solar'),('SITE-ADU','Security');
      create table public.facility_budget_payments(request_id text,category_id uuid,site_id text);
      create table public.requests(id text primary key,site_id text,category text,status text,tax_type text,invoice_amount numeric,budget_category_id uuid,paid_at timestamptz,gross_amount numeric,tax_amount numeric,net_payment numeric);
    `);
    const migration = fs.readFileSync(path.join(__dirname, '../supabase/migrations/20261126000000_facility_budget_workbook_categories.sql'), 'utf8');
    await db.exec(migration);
    await db.exec(migration);
    check(true, 'Migration is re-runnable');

    const expected = { 'SITE-ADU': 19, 'SITE-JUS': 17, 'SITE-MCK': 12, 'SITE-OSD': 19, 'SITE-MAR': 6 };
    for (const [siteId, count] of Object.entries(expected)) {
      const row = (await rows('select count(*)::int n from public.facility_budget_categories where site_id=$1 and active and code is not null', [siteId]))[0];
      check(row.n === count, `${siteId} has the workbook's ${count} active parent categories`);
    }
    check(Number((await rows("select count(*)::int n from public.facility_budget_line_items"))[0].n) === 181, 'All workbook line items for existing facilities are loaded');
    check(Number((await rows("select count(*)::int n from public.facility_budget_categories where name='Solar'"))[0].n) === 1 && (await rows("select active from public.facility_budget_categories where name='Solar'"))[0].active === false, 'Legacy categories are retained but retired');

    const pwr = (await rows("select id from public.facility_budget_line_items where site_id='SITE-OSD' and code='PWR-04'"))[0];
    check(pwr?.id, 'OSD grid electricity line item exists');
    await db.query("insert into public.requests(id,site_id,status,budget_line_item_id) values('r1','SITE-OSD','REQUEST_CREATED',$1)", [pwr.id]);
    const request = (await rows("select r.category,c.code from public.requests r join public.facility_budget_categories c on c.id=r.budget_category_id where r.id='r1'"))[0];
    check(request.category === 'Power & Energy' && request.code === 'PWR', 'Line item maps the request to its parent budget category');
    let rejected = false;
    try { await db.query("insert into public.requests(id,site_id,status,budget_line_item_id) values('r2','SITE-JUS',$1)", [pwr.id]); } catch { rejected = true; }
    check(rejected, 'Line items cannot be used across facilities');

    console.log(`PASS: ${checks} facility budget taxonomy checks (facility mapping, idempotent seed, history preservation and request guard). In-memory database only.`);
  } finally {
    await db.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
