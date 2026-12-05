alter table public.fin_accounts add column if not exists parent_id text references public.fin_accounts(id);
alter table public.fin_journal_entries
  add column if not exists reversal_of text references public.fin_journal_entries(id),
  add column if not exists publish_on date,
  add column if not exists attachments jsonb not null default '[]'::jsonb;
create unique index if not exists fin_journal_one_reversal on public.fin_journal_entries(reversal_of) where reversal_of is not null;

create or replace function public.guard_fin_account_parent()
returns trigger language plpgsql set search_path = '' as $$
declare parent_type text;
begin
  perform pg_advisory_xact_lock(726301);
  if new.parent_id is not null then
    select type into parent_type from public.fin_accounts where id=new.parent_id;
    if not found or parent_type <> new.type then raise exception 'Parent account must have the same account type'; end if;
    if new.parent_id = new.id or exists (
      with recursive ancestors as (
        select id,parent_id from public.fin_accounts where id=new.parent_id
        union select a.id,a.parent_id from public.fin_accounts a join ancestors p on a.id=p.parent_id
      ) select 1 from ancestors where id=new.id
    ) then raise exception 'Account hierarchy cannot contain a cycle'; end if;
  end if;
  if exists(select 1 from public.fin_accounts where parent_id=new.id and type<>new.type) then
    raise exception 'Account type must match its child accounts';
  end if;
  return new;
end $$;
drop trigger if exists fin_account_parent_guard on public.fin_accounts;
create trigger fin_account_parent_guard before insert or update on public.fin_accounts for each row execute function public.guard_fin_account_parent();

insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values('journal-evidence','journal-evidence',false,10485760,array['application/pdf','image/jpeg','image/png','image/webp'])
on conflict(id) do nothing;
drop policy if exists journal_evidence_read on storage.objects;
create policy journal_evidence_read on storage.objects for select to authenticated
using(bucket_id='journal-evidence' and public.current_role() in ('finance','admin'));
drop policy if exists journal_evidence_upload on storage.objects;
create policy journal_evidence_upload on storage.objects for insert to authenticated
with check(bucket_id='journal-evidence' and public.current_role() in ('finance','admin') and (storage.foldername(name))[1]=auth.uid()::text);

