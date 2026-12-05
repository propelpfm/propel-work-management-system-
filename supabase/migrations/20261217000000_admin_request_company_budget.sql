-- Link finance administrative requests to company budget categories, the same
-- way FM requests link to facility budget line items. The requester picks the
-- company budget category the spend belongs to; pending requests commit
-- against that category's available balance.

alter table public.finance_admin_requests
  add column if not exists budget_category_id uuid references public.company_budget_categories(id),
  add column if not exists budget_category_name text;
create index if not exists finance_admin_requests_budget_idx on public.finance_admin_requests(budget_category_id) where budget_category_id is not null;

-- Per-category committed totals (pending + approved-but-unpaid requests).
-- Aggregated through a security-definer function because finance staff can only
-- see their own admin requests under RLS; the budget view needs the total.
create or replace function public.company_budget_commitments()
returns table(category_id uuid, committed numeric) language sql stable security definer set search_path = '' as $$
  select r.budget_category_id, sum(r.amount)
  from public.finance_admin_requests r
  where r.budget_category_id is not null and r.status in ('pending','approved')
  group by r.budget_category_id;
$$;
revoke all on function public.company_budget_commitments() from public, anon;
grant execute on function public.company_budget_commitments() to authenticated;

-- Re-submit the same request id safely: the budget category joins the
-- idempotency comparison so a retry cannot silently change it.
create or replace function public.submit_finance_admin_request(
  p_id uuid, p_description text, p_additional_information text, p_category text,
  p_amount numeric, p_vendor_id text default null, p_attachment_path text default null,
  p_budget_category_id uuid default null
) returns public.finance_admin_requests language plpgsql security definer set search_path = public as $$
declare actor public.profiles; result public.finance_admin_requests; vendor_label text; category_label text;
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
      or result.vendor_id is distinct from p_vendor_id or result.attachment_path is distinct from p_attachment_path
      or result.budget_category_id is distinct from p_budget_category_id then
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
  if p_budget_category_id is not null then
    select name into category_label from public.company_budget_categories where id = p_budget_category_id and active;
    if not found then raise exception 'Pick an active company budget category'; end if;
  end if;
  if p_attachment_path is not null and (
    p_attachment_path not like auth.uid()::text || '/' || p_id::text || '/%'
    or not exists(select 1 from storage.objects where bucket_id = 'finance-admin-invoices' and name = p_attachment_path)
  ) then raise exception 'Upload the invoice attachment before submitting'; end if;
  insert into public.finance_admin_requests(id, submitted_by, submitted_by_name, description,
    additional_information, category, amount, vendor_id, vendor_name, attachment_path, budget_category_id, budget_category_name)
  values(p_id, auth.uid(), actor.name, btrim(p_description), coalesce(p_additional_information, ''),
    p_category, p_amount, p_vendor_id, vendor_label, p_attachment_path, p_budget_category_id, category_label) returning * into result;
  return result;
end;
$$;
drop function if exists public.submit_finance_admin_request(uuid,text,text,text,numeric,text,text);
revoke all on function public.submit_finance_admin_request(uuid,text,text,text,numeric,text,text,uuid) from public, anon;
grant execute on function public.submit_finance_admin_request(uuid,text,text,text,numeric,text,text,uuid) to authenticated;
