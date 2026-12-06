-- Budget-edit audit trail: every budget save already writes fin_activity
-- (actor, action, ref) — now the log entry also records the totals changed
-- ("₦old → ₦new") so reviewers can see who moved a budget and by how much.
-- Function bodies are identical to 20261211000000/20261216000000 except the log line.

create or replace function public.save_company_budget(p_category_id uuid, p_start_year integer, p_start_month integer, p_months numeric[])
returns void language plpgsql security definer set search_path = '' as $$
declare i integer; y integer; m integer; spent numeric; acc text; old_total numeric; new_total numeric;
begin
  if coalesce(public.current_role()::text, '') not in ('finance','admin') then raise exception 'Finance access required'; end if;
  if p_start_year is null or p_start_year not between 2020 and 2100 or coalesce(p_start_month,0) not between 1 and 12
     or array_length(p_months,1) is distinct from 12 or array_lower(p_months,1) is distinct from 1 then raise exception 'Provide a 12-month period and 12 monthly allocations'; end if;
  select account_id into acc from public.company_budget_categories where id = p_category_id for update;
  if not found then raise exception 'Category not found'; end if;
  select coalesce(sum(amount),0) into old_total from public.company_budget_allocations
    where category_id = p_category_id and year * 12 + month between p_start_year * 12 + p_start_month and p_start_year * 12 + p_start_month + 11;
  select coalesce(sum(v),0) into new_total from unnest(p_months) v;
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
  select name, 'Updated company category budget from ' || p_start_year || '-' || lpad(p_start_month::text,2,'0')
      || ' · ₦' || old_total || ' → ₦' || new_total, p_category_id::text from public.profiles where id=public.current_profile_id();
end $$;
revoke all on function public.save_company_budget(uuid,integer,integer,numeric[]) from public;
grant execute on function public.save_company_budget(uuid,integer,integer,numeric[]) to authenticated;

create or replace function public.save_facility_budget(p_category_id uuid, p_start_year integer, p_start_month integer, p_months numeric[])
returns void language plpgsql security definer set search_path = '' as $$
declare i integer; y integer; m integer; spent numeric; old_total numeric; new_total numeric;
begin
  if coalesce(public.current_role()::text, '') not in ('finance','admin') then raise exception 'Finance access required'; end if;
  if p_start_year is null or p_start_year not between 2020 and 2100 or coalesce(p_start_month,0) not between 1 and 12
     or array_length(p_months,1) is distinct from 12 or array_lower(p_months,1) is distinct from 1 then raise exception 'Provide a 12-month period and 12 monthly allocations'; end if;
  perform 1 from public.facility_budget_categories where id = p_category_id for update;
  if not found then raise exception 'Category not found'; end if;
  select coalesce(sum(amount),0) into old_total from public.facility_budget_allocations
    where category_id = p_category_id and year * 12 + month between p_start_year * 12 + p_start_month and p_start_year * 12 + p_start_month + 11;
  select coalesce(sum(v),0) into new_total from unnest(p_months) v;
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
  select name, 'Updated facility category budget from ' || p_start_year || '-' || lpad(p_start_month::text,2,'0')
      || ' · ₦' || old_total || ' → ₦' || new_total, p_category_id::text from public.profiles where id=public.current_profile_id();
end $$;
revoke all on function public.save_facility_budget(uuid,integer,integer,numeric[]) from public;
grant execute on function public.save_facility_budget(uuid,integer,integer,numeric[]) to authenticated;

create or replace function public.save_facility_line_item_budget(p_line_item_id uuid, p_start_year integer, p_start_month integer, p_months numeric[])
returns void language plpgsql security definer set search_path = '' as $$
declare i integer; y integer; m integer; spent numeric; li public.facility_budget_line_items%rowtype; parent_alloc numeric; old_total numeric; new_total numeric;
begin
  if coalesce(public.current_role()::text, '') not in ('finance','admin') then raise exception 'Finance access required'; end if;
  if p_start_year is null or p_start_year not between 2020 and 2100 or coalesce(p_start_month,0) not between 1 and 12
     or array_length(p_months,1) is distinct from 12 or array_lower(p_months,1) is distinct from 1 then raise exception 'Provide a 12-month period and 12 monthly allocations'; end if;
  select * into li from public.facility_budget_line_items where id = p_line_item_id for update;
  if not found then raise exception 'Line item not found'; end if;
  perform 1 from public.facility_budget_categories where id = li.category_id for update;
  select coalesce(sum(amount),0) into old_total from public.facility_budget_line_item_allocations
    where line_item_id = p_line_item_id and year * 12 + month between p_start_year * 12 + p_start_month and p_start_year * 12 + p_start_month + 11;
  select coalesce(sum(v),0) into new_total from unnest(p_months) v;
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
  select name, 'Updated line item budget from ' || p_start_year || '-' || lpad(p_start_month::text,2,'0')
      || ' · ₦' || old_total || ' → ₦' || new_total, p_line_item_id::text from public.profiles where id=public.current_profile_id();
end $$;
revoke all on function public.save_facility_line_item_budget(uuid,integer,integer,numeric[]) from public;
grant execute on function public.save_facility_line_item_budget(uuid,integer,integer,numeric[]) to authenticated;
