-- Company-wide budget: categories for costs that belong to no single facility
-- (salaries, head office rent, insurance...). Each category optionally links to a
-- chart-of-accounts expense line so "actual" spending comes straight from
-- posted journal lines — no separate payment register needed.

create table if not exists public.company_budget_categories (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(trim(name)) between 1 and 100),
  account_id text references public.fin_accounts(id),
  active boolean not null default true,
  created_at timestamptz not null default now()
);
create unique index if not exists company_category_name_idx on public.company_budget_categories(lower(trim(name)));

create table if not exists public.company_budget_allocations (
  category_id uuid not null references public.company_budget_categories(id) on delete cascade,
  year integer not null check (year between 2020 and 2100),
  month integer not null check (month between 1 and 12),
  amount numeric(14,2) not null check (amount >= 0),
  updated_by text not null references public.profiles(id),
  updated_at timestamptz not null default now(),
  primary key (category_id, year, month)
);

alter table public.company_budget_categories enable row level security;
alter table public.company_budget_allocations enable row level security;

drop policy if exists company_categories_read on public.company_budget_categories;
create policy company_categories_read on public.company_budget_categories for select to authenticated
using (public.current_role() in ('finance','admin','supervisor'));
drop policy if exists company_categories_write on public.company_budget_categories;
create policy company_categories_write on public.company_budget_categories for all to authenticated
using (public.current_role() in ('finance','admin')) with check (public.current_role() in ('finance','admin'));
drop policy if exists company_allocations_read on public.company_budget_allocations;
create policy company_allocations_read on public.company_budget_allocations for select to authenticated
using (exists (select 1 from public.company_budget_categories c where c.id = category_id));
drop policy if exists company_allocations_write on public.company_budget_allocations;
create policy company_allocations_write on public.company_budget_allocations for all to authenticated
using (public.current_role() in ('finance','admin')) with check (public.current_role() in ('finance','admin'));

-- Posted spend on a linked account for a given month (debit minus credit).
create or replace function public.company_budget_actual(p_account_id text, p_year integer, p_month integer)
returns numeric language sql stable security definer set search_path = '' as $$
  select coalesce(sum(l.debit - l.credit), 0)
  from public.fin_journal_lines l
  join public.fin_journal_entries e on e.id = l.entry_id
  where l.account_id = p_account_id and e.status = 'published'
    and extract(year from e.date) = p_year
    and (p_month is null or extract(month from e.date) = p_month);
$$;

create or replace function public.save_company_budget(p_category_id uuid, p_start_year integer, p_start_month integer, p_months numeric[])
returns void language plpgsql security definer set search_path = '' as $$
declare i integer; y integer; m integer; spent numeric; acc text;
begin
  if coalesce(public.current_role()::text, '') not in ('finance','admin') then raise exception 'Finance access required'; end if;
  if p_start_year is null or p_start_year not between 2020 and 2100 or coalesce(p_start_month,0) not between 1 and 12
     or array_length(p_months,1) is distinct from 12 or array_lower(p_months,1) is distinct from 1 then raise exception 'Provide a 12-month period and 12 monthly allocations'; end if;
  select account_id into acc from public.company_budget_categories where id = p_category_id for update;
  if not found then raise exception 'Category not found'; end if;
  for i in 1..12 loop
    m := ((p_start_month - 1 + i - 1) % 12) + 1;
    y := p_start_year + case when p_start_month - 1 + i - 1 >= 12 then 1 else 0 end;
    if p_months[i] is null or p_months[i] < 0 or p_months[i]::text in ('NaN','Infinity','-Infinity') or p_months[i] <> round(p_months[i],2) then raise exception 'Invalid monthly allocation'; end if;
    if acc is not null then
      spent := public.company_budget_actual(acc, y, m);
      if p_months[i] < spent then raise exception 'Allocation for %-% cannot be below posted spending (%)', y, m, spent; end if;
    end if;
    insert into public.company_budget_allocations(category_id,year,month,amount,updated_by)
    values(p_category_id,y,m,p_months[i],public.current_profile_id())
    on conflict(category_id,year,month) do update set amount=excluded.amount, updated_by=excluded.updated_by, updated_at=now();
  end loop;
  insert into public.fin_activity(actor,action,ref)
  select name, 'Updated company category budget from ' || p_start_year || '-' || lpad(p_start_month::text,2,'0'), p_category_id::text from public.profiles where id=public.current_profile_id();
end $$;

revoke all on function public.save_company_budget(uuid,integer,integer,numeric[]) from public;
revoke all on function public.company_budget_actual(text,integer,integer) from public;
grant execute on function public.save_company_budget(uuid,integer,integer,numeric[]) to authenticated;
grant execute on function public.company_budget_actual(text,integer,integer) to authenticated;

