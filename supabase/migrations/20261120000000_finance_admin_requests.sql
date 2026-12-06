create table if not exists public.finance_admin_requests (
  id uuid primary key,
  request_number bigint generated always as identity unique,
  submitted_by uuid not null,
  submitted_by_name text not null,
  description text not null check (length(btrim(description)) between 1 and 200),
  additional_information text not null default '' check (length(additional_information) <= 10000),
  category text not null check (category in ('propel_expenses', 'administrative_cost')),
  amount numeric(14,2) not null check (amount > 0 and amount < 1000000000000),
  vendor_id text references public.vendors(id),
  vendor_name text,
  attachment_path text,
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  created_at timestamptz not null default now(),
  reviewed_by uuid,
  reviewed_by_name text,
  reviewed_at timestamptz,
  review_note text not null default '',
  check ((status = 'pending' and reviewed_by is null and reviewed_at is null) or
    (status <> 'pending' and reviewed_by is not null and reviewed_at is not null)),
  check (attachment_path is null or attachment_path like submitted_by::text || '/' || id::text || '/%')
);
create index if not exists finance_admin_requests_owner on public.finance_admin_requests(submitted_by, created_at desc);
alter table public.finance_admin_requests enable row level security;
revoke all on public.finance_admin_requests from anon, authenticated;
grant select on public.finance_admin_requests to authenticated;

create or replace function public.can_read_finance_admin_request(p_owner uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists(select 1 from public.profiles where auth_user_id = auth.uid() and active
    and (role = 'admin' or (role = 'finance' and auth_user_id = p_owner)));
$$;
revoke all on function public.can_read_finance_admin_request(uuid) from public, anon;
grant execute on function public.can_read_finance_admin_request(uuid) to authenticated;
drop policy if exists finance_admin_requests_read on public.finance_admin_requests;
create policy finance_admin_requests_read on public.finance_admin_requests for select to authenticated
  using (public.can_read_finance_admin_request(submitted_by));

insert into storage.buckets(id, name, public, file_size_limit, allowed_mime_types)
values ('finance-admin-invoices', 'finance-admin-invoices', false, 10485760, array['application/pdf','image/jpeg','image/png'])
on conflict(id) do update set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;
drop policy if exists finance_admin_invoice_read on storage.objects;
create policy finance_admin_invoice_read on storage.objects for select to authenticated using (
  bucket_id = 'finance-admin-invoices' and exists (
    select 1 from public.finance_admin_requests r where r.attachment_path = name
      and public.can_read_finance_admin_request(r.submitted_by)
  )
);
drop policy if exists finance_admin_invoice_insert on storage.objects;
create policy finance_admin_invoice_insert on storage.objects for insert to authenticated with check (
  bucket_id = 'finance-admin-invoices'
  and split_part(name, '/', 1) = auth.uid()::text
  and exists(select 1 from public.profiles where auth_user_id = auth.uid() and active and role = 'finance')
  and name ~ '^[0-9a-f-]{36}/[0-9a-f-]{36}/[0-9a-f-]{36}\.(pdf|png|jpg)$'
  and not exists(select 1 from public.finance_admin_requests r where r.id::text = split_part(name, '/', 2))
);

create or replace function public.submit_finance_admin_request(
  p_id uuid, p_description text, p_additional_information text, p_category text,
  p_amount numeric, p_vendor_id text default null, p_attachment_path text default null
) returns public.finance_admin_requests language plpgsql security definer set search_path = public as $$
declare actor public.profiles; result public.finance_admin_requests; vendor_label text;
begin
  select * into actor from public.profiles where auth_user_id = auth.uid() and active and role = 'finance';
  if actor.id is null then raise exception 'Only active Finance staff can submit administrative requests'; end if;
  perform pg_advisory_xact_lock(hashtextextended(p_id::text, 0));
  select * into result from public.finance_admin_requests where id = p_id;
  if found then
    if result.submitted_by <> auth.uid() then raise exception 'Request reference unavailable'; end if;
    if result.description is distinct from btrim(p_description)
      or result.additional_information is distinct from coalesce(p_additional_information,'')
      or result.category is distinct from p_category or result.amount is distinct from p_amount
      or result.vendor_id is distinct from p_vendor_id or result.attachment_path is distinct from p_attachment_path then
      raise exception 'The original submission was already saved. Refresh the page to view it before creating another request.';
    end if;
    return result;
  end if;
  if p_amount is null or p_amount::text in ('NaN', 'Infinity', '-Infinity') or p_amount <= 0
    or p_amount >= 1000000000000 or round(p_amount, 2) <> p_amount then
    raise exception 'Enter a positive invoice amount with at most two decimal places';
  end if;
  if p_vendor_id is not null then
    select name into vendor_label from public.vendors where id = p_vendor_id;
    if not found then raise exception 'Selected vendor no longer exists'; end if;
  end if;
  if p_attachment_path is not null and (
    p_attachment_path not like auth.uid()::text || '/' || p_id::text || '/%'
    or not exists(select 1 from storage.objects where bucket_id = 'finance-admin-invoices' and name = p_attachment_path)
  ) then raise exception 'Upload the invoice attachment before submitting'; end if;
  insert into public.finance_admin_requests(id, submitted_by, submitted_by_name, description,
    additional_information, category, amount, vendor_id, vendor_name, attachment_path)
  values(p_id, auth.uid(), actor.name, btrim(p_description), coalesce(p_additional_information, ''),
    p_category, p_amount, p_vendor_id, vendor_label, p_attachment_path) returning * into result;
  return result;
end;
$$;
revoke all on function public.submit_finance_admin_request(uuid,text,text,text,numeric,text,text) from public, anon;
grant execute on function public.submit_finance_admin_request(uuid,text,text,text,numeric,text,text) to authenticated;

create or replace function public.review_finance_admin_request(p_id uuid, p_decision text, p_note text default '')
returns public.finance_admin_requests language plpgsql security definer set search_path = public as $$
declare actor public.profiles; result public.finance_admin_requests;
begin
  select * into actor from public.profiles where auth_user_id = auth.uid() and active and role = 'admin';
  if actor.id is null then raise exception 'Only active Admin staff can approve or reject these requests'; end if;
  if p_decision is null or p_decision not in ('approved','rejected') then raise exception 'Invalid decision'; end if;
  if length(coalesce(p_note,'')) > 2000 then raise exception 'Review note must be 2000 characters or fewer'; end if;
  if p_decision = 'rejected' and nullif(btrim(p_note),'') is null then raise exception 'Enter a reason for rejection'; end if;
  select * into result from public.finance_admin_requests where id = p_id for update;
  if not found then raise exception 'Request not found'; end if;
  if result.status <> 'pending' then raise exception 'This request has already been reviewed. Refresh the log.'; end if;
  update public.finance_admin_requests set status = p_decision, review_note = btrim(coalesce(p_note,'')),
    reviewed_by = auth.uid(), reviewed_by_name = actor.name, reviewed_at = now()
    where id = p_id returning * into result;
  return result;
end;
$$;
revoke all on function public.review_finance_admin_request(uuid,text,text) from public, anon;
grant execute on function public.review_finance_admin_request(uuid,text,text) to authenticated;
