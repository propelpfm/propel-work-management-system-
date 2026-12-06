create table if not exists public.fin_recurring_journals (
 id text primary key, name text not null, frequency text not null check(frequency in ('weekly','monthly','quarterly','yearly')),
 next_run date not null, end_date date, anchor_day integer not null check(anchor_day between 1 and 31), anchor_month integer not null check(anchor_month between 1 and 12),
 posting_mode text not null default 'draft' check(posting_mode in ('draft','published')), lines jsonb not null,
 active boolean not null default true, version integer not null default 1, last_error text,
 created_by text not null references public.profiles(id), updated_by text not null references public.profiles(id), updated_at timestamptz not null default now()
);
create table if not exists public.fin_recurring_journal_runs (
 id text primary key, template_id text not null references public.fin_recurring_journals(id), due_date date not null,
 entry_id text not null references public.fin_journal_entries(id), snapshot jsonb not null, created_at timestamptz not null default now(),
 unique(template_id,due_date)
);
alter table public.fin_recurring_journal_runs add column if not exists generated_by text references public.profiles(id);
alter table public.fin_recurring_journals enable row level security;
alter table public.fin_recurring_journal_runs enable row level security;
revoke all on public.fin_recurring_journals,public.fin_recurring_journal_runs from public,anon,authenticated;
grant select on public.fin_recurring_journals,public.fin_recurring_journal_runs to authenticated;
drop policy if exists finance_read on public.fin_recurring_journals;
create policy finance_read on public.fin_recurring_journals for select to authenticated using(public.current_role() in ('finance','admin'));
drop policy if exists finance_read on public.fin_recurring_journal_runs;
create policy finance_read on public.fin_recurring_journal_runs for select to authenticated using(public.current_role() in ('finance','admin'));

create or replace function public.fin_validate_recurring_lines(p_lines jsonb)
returns void language plpgsql set search_path='' as $$
declare l jsonb; dr numeric:=0; cr numeric:=0; d numeric; c numeric;
begin
 if jsonb_typeof(p_lines) is distinct from 'array' or jsonb_array_length(p_lines) not between 2 and 200 then raise exception 'Use 2 to 200 balanced journal lines'; end if;
 for l in select * from jsonb_array_elements(p_lines) loop
  if coalesce(l->>'dr','0') !~ '^\d+(\.\d{1,2})?$' or coalesce(l->>'cr','0') !~ '^\d+(\.\d{1,2})?$' then raise exception 'Use non-negative amounts with at most two decimals'; end if;
  d:=coalesce((l->>'dr')::numeric,0); c:=coalesce((l->>'cr')::numeric,0);
  if d+c<=0 or d*c<>0 or greatest(d,c)>1000000000000 then raise exception 'Each line needs exactly one positive debit or credit'; end if;
  if not exists(select 1 from public.fin_accounts where id=l->>'accountId') then raise exception 'Unknown account'; end if;
  if nullif(l->>'siteId','') is not null and not exists(select 1 from public.sites where id=l->>'siteId') then raise exception 'Unknown facility'; end if;
  if nullif(l->>'contactId','') is not null and not exists(select 1 from public.fin_contacts where id=l->>'contactId') then raise exception 'Unknown contact'; end if;
  dr:=dr+d; cr:=cr+c;
 end loop;
 if dr<>cr or dr<=0 then raise exception 'Journal must balance with equal positive debits and credits'; end if;
end $$;
revoke all on function public.fin_validate_recurring_lines(jsonb) from public,anon,authenticated;

create or replace function public.save_fin_recurring_journal(p_id text,p_version integer,p_template jsonb)
returns void language plpgsql security definer set search_path='' as $$
declare old_row public.fin_recurring_journals%rowtype; first_date date; last_date date; v_name text; actor text;
begin
 perform public.fin_require_role();
 if p_id is null or p_id !~ '^[a-zA-Z0-9_-]{8,100}$' or p_version is null then raise exception 'Stable schedule ID and version required'; end if;
 if coalesce(p_template->>'nextRun','') !~ '^\d{4}-\d{2}-\d{2}$' or (nullif(p_template->>'endDate','') is not null and p_template->>'endDate' !~ '^\d{4}-\d{2}-\d{2}$') then raise exception 'Use ISO calendar dates'; end if;
 perform pg_advisory_xact_lock(hashtextextended(p_id,726305));
 select * into old_row from public.fin_recurring_journals where id=p_id for update;
 if (found and old_row.version<>p_version) or (not found and p_version<>0) then raise exception 'Schedule changed; refresh before saving'; end if;
 v_name:=trim(p_template->>'name'); first_date:=(p_template->>'nextRun')::date; last_date:=nullif(p_template->>'endDate','')::date;
 if coalesce(v_name,'')='' or length(v_name)>200 or first_date is null or (last_date is not null and last_date<first_date) or coalesce(p_template->>'frequency','') not in ('weekly','monthly','quarterly','yearly') or coalesce(p_template->>'postingMode','') not in ('draft','published') then raise exception 'Name, valid dates, frequency and posting mode required'; end if;
 perform public.fin_validate_recurring_lines(p_template->'lines');
 if exists(select 1 from public.fin_recurring_journal_runs where template_id=p_id and due_date>=first_date) then raise exception 'Next date must be after every existing occurrence; generated journals are retained'; end if;
 actor:=public.current_profile_id();
 insert into public.fin_recurring_journals(id,name,frequency,next_run,end_date,anchor_day,anchor_month,posting_mode,lines,active,created_by,updated_by)
 values(p_id,v_name,p_template->>'frequency',first_date,last_date,extract(day from first_date),extract(month from first_date),p_template->>'postingMode',p_template->'lines',coalesce((p_template->>'active')::boolean,true),actor,actor)
 on conflict(id) do update set name=excluded.name,frequency=excluded.frequency,next_run=excluded.next_run,end_date=excluded.end_date,
 anchor_day=case when old_row.next_run=excluded.next_run and old_row.frequency=excluded.frequency then old_row.anchor_day else excluded.anchor_day end,
 anchor_month=case when old_row.next_run=excluded.next_run and old_row.frequency=excluded.frequency then old_row.anchor_month else excluded.anchor_month end,
 posting_mode=excluded.posting_mode,lines=excluded.lines,active=excluded.active,version=old_row.version+1,updated_by=actor,updated_at=now(),last_error=null;
 insert into public.fin_activity(actor,action,ref) select name,'Saved recurring journal '||v_name,p_id from public.profiles where id=actor;
