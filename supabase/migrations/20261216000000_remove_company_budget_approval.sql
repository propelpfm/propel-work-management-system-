-- Remove the company-budget MD approval (rolled back per instruction):
-- restore save_company_budget to the version that only writes allocations,
-- and drop the approval table + RPC created in 20261215000000.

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
grant execute on function public.save_company_budget(uuid,integer,integer,numeric[]) to authenticated;

drop function if exists public.approve_company_budget_period(uuid,integer,integer);
alter table if exists public.company_budget_periods disable row level security;
do $$ begin
  if exists(select 1 from pg_publication_tables where pubname='supabase_realtime' and schemaname='public' and tablename='company_budget_periods') then
    execute 'alter publication supabase_realtime drop table public.company_budget_periods';
  end if;
end $$;
drop table if exists public.company_budget_periods;
