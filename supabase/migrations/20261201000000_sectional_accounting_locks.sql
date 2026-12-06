create or replace function public.validate_fin_account_type()
returns trigger language plpgsql set search_path='' as $$
begin
 if new.type is null or new.type not in ('Cash','Bank','Accounts Receivable','Other Current Asset','Fixed Asset','Accounts Payable','Other Current Liability','Long Term Liability','Equity','Income','Other Income','Cost of Goods Sold','Expense','Other Expense') then raise exception 'Unsupported account type: %',new.type; end if;
 return new;
end $$;
drop trigger if exists account_type_guard on public.fin_accounts;
create trigger account_type_guard before insert or update of type on public.fin_accounts for each row execute function public.validate_fin_account_type();

create table if not exists public.fin_period_locks (
  section text primary key check(section in ('all','sales','purchases','banking','accounts')),
  locked_until date not null,
  active boolean not null default true,
  reason text not null,
  updated_by text not null references public.profiles(id),
  updated_at timestamptz not null default now()
);
alter table public.fin_period_locks enable row level security;
revoke all on public.fin_period_locks from anon,authenticated;
grant select on public.fin_period_locks to authenticated;
drop policy if exists finance_locks_read on public.fin_period_locks;
create policy finance_locks_read on public.fin_period_locks for select to authenticated using(public.current_role() in ('finance','admin'));

create or replace function public.fin_source_section(p_source text)
returns text language sql immutable set search_path='' as $$
 select case when p_source in ('invoice','receipt','credit_note','quote','sales_order') then 'sales'
 when p_source in ('bill','payment','facility_bill','expense','vendor_credit') then 'purchases'
 when p_source='bank' then 'banking' else 'accounts' end
$$;
create or replace function public.fin_locked_until()
returns date language sql stable set search_path='' as $$
 select max(d) from (
   select date d from public.fin_documents where kind='lock' and status<>'void'
   union all select locked_until from public.fin_period_locks where section='all' and active
 ) limits
$$;
create or replace function public.fin_section_locked_until(p_section text)
returns date language sql stable security definer set search_path='' as $$
 select greatest(public.fin_locked_until(),(select locked_until from public.fin_period_locks where section=p_section and active))
$$;
create or replace function public.set_fin_section_lock(p_section text,p_date date,p_active boolean,p_reason text)
returns void language plpgsql security definer set search_path='' as $$
begin
 perform public.fin_require_role();
 if p_section not in ('all','sales','purchases','banking','accounts') or p_section is null or p_active is null or p_date is null or length(trim(coalesce(p_reason,'')))<3 then raise exception 'Section, date and reason required'; end if;
 perform pg_advisory_xact_lock(726302);
 if p_active and p_section in ('all','purchases') and (
   exists(select 1 from public.requests where status::text in ('PAID','CLOSED') and paid_at::date<=p_date and coalesce(recon_status,'')<>'confirmed')
   or exists(select 1 from public.reconciliation_entries where state in ('exception','pending'))
 ) then raise exception 'Reconcile paid requests and resolve open reconciliation exceptions before locking purchases or all accounting'; end if;
 if not p_active then
   select locked_until into p_date from public.fin_period_locks where section=p_section and active;
   if not found then raise exception 'No active lock for this section'; end if;
 end if;
 insert into public.fin_period_locks(section,locked_until,active,reason,updated_by)
 values(p_section,p_date,p_active,trim(p_reason),public.current_profile_id())
 on conflict(section) do update set locked_until=excluded.locked_until,active=excluded.active,reason=excluded.reason,updated_by=excluded.updated_by,updated_at=now();
 insert into public.fin_activity(actor,action,ref) select name,
 case when p_active then 'Locked ' else 'Unlocked ' end || p_section || ' through ' || p_date || ': ' || trim(p_reason),p_section
 from public.profiles where id=public.current_profile_id();
end $$;
revoke all on function public.set_fin_section_lock(text,date,boolean,text) from public;
grant execute on function public.set_fin_section_lock(text,date,boolean,text) to authenticated;

