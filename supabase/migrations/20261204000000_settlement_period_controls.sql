create index if not exists fin_allocations_target_idx on public.fin_document_allocations(target_id,created_at);
create index if not exists fin_allocations_settlement_idx on public.fin_document_allocations(settlement_id);

create or replace function public.fin_is_settlement_cache_update(p_old jsonb,p_new jsonb)
returns boolean language plpgsql stable set search_path='' as $$
declare old_payload jsonb:=coalesce(nullif(p_old->'payload','null'::jsonb),'{}');new_payload jsonb:=coalesce(nullif(p_new->'payload','null'::jsonb),'{}');old_paid numeric;new_paid numeric;old_credits numeric;new_credits numeric;cash numeric;credits numeric;total numeric;expected_status text;
begin
 if p_old->>'kind' not in ('invoice','bill') or p_old->>'status' not in ('issued','part_paid','paid') or (p_old-array['paid','status','payload']) is distinct from (p_new-array['paid','status','payload']) or (old_payload-'creditsApplied') is distinct from (new_payload-'creditsApplied') then return false;end if;
 old_paid:=coalesce((p_old->>'paid')::numeric,0);new_paid:=coalesce((p_new->>'paid')::numeric,0);old_credits:=coalesce((old_payload->>'creditsApplied')::numeric,0);new_credits:=coalesce((new_payload->>'creditsApplied')::numeric,0);total:=(p_old->>'total')::numeric;
 if total<=0 or new_paid<old_paid or new_credits<old_credits or new_paid+new_credits>total then return false;end if;
 expected_status:=case when new_paid+new_credits=total then 'paid' when new_paid+new_credits>0 then 'part_paid' else 'issued' end;
 if p_new->>'status' is distinct from expected_status then return false;end if;
 select coalesce(sum(amount) filter(where kind='cash'),0),coalesce(sum(amount) filter(where kind='credit'),0) into cash,credits from public.fin_document_allocations where target_id=p_old->>'id' and created_at=transaction_timestamp();
 return new_paid-old_paid=cash and new_credits-old_credits=credits;
end $$;
revoke all on function public.fin_is_settlement_cache_update(jsonb,jsonb) from public,anon,authenticated;

create or replace function public.guard_fin_document()
returns trigger language plpgsql set search_path='' as $$
declare lock_until date;
begin
 if tg_op='DELETE' then
  if old.status<>'draft' or old.kind='lock' then raise exception 'Financial documents cannot be deleted — void them instead';end if;return old;
 end if;
 if tg_op='UPDATE' then
  if current_user not in ('authenticated','anon') then
   if public.fin_is_settlement_cache_update(to_jsonb(old),to_jsonb(new)) then return new;end if;
  end if;
 end if;
 select public.fin_locked_until() into lock_until;
 if tg_op='INSERT' then
  if new.kind<>'lock' and lock_until is not null and new.date<=lock_until then raise exception 'The accounting period through % is locked',lock_until;end if;return new;
 end if;
 if old.kind='lock' then return new;end if;
 if old.status='void' then raise exception 'Voided documents cannot be edited';end if;
 if lock_until is not null and old.date<=lock_until then raise exception 'Document is in a locked accounting period (through %)',lock_until;end if;
 if exists(select 1 from public.fin_journal_entries where source_id=old.id and status='published') and (new.no is distinct from old.no or new.date is distinct from old.date or new.total is distinct from old.total or new.site_id is distinct from old.site_id or new.contact_id is distinct from old.contact_id) then raise exception 'Posted documents are immutable — void and re-issue instead';end if;
 return new;
end $$;

create or replace function public.enforce_fin_section_lock()
returns trigger language plpgsql security definer set search_path='' as $$
declare old_source text;new_source text;old_date date;new_date date;cutoff date;
begin
 if tg_table_name='fin_documents' then
  if (tg_op<>'INSERT' and old.kind='lock') or (tg_op<>'DELETE' and new.kind='lock') then perform pg_advisory_xact_lock(726302);else perform pg_advisory_xact_lock_shared(726302);end if;
 else perform pg_advisory_xact_lock_shared(726302);end if;
 if tg_table_name='fin_documents' then
  if tg_op='UPDATE' then if public.fin_is_settlement_cache_update(to_jsonb(old),to_jsonb(new)) then return new;end if;end if;
  if tg_op<>'INSERT' and old.kind<>'lock' then old_source:=old.kind;old_date:=old.date;end if;
  if tg_op<>'DELETE' and new.kind<>'lock' then new_source:=new.kind;new_date:=new.date;end if;
 elsif tg_table_name='fin_journal_entries' then
  if tg_op='UPDATE' and (to_jsonb(new)-'attachments')=(to_jsonb(old)-'attachments') then return new;end if;
  if tg_op<>'INSERT' then old_source:=old.source;old_date:=old.date;end if;
  if tg_op<>'DELETE' then new_source:=new.source;new_date:=new.date;end if;
 else
  if tg_op<>'INSERT' then select source,date into old_source,old_date from public.fin_journal_entries where id=old.entry_id;end if;
  if tg_op<>'DELETE' then select source,date into new_source,new_date from public.fin_journal_entries where id=new.entry_id;end if;
 end if;
 if old_date is not null then cutoff:=public.fin_section_locked_until(public.fin_source_section(old_source));if cutoff is not null and old_date<=cutoff then raise exception '% transactions through % are locked',public.fin_source_section(old_source),cutoff;end if;end if;
 if new_date is not null then cutoff:=public.fin_section_locked_until(public.fin_source_section(new_source));if cutoff is not null and new_date<=cutoff then raise exception '% transactions through % are locked',public.fin_source_section(new_source),cutoff;end if;end if;
 if tg_op='DELETE' then return old;end if;return new;
end $$;
