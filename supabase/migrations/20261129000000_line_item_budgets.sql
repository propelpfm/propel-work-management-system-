-- Line items can carry their own monthly allocations. When a line item budget
-- is saved the parent category's monthly allocation is recomputed as the sum of
-- its line items, so existing payment/balance controls keep working.
create table if not exists public.facility_budget_line_item_allocations (
  line_item_id uuid not null references public.facility_budget_line_items(id) on delete cascade,
  year integer not null check (year between 2020 and 2100),
  month integer not null check (month between 1 and 12),
  amount numeric(14,2) not null check (amount >= 0),
  updated_by text not null references public.profiles(id),
  updated_at timestamptz not null default now(),
  primary key (line_item_id, year, month)
);
alter table public.facility_budget_line_item_allocations enable row level security;
drop policy if exists facility_line_item_allocations_read on public.facility_budget_line_item_allocations;
create policy facility_line_item_allocations_read on public.facility_budget_line_item_allocations for select to authenticated
using (exists (select 1 from public.facility_budget_line_items li where li.id = line_item_id));

create or replace function public.save_facility_line_item_budget(p_line_item_id uuid, p_year integer, p_months numeric[])
returns void language plpgsql security definer set search_path = '' as $$
declare m integer; spent numeric; li public.facility_budget_line_items%rowtype; parent_alloc numeric;
begin
  if coalesce(public.current_role()::text, '') not in ('finance','admin') then raise exception 'Finance access required'; end if;
  if p_year is null or p_year not between 2020 and 2100 or array_length(p_months,1) is distinct from 12 or array_lower(p_months,1) is distinct from 1 then raise exception 'Provide a year and 12 monthly allocations'; end if;
  select * into li from public.facility_budget_line_items where id = p_line_item_id for update;
  if not found then raise exception 'Line item not found'; end if;
  perform 1 from public.facility_budget_categories where id = li.category_id for update;
  for m in 1..12 loop
    if p_months[m] is null or p_months[m] < 0 or p_months[m]::text in ('NaN','Infinity','-Infinity') or p_months[m] <> round(p_months[m],2) then raise exception 'Invalid monthly allocation'; end if;
    select coalesce(sum(p.gross_amount),0) into spent from public.facility_budget_payments p
      join public.requests r on r.id = p.request_id
      where r.budget_line_item_id = p_line_item_id and extract(year from p.paid_on) = p_year and extract(month from p.paid_on) = m;
    if p_months[m] < spent then raise exception 'Allocation for month % cannot be below recorded spending (%)', m, spent; end if;
    insert into public.facility_budget_line_item_allocations(line_item_id,year,month,amount,updated_by)
    values(p_line_item_id,p_year,m,p_months[m],public.current_profile_id())
    on conflict(line_item_id,year,month) do update set amount=excluded.amount, updated_by=excluded.updated_by, updated_at=now();
  end loop;
  -- Roll up: parent monthly allocation = sum of its line items (never below recorded spend).
  for m in 1..12 loop
    select coalesce(sum(a.amount),0) into parent_alloc from public.facility_budget_line_item_allocations a
      join public.facility_budget_line_items i on i.id = a.line_item_id
      where i.category_id = li.category_id and a.year = p_year and a.month = m;
    select coalesce(sum(p.gross_amount),0) into spent from public.facility_budget_payments p
      where p.category_id = li.category_id and extract(year from p.paid_on) = p_year and extract(month from p.paid_on) = m;
    insert into public.facility_budget_allocations(category_id,year,month,amount,updated_by)
    values(li.category_id,p_year,m,greatest(parent_alloc,spent),public.current_profile_id())
    on conflict(category_id,year,month) do update set amount=excluded.amount, updated_by=excluded.updated_by, updated_at=now();
  end loop;
  insert into public.fin_activity(actor,action,ref)
  select name, 'Updated line item budget for ' || p_year, p_line_item_id::text from public.profiles where id=public.current_profile_id();
end $$;
revoke all on function public.save_facility_line_item_budget(uuid,integer,numeric[]) from public;
grant execute on function public.save_facility_line_item_budget(uuid,integer,numeric[]) to authenticated;

-- Delete guards: deactivate instead of deleting when history references the row.
create or replace function public.guard_line_item_delete() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if exists(select 1 from public.requests where budget_line_item_id = old.id) then
    raise exception 'Line item is used by requests — deactivate it instead';
  end if;
  return old;
end $$;
drop trigger if exists line_item_delete_guard on public.facility_budget_line_items;
create trigger line_item_delete_guard before delete on public.facility_budget_line_items for each row execute function public.guard_line_item_delete();

create or replace function public.guard_category_delete() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if exists(select 1 from public.facility_budget_payments where category_id = old.id)
     or exists(select 1 from public.requests where budget_category_id = old.id)
     or exists(select 1 from public.facility_budget_line_items where category_id = old.id) then
    raise exception 'Category has linked records — deactivate it instead';
  end if;
  return old;
end $$;
drop trigger if exists category_delete_guard on public.facility_budget_categories;
create trigger category_delete_guard before delete on public.facility_budget_categories for each row execute function public.guard_category_delete();

do $$ begin
  if not exists(select 1 from pg_publication_tables where pubname='supabase_realtime' and schemaname='public' and tablename='facility_budget_line_item_allocations') then
    alter publication supabase_realtime add table public.facility_budget_line_item_allocations;
  end if;
end $$;