create or replace function public.unlock_fin_legacy_lock(p_id text,p_reason text)
returns void language plpgsql security definer set search_path='' as $$
begin
 perform public.fin_require_role();
 if length(trim(coalesce(p_reason,'')))<3 then raise exception 'Unlock reason required'; end if;
 perform pg_advisory_xact_lock(726302);
 update public.fin_documents set status='void' where id=p_id and kind='lock' and status<>'void';
 if not found then raise exception 'Active legacy lock not found'; end if;
 insert into public.fin_activity(actor,action,ref) select name,'Removed legacy global lock: ' || trim(p_reason),p_id from public.profiles where id=public.current_profile_id();
end $$;
revoke all on function public.unlock_fin_legacy_lock(text,text) from public;
grant execute on function public.unlock_fin_legacy_lock(text,text) to authenticated;

create or replace function public.enforce_fin_section_lock()
returns trigger language plpgsql security definer set search_path='' as $$
declare old_source text; new_source text; old_date date; new_date date; cutoff date;
begin
 if tg_table_name='fin_documents' then
   if (tg_op<>'INSERT' and old.kind='lock') or (tg_op<>'DELETE' and new.kind='lock') then
     perform pg_advisory_xact_lock(726302);
   else
     perform pg_advisory_xact_lock_shared(726302);
   end if;
 else
   perform pg_advisory_xact_lock_shared(726302);
 end if;
 if tg_table_name='fin_documents' then
   if tg_op<>'INSERT' and old.kind<>'lock' then old_source:=old.kind; old_date:=old.date; end if;
   if tg_op<>'DELETE' and new.kind<>'lock' then new_source:=new.kind; new_date:=new.date; end if;
 elsif tg_table_name='fin_journal_entries' then
   if tg_op='UPDATE' and (to_jsonb(new)-'attachments')=(to_jsonb(old)-'attachments') then return new; end if;
   if tg_op<>'INSERT' then old_source:=old.source; old_date:=old.date; end if;
   if tg_op<>'DELETE' then new_source:=new.source; new_date:=new.date; end if;
 else
   if tg_op<>'INSERT' then select source,date into old_source,old_date from public.fin_journal_entries where id=old.entry_id; end if;
   if tg_op<>'DELETE' then select source,date into new_source,new_date from public.fin_journal_entries where id=new.entry_id; end if;
 end if;
 if old_date is not null then
   cutoff:=public.fin_section_locked_until(public.fin_source_section(old_source));
   if cutoff is not null and old_date<=cutoff then raise exception '% transactions through % are locked',public.fin_source_section(old_source),cutoff; end if;
 end if;
 if new_date is not null then
   cutoff:=public.fin_section_locked_until(public.fin_source_section(new_source));
   if cutoff is not null and new_date<=cutoff then raise exception '% transactions through % are locked',public.fin_source_section(new_source),cutoff; end if;
 end if;
 if tg_op='DELETE' then return old; end if;
 return new;
end $$;
drop trigger if exists section_lock_guard on public.fin_documents;
create trigger section_lock_guard before insert or update or delete on public.fin_documents for each row execute function public.enforce_fin_section_lock();
drop trigger if exists section_lock_guard on public.fin_journal_entries;
create trigger section_lock_guard before insert or update or delete on public.fin_journal_entries for each row execute function public.enforce_fin_section_lock();
drop trigger if exists section_lock_guard on public.fin_journal_lines;
create trigger section_lock_guard before insert or update or delete on public.fin_journal_lines for each row execute function public.enforce_fin_section_lock();

create or replace function public.publish_due_journal_reversals()
returns integer language plpgsql security definer set search_path='' as $$
declare item record; total integer:=0;
begin
 perform pg_advisory_xact_lock_shared(726302);
 for item in select r.id from public.fin_journal_entries r join public.fin_journal_entries o on o.id=r.reversal_of
 where r.status='draft' and o.status='published' and (r.publish_on is null or r.publish_on<=(now() at time zone 'Africa/Lagos')::date)
 and (public.fin_section_locked_until('accounts') is null or r.date>public.fin_section_locked_until('accounts')) for update of r skip locked loop
   update public.fin_journal_entries set status='published' where id=item.id;
   insert into public.fin_activity(actor,action,ref) values('System','Published scheduled journal reversal',item.id);
   total:=total+1;
 end loop;
 return total;
end $$;
revoke all on function public.publish_due_journal_reversals() from public;