create or replace function public.attach_journal_evidence(p_id text,p_path text,p_name text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform public.fin_require_role();
  if nullif(trim(p_name),'') is null or not exists(select 1 from storage.objects where bucket_id='journal-evidence' and name=p_path) then raise exception 'Uploaded evidence required'; end if;
  update public.fin_journal_entries set attachments=attachments || jsonb_build_array(jsonb_build_object('name',p_name,'path',p_path)) where id=p_id;
  if not found then raise exception 'Journal not found'; end if;
  insert into public.fin_activity(actor,action,ref) select name,'Attached journal evidence',p_id from public.profiles where id=public.current_profile_id();
end $$;

create or replace function public.reverse_manual_journal(p_id text,p_date date,p_defer boolean default true)
returns text language plpgsql security definer set search_path = '' as $$
declare original public.fin_journal_entries%rowtype; result text; reversed_lines jsonb;
begin
  perform public.fin_require_role();
  select * into original from public.fin_journal_entries where id=p_id for update;
  if not found or original.source not in ('journal','fx') or original.status='void' or original.reversal_of is not null then raise exception 'Choose an original manual journal'; end if;
  if p_date is null or p_date<original.date then raise exception 'Reversal date cannot precede the journal date'; end if;
  if exists(select 1 from public.fin_journal_entries where reversal_of=p_id) then raise exception 'A reversal already exists for this journal'; end if;
  select jsonb_agg(jsonb_build_object('accountId',account_id,'dr',credit,'cr',debit,'memo',memo,'contactId',contact_id,'siteId',site_id)) into reversed_lines from public.fin_journal_lines where entry_id=p_id;
  result := public.post_journal('REV-' || original.no,'journal',null,p_date,'Reversal of ' || original.no,original.notes,
    case when original.status='draft' or (p_defer and p_date>(now() at time zone 'Africa/Lagos')::date) then 'draft' else 'published' end,reversed_lines,null);
  update public.fin_journal_entries set reversal_of=p_id,publish_on=case when p_defer then p_date else null end where id=result;
  return result;
end $$;

create or replace function public.save_manual_journal(p_meta jsonb,p_lines jsonb)
returns text language plpgsql security definer set search_path = '' as $$
declare result text; evidence jsonb; item jsonb; dr numeric:=0; cr numeric:=0; debit numeric; credit numeric;
begin
  perform public.fin_require_role();
  if coalesce(p_meta->>'source','') not in ('journal','fx') then raise exception 'Manual journal source required'; end if;
  if nullif(trim(p_meta->>'no'),'') is null then raise exception 'Journal number required'; end if;
  if p_lines is null or jsonb_typeof(p_lines)<>'array' or jsonb_array_length(p_lines)=0 then raise exception 'Journal lines required'; end if;
  for item in select * from jsonb_array_elements(p_lines) loop
    debit:=coalesce((item->>'dr')::numeric,0); credit:=coalesce((item->>'cr')::numeric,0);
    if debit::text in ('NaN','Infinity','-Infinity') or credit::text in ('NaN','Infinity','-Infinity') or debit<0 or credit<0 or (debit>0 and credit>0)
      or debit<>round(debit,2) or credit<>round(credit,2) then raise exception 'Use non-negative two-decimal amounts on one side of each line'; end if;
    dr:=dr+debit; cr:=cr+credit;
  end loop;
  if coalesce(p_meta->>'status','published')='published' and (dr<=0 or dr<>cr) then raise exception 'Journal must have equal positive debits and credits'; end if;
  result := public.post_journal(p_meta->>'no',p_meta->>'source',null,(p_meta->>'date')::date,p_meta->>'ref',p_meta->>'notes',coalesce(p_meta->>'status','published'),p_lines,p_meta->>'siteId');
  for evidence in select * from jsonb_array_elements(coalesce(p_meta->'attachments','[]'::jsonb)) loop
    perform public.attach_journal_evidence(result,evidence->>'path',evidence->>'name');
  end loop;
  if nullif(p_meta->>'reverseDate','') is not null then
    perform public.reverse_manual_journal(result,(p_meta->>'reverseDate')::date,coalesce((p_meta->>'deferReversal')::boolean,true));
  end if;
  return result;
end $$;

create or replace function public.guard_scheduled_reversal()
returns trigger language plpgsql set search_path = '' as $$
begin
  if new.status='published' and old.status<>'published' and new.reversal_of is not null then
    if new.publish_on>(now() at time zone 'Africa/Lagos')::date then raise exception 'Reversal cannot publish before its scheduled date'; end if;
    if not exists(select 1 from public.fin_journal_entries where id=new.reversal_of and status='published') then raise exception 'Publish the original journal first'; end if;
  end if;
  if new.status='void' and old.status<>'void' then
    if exists(select 1 from public.fin_journal_entries where reversal_of=new.id and status='published') then raise exception 'Journal has a published reversal; retain both entries'; end if;
    update public.fin_journal_entries set status='void' where reversal_of=new.id and status='draft';
  end if;
  return new;
end $$;
drop trigger if exists scheduled_reversal_guard on public.fin_journal_entries;
create trigger scheduled_reversal_guard before update of status on public.fin_journal_entries for each row execute function public.guard_scheduled_reversal();

create or replace function public.publish_due_journal_reversals()
returns integer language plpgsql security definer set search_path = '' as $$
declare item record; total integer:=0;
begin
  for item in select r.id from public.fin_journal_entries r join public.fin_journal_entries o on o.id=r.reversal_of
    where r.status='draft' and o.status='published' and (r.publish_on is null or r.publish_on<=(now() at time zone 'Africa/Lagos')::date)
      and (public.fin_locked_until() is null or r.date>public.fin_locked_until()) for update of r skip locked loop
    update public.fin_journal_entries set status='published' where id=item.id;
    insert into public.fin_activity(actor,action,ref) values('System','Published scheduled journal reversal',item.id);
    total:=total+1;
  end loop;
  return total;
end $$;
revoke all on function public.attach_journal_evidence(text,text,text) from public;
revoke all on function public.reverse_manual_journal(text,date,boolean) from public;
revoke all on function public.save_manual_journal(jsonb,jsonb) from public;
revoke all on function public.publish_due_journal_reversals() from public;
grant execute on function public.attach_journal_evidence(text,text,text) to authenticated;
grant execute on function public.reverse_manual_journal(text,date,boolean) to authenticated;
grant execute on function public.save_manual_journal(jsonb,jsonb) to authenticated;

do $$ begin
  if exists(select 1 from pg_extension where extname='pg_cron') then
    perform cron.schedule('publish-journal-reversals','*/15 * * * *','select public.publish_due_journal_reversals()');
  end if;
end $$;