-- Facility budgets get the same rolling-year support: the 12 allocations start
-- from p_start_month instead of always January. The original 3-argument
-- signature stays valid and keeps meaning January start.
create or replace function public.save_facility_budget(p_category_id uuid, p_start_year integer, p_start_month integer, p_months numeric[])
returns void language plpgsql security definer set search_path = '' as $$
declare i integer; y integer; m integer; spent numeric;
begin
  if coalesce(public.current_role()::text, '') not in ('finance','admin') then raise exception 'Finance access required'; end if;
  if p_start_year is null or p_start_year not between 2020 and 2100 or coalesce(p_start_month,0) not between 1 and 12
     or array_length(p_months,1) is distinct from 12 or array_lower(p_months,1) is distinct from 1 then raise exception 'Provide a 12-month period and 12 monthly allocations'; end if;
  perform 1 from public.facility_budget_categories where id = p_category_id for update;
  if not found then raise exception 'Category not found'; end if;
  for i in 1..12 loop
    m := ((p_start_month - 1 + i - 1) % 12) + 1;
    y := p_start_year + case when p_start_month - 1 + i - 1 >= 12 then 1 else 0 end;
    if p_months[i] is null or p_months[i] < 0 or p_months[i]::text in ('NaN','Infinity','-Infinity') or p_months[i] <> round(p_months[i],2) then raise exception 'Invalid monthly allocation'; end if;
    select coalesce(sum(gross_amount),0) into spent from public.facility_budget_payments
    where category_id = p_category_id and extract(year from paid_on) = y and extract(month from paid_on) = m;
    if p_months[i] < spent then raise exception 'Allocation for %-% cannot be below recorded spending (%)', y, m, spent; end if;
    insert into public.facility_budget_allocations(category_id,year,month,amount,updated_by)
    values(p_category_id,y,m,p_months[i],public.current_profile_id())
    on conflict(category_id,year,month) do update set amount=excluded.amount, updated_by=excluded.updated_by, updated_at=now();
  end loop;
  insert into public.fin_activity(actor,action,ref)
  select name, 'Updated facility category budget from ' || p_start_year || '-' || lpad(p_start_month::text,2,'0'), p_category_id::text from public.profiles where id=public.current_profile_id();
end $$;

revoke all on function public.save_facility_budget(uuid,integer,integer,numeric[]) from public;
grant execute on function public.save_facility_budget(uuid,integer,integer,numeric[]) to authenticated;

create or replace function public.save_facility_line_item_budget(p_line_item_id uuid, p_start_year integer, p_start_month integer, p_months numeric[])
returns void language plpgsql security definer set search_path = '' as $$
declare i integer; y integer; m integer; spent numeric; li public.facility_budget_line_items%rowtype; parent_alloc numeric;
begin
  if coalesce(public.current_role()::text, '') not in ('finance','admin') then raise exception 'Finance access required'; end if;
  if p_start_year is null or p_start_year not between 2020 and 2100 or coalesce(p_start_month,0) not between 1 and 12
     or array_length(p_months,1) is distinct from 12 or array_lower(p_months,1) is distinct from 1 then raise exception 'Provide a 12-month period and 12 monthly allocations'; end if;
  select * into li from public.facility_budget_line_items where id = p_line_item_id for update;
  if not found then raise exception 'Line item not found'; end if;
  perform 1 from public.facility_budget_categories where id = li.category_id for update;
  for i in 1..12 loop
    m := ((p_start_month - 1 + i - 1) % 12) + 1;
    y := p_start_year + case when p_start_month - 1 + i - 1 >= 12 then 1 else 0 end;
    if p_months[i] is null or p_months[i] < 0 or p_months[i]::text in ('NaN','Infinity','-Infinity') or p_months[i] <> round(p_months[i],2) then raise exception 'Invalid monthly allocation'; end if;
    select coalesce(sum(p.gross_amount),0) into spent from public.facility_budget_payments p
      join public.requests r on r.id = p.request_id
      where r.budget_line_item_id = p_line_item_id and extract(year from p.paid_on) = y and extract(month from p.paid_on) = m;
    if p_months[i] < spent then raise exception 'Allocation for %-% cannot be below recorded spending (%)', y, m, spent; end if;
    insert into public.facility_budget_line_item_allocations(line_item_id,year,month,amount,updated_by)
    values(p_line_item_id,y,m,p_months[i],public.current_profile_id())
    on conflict(line_item_id,year,month) do update set amount=excluded.amount, updated_by=excluded.updated_by, updated_at=now();
  end loop;
  -- Roll up: parent monthly allocation = sum of its line items (never below recorded spend).
  for i in 1..12 loop
    m := ((p_start_month - 1 + i - 1) % 12) + 1;
    y := p_start_year + case when p_start_month - 1 + i - 1 >= 12 then 1 else 0 end;
    select coalesce(sum(a.amount),0) into parent_alloc from public.facility_budget_line_item_allocations a
      join public.facility_budget_line_items it on it.id = a.line_item_id
      where it.category_id = li.category_id and a.year = y and a.month = m;
    select coalesce(sum(p.gross_amount),0) into spent from public.facility_budget_payments p
      where p.category_id = li.category_id and extract(year from p.paid_on) = y and extract(month from p.paid_on) = m;
    insert into public.facility_budget_allocations(category_id,year,month,amount,updated_by)
    values(li.category_id,y,m,greatest(parent_alloc,spent),public.current_profile_id())
    on conflict(category_id,year,month) do update set amount=excluded.amount, updated_by=excluded.updated_by, updated_at=now();
  end loop;
  insert into public.fin_activity(actor,action,ref)
  select name, 'Updated line item budget from ' || p_start_year || '-' || lpad(p_start_month::text,2,'0'), p_line_item_id::text from public.profiles where id=public.current_profile_id();
end $$;
revoke all on function public.save_facility_line_item_budget(uuid,integer,integer,numeric[]) from public;
grant execute on function public.save_facility_line_item_budget(uuid,integer,integer,numeric[]) to authenticated;

do $$ declare t text; begin
  foreach t in array array['company_budget_categories','company_budget_allocations'] loop
    if not exists(select 1 from pg_publication_tables where pubname='supabase_realtime' and schemaname='public' and tablename=t) then execute format('alter publication supabase_realtime add table public.%I',t); end if;
  end loop;
end $$;
