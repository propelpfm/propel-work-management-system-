-- Follow-up walkthrough (24 Nov 2026): finance access to the shared vendor register.
-- * Finance may create and edit vendors (they raise their own bills, e.g. audit fees).
-- * Vendors registered by FMs/procurement sync into fin_contacts so the bill form's
--   Vendor picker (which reads fin_contacts) lists every registered vendor.
-- * Finance can define custom vendor fields; values live in vendors.custom_fields.

-- 1. Finance can manage vendors (still read-only for everyone else).
drop policy if exists vendors_manage on public.vendors;
create policy vendors_manage on public.vendors for all to authenticated
  using (public.current_role() in ('facility_manager', 'procurement', 'admin', 'finance'))
  with check (public.current_role() in ('facility_manager', 'procurement', 'admin', 'finance'));

-- 2. Custom vendor fields defined by finance, rendered on every vendor form.
alter table public.vendors add column if not exists custom_fields jsonb not null default '{}'::jsonb;

create table if not exists public.vendor_field_defs (
  id text primary key default ('vfd_' || gen_random_uuid()::text),
  label text not null unique,
  required boolean not null default false,
  position integer not null default 0,
  active boolean not null default true,
  created_at timestamptz not null default now()
);
alter table public.vendor_field_defs enable row level security;

drop policy if exists vendor_field_defs_read on public.vendor_field_defs;
create policy vendor_field_defs_read on public.vendor_field_defs for select to authenticated using (true);

drop policy if exists vendor_field_defs_write on public.vendor_field_defs;
create policy vendor_field_defs_write on public.vendor_field_defs for all to authenticated
  using (public.current_role() in ('finance', 'admin'))
  with check (public.current_role() in ('finance', 'admin'));

-- 3. Sync vendors -> fin_contacts so bills/payments/expenses can pick any registered vendor.
alter table public.fin_contacts add column if not exists vendor_id text;
create unique index if not exists fin_contacts_vendor_id_key on public.fin_contacts(vendor_id) where vendor_id is not null;

create or replace function public.sync_vendor_fin_contact()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.fin_contacts (name, type, email, phone, vendor_id, bank_name, bank_account_no)
  values (new.name,
          'vendor',
          nullif(new.email, ''),
          nullif(new.phone, ''),
          new.id,
          nullif(new.bank_name, ''),
          nullif(new.account_number, ''))
  on conflict (vendor_id) where vendor_id is not null do update
    set name = excluded.name,
        email = excluded.email,
        phone = excluded.phone,
        bank_name = excluded.bank_name,
        bank_account_no = excluded.bank_account_no,
        -- a contact that is also a customer keeps both roles
        type = case when fin_contacts.type = 'customer' then 'both' else fin_contacts.type end;
  return new;
end;
$$;

drop trigger if exists vendors_fin_contact_sync on public.vendors;
create trigger vendors_fin_contact_sync
  after insert or update of name, email, phone, bank_name, account_number on public.vendors
  for each row execute function public.sync_vendor_fin_contact();

-- Backfill contacts for vendors registered before this migration.
insert into public.fin_contacts (name, type, email, phone, vendor_id, bank_name, bank_account_no)
select v.name, 'vendor', nullif(v.email, ''), nullif(v.phone, ''), v.id,
       nullif(v.bank_name, ''), nullif(v.account_number, '')
from public.vendors v
on conflict (vendor_id) where vendor_id is not null do nothing;
