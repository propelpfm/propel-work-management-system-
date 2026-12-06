-- Item 18: every facility sub-item must tie to a ledger account (compulsory —
-- otherwise spend escapes the ledger), and a saved company budget period goes
-- to the MD (admin) for approval before it counts as active.

alter table public.facility_budget_line_items
  add column if not exists account_id text references public.fin_accounts(id);

create or replace function public.guard_line_item_account()
returns trigger language plpgsql set search_path = '' as $$
begin
  if new.account_id is null then
    raise exception 'Every sub-item must link a ledger account — pick the GL expense line this spend posts to';
  end if;
  return new;
end $$;
drop trigger if exists facility_line_item_account_guard on public.facility_budget_line_items;
create trigger facility_line_item_account_guard before insert or update on public.facility_budget_line_items
for each row execute function public.guard_line_item_account();

-- Company budget approval: saving a 12-month period marks it pending;
-- an admin (MD) approves it before it is treated as active.
create table if not exists public.company_budget_periods (
  category_id uuid not null references public.company_budget_categories(id) on delete cascade,
  start_year integer not null check (start_year between 2020 and 2100),
  start_month integer not null check (start_month between 1 and 12),
  status text not null default 'pending' check (status in ('pending','approved')),
  submitted_by text not null references public.profiles(id),
  submitted_at timestamptz not null default now(),
  approved_by text references public.profiles(id),
  approved_at timestamptz,
  primary key (category_id, start_year, start_month)
);
alter table public.company_budget_periods enable row level security;
drop policy if exists company_budget_periods_read on public.company_budget_periods;
create policy company_budget_periods_read on public.company_budget_periods for select to authenticated
using (public.current_role() in ('finance','admin','supervisor'));
drop policy if exists company_budget_periods_write on public.company_budget_periods;
create policy company_budget_periods_write on public.company_budget_periods for all to authenticated
using (public.current_role() in ('finance','admin')) with check (public.current_role() in ('finance','admin'));

-- Saving a period's allocations (re)submits it for MD approval. A period that
-- was already approved stays approved unless the amounts actually change.
create or replace function public.save_company_budget(p_category_id uuid, p_start_year integer, p_start_month integer, p_months numeric[])
returns void language plpgsql security definer set search_path = '' as $$
declare i integer; y integer; m integer; spent numeric; acc text; changed boolean := false; cur record;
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
    select amount into cur from public.company_budget_allocations where category_id = p_category_id and year = y and month = m;
    if not found or cur.amount <> p_months[i] then changed := true; end if;
    insert into public.company_budget_allocations(category_id,year,month,amount,updated_by)
    values(p_category_id,y,m,p_months[i],public.current_profile_id())
    on conflict(category_id,year,month) do update set amount=excluded.amount, updated_by=excluded.updated_by, updated_at=now();
  end loop;
  if changed then
    insert into public.company_budget_periods(category_id,start_year,start_month,status,submitted_by,submitted_at,approved_by,approved_at)
    values(p_category_id,p_start_year,p_start_month,'pending',public.current_profile_id(),now(),null,null)
    on conflict(category_id,start_year,start_month) do update
      set status='pending', submitted_by=excluded.submitted_by, submitted_at=excluded.submitted_at, approved_by=null, approved_at=null;
    insert into public.fin_activity(actor,action,ref)
    select name, 'Submitted company category budget for MD approval from ' || p_start_year || '-' || lpad(p_start_month::text,2,'0'), p_category_id::text from public.profiles where id=public.current_profile_id();
  end if;
end $$;
revoke all on function public.save_company_budget(uuid,integer,integer,numeric[]) from public;
grant execute on function public.save_company_budget(uuid,integer,integer,numeric[]) to authenticated;

create or replace function public.approve_company_budget_period(p_category_id uuid, p_start_year integer, p_start_month integer)
returns void language plpgsql security definer set search_path = '' as $$
declare actor text;
begin
  if coalesce(public.current_role()::text, '') <> 'admin' then raise exception 'MD approval required'; end if;
  update public.company_budget_periods
  set status = 'approved', approved_by = public.current_profile_id(), approved_at = now()
  where category_id = p_category_id and start_year = p_start_year and start_month = p_start_month and status = 'pending';
  if not found then raise exception 'No pending budget period found'; end if;
  insert into public.fin_activity(actor,action,ref)
  select name, 'Approved company budget period ' || p_start_year || '-' || lpad(p_start_month::text,2,'0'), p_category_id::text from public.profiles where id=public.current_profile_id();
end $$;
revoke all on function public.approve_company_budget_period(uuid,integer,integer) from public;
grant execute on function public.approve_company_budget_period(uuid,integer,integer) to authenticated;

do $$ begin
  if not exists(select 1 from pg_publication_tables where pubname='supabase_realtime' and schemaname='public' and tablename='company_budget_periods') then
    execute 'alter publication supabase_realtime add table public.company_budget_periods';
  end if;
end $$;