end $$;
revoke all on function public.save_fin_recurring_journal(text,integer,jsonb) from public,anon;
grant execute on function public.save_fin_recurring_journal(text,integer,jsonb) to authenticated;

create or replace function public.generate_due_recurring_journals()
returns integer language plpgsql security definer set search_path='' as $$
declare t public.fin_recurring_journals%rowtype; e_id text; run_id text; nxt date; month_start date; n integer:=0; err text; actor text;
begin
 perform pg_advisory_xact_lock_shared(726302);
 actor:=coalesce((select name from public.profiles where id=public.current_profile_id()),'System');
 for t in select * from public.fin_recurring_journals where active and next_run<=(now() at time zone 'Africa/Lagos')::date order by (last_error is not null),next_run,id limit 200 for update skip locked loop
  begin
   if t.end_date is not null and t.next_run>t.end_date then update public.fin_recurring_journals set active=false,version=version+1,updated_at=now() where id=t.id;continue; end if;
   if public.fin_section_locked_until('accounts') is not null and t.next_run<=public.fin_section_locked_until('accounts') then raise exception 'Accounts period locked; original occurrence date retained'; end if;
   if exists(select 1 from public.fin_recurring_journal_runs where template_id=t.id and due_date=t.next_run) then raise exception 'Occurrence already exists; review next run date'; end if;
   perform public.fin_validate_recurring_lines(t.lines);
   e_id:='je_'||gen_random_uuid()::text; run_id:='rjr_'||gen_random_uuid()::text;
   insert into public.fin_journal_entries(id,no,source,source_id,date,ref,notes,status,created_by)
   values(e_id,'RJ-'||t.id||'-'||to_char(t.next_run,'YYYYMMDD'),'journal',run_id,t.next_run,t.name,'Recurring journal: '||t.name,t.posting_mode,actor);
   insert into public.fin_journal_lines(entry_id,account_id,debit,credit,memo,contact_id,site_id)
   select e_id,l->>'accountId',coalesce((l->>'dr')::numeric,0),coalesce((l->>'cr')::numeric,0),l->>'memo',nullif(l->>'contactId',''),nullif(l->>'siteId','') from jsonb_array_elements(t.lines) l;
   insert into public.fin_recurring_journal_runs(id,template_id,due_date,entry_id,snapshot,generated_by) values(run_id,t.id,t.next_run,e_id,to_jsonb(t),public.current_profile_id());
   if t.frequency='weekly' then nxt:=t.next_run+7;
   else
    month_start:=case t.frequency when 'yearly' then make_date(extract(year from t.next_run)::integer+1,t.anchor_month,1) when 'quarterly' then (date_trunc('month',t.next_run)+interval '3 months')::date else (date_trunc('month',t.next_run)+interval '1 month')::date end;
    nxt:=month_start+least(t.anchor_day,extract(day from (month_start+interval '1 month - 1 day'))::integer)-1;
   end if;
   update public.fin_recurring_journals set next_run=nxt,active=(t.end_date is null or nxt<=t.end_date),version=version+1,last_error=null,updated_at=now() where id=t.id;
   insert into public.fin_activity(actor,action,ref) values(actor,'Generated recurring journal '||t.name||' for '||t.next_run||' ('||t.posting_mode||')',e_id);
   n:=n+1;
  exception when others then
   get stacked diagnostics err=message_text;
   update public.fin_recurring_journals set last_error=err,updated_at=now() where id=t.id;
   if t.last_error is distinct from err then insert into public.fin_activity(actor,action,ref) values(actor,'Recurring journal blocked: '||err,t.id); end if;
  end;
 end loop;
 return n;
end $$;
revoke all on function public.generate_due_recurring_journals() from public,anon,authenticated;
create or replace function public.run_due_recurring_journals()
returns integer language plpgsql security definer set search_path='' as $$
begin perform public.fin_require_role(); return public.generate_due_recurring_journals();end $$;
revoke all on function public.run_due_recurring_journals() from public,anon;
grant execute on function public.run_due_recurring_journals() to authenticated;
do $$ begin
 if exists(select 1 from pg_extension where extname='pg_cron') then perform cron.schedule('generate-recurring-journals','*/15 * * * *','select public.generate_due_recurring_journals()'); end if;
end $$;
