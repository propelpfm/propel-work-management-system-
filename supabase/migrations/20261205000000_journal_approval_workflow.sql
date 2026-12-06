-- Journal/bill approval: finance accountants submit, CFOs approve.
-- Anything an accountant posts stays out of the GL (status 'pending_approval')
-- until a CFO or admin approves. Documents linked to a pending
-- journal wait as 'pending_approval' and restore their intended status on
-- approval or return to 'draft' on rejection. Existing finance users default
-- to 'cfo' so their publishing rights are unchanged.

alter table public.profiles add column if not exists finance_level text;
update public.profiles set finance_level = 'cfo' where finance_level is null;
alter table public.profiles alter column finance_level set default 'cfo';
do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'profiles_finance_level_check') then
    alter table public.profiles add constraint profiles_finance_level_check check (finance_level in ('accountant', 'cfo'));
  end if;
end $$;
alter table public.profiles alter column finance_level set not null;

alter table public.fin_journal_entries
  add column if not exists submitted_by text,
  add column if not exists submitted_at timestamptz,
  add column if not exists approved_by text,
  add column if not exists approved_at timestamptz,
  add column if not exists approval_note text;

create or replace function public.current_finance_level()
returns text language plpgsql stable set search_path = '' as $$
declare v_role text; v_level text;
begin
  v_role := coalesce(public.current_role()::text, '');
  if v_role = 'admin' then return 'cfo'; end if;
  if v_role <> 'finance' then return null; end if;
  select coalesce(finance_level, 'cfo') into v_level from public.profiles where id = public.current_profile_id();
  return coalesce(v_level, 'cfo');
end $$;

create or replace function public.fin_can_approve()
returns boolean language sql stable set search_path = '' as $$
  select public.current_finance_level() = 'cfo'
$$;

-- Admin or an existing CFO assigns accountant/cfo level to a
-- finance profile. Levels only affect finance-role accounts.
create or replace function public.set_finance_level(p_profile_id text, p_level text)
returns void language plpgsql security definer set search_path = '' as $$
declare actor text; target public.profiles%rowtype;
begin
  perform public.fin_require_role();
  if not public.fin_can_approve() then raise exception 'CFO approval level required'; end if;
  if p_level not in ('accountant', 'cfo') then raise exception 'Level must be accountant or cfo'; end if;
  select * into target from public.profiles where id = p_profile_id for update;
  if not found then raise exception 'Profile not found'; end if;
  if target.role::text <> 'finance' then raise exception 'Finance level applies to finance accounts only'; end if;
  update public.profiles set finance_level = p_level where id = target.id;
  select name into actor from public.profiles where id = public.current_profile_id();
  insert into public.fin_activity(actor, action, ref)
  values(coalesce(actor, 'Finance'), 'Set ' || target.name || ' finance level to ' || p_level, target.id);
end $$;
revoke all on function public.set_finance_level(text, text) from public, anon;
grant execute on function public.set_finance_level(text, text) to authenticated;

-- Posting path: accountant journals queue for approval instead of publishing.
create or replace function public.post_journal(
  p_no text, p_source text, p_source_id text, p_date date,
  p_ref text, p_notes text, p_status text, p_lines jsonb, p_site_id text default null
) returns text language plpgsql security definer set search_path = '' as $$
declare e_id text; dr numeric := 0; cr numeric := 0; ln jsonb; lock_until date; actor text;
begin
  perform public.fin_require_role();
  if p_status is null then p_status := 'published'; end if;
  if p_status not in ('draft', 'published') then raise exception 'Invalid journal status'; end if;
  if p_status = 'published' and public.current_finance_level() = 'accountant' then
    p_status := 'pending_approval';
  end if;
  if p_date is null then raise exception 'Journal date required'; end if;
  select public.fin_locked_until() into lock_until;
  if lock_until is not null and p_date <= lock_until then
    raise exception 'The accounting period through % is locked', lock_until;
  end if;
  if p_lines is null or jsonb_typeof(p_lines) <> 'array' or jsonb_array_length(p_lines) = 0 then
    raise exception 'Journal requires at least one line';
  end if;
  for ln in select * from jsonb_array_elements(p_lines) loop
    dr := dr + coalesce((ln->>'dr')::numeric, (ln->>'debit')::numeric, 0);
    cr := cr + coalesce((ln->>'cr')::numeric, (ln->>'credit')::numeric, 0);
  end loop;
  if p_status in ('published', 'pending_approval') and abs(dr - cr) > 0.005 then
    raise exception 'Journal unbalanced: DR % <> CR %', dr, cr;
  end if;
  e_id := 'je_' || gen_random_uuid()::text;
  select name into actor from public.profiles where id = public.current_profile_id();
  insert into public.fin_journal_entries(id, no, source, source_id, date, ref, notes, status, created_by, submitted_by, submitted_at)
  values(e_id, p_no, p_source, p_source_id, p_date, p_ref, p_notes, p_status, coalesce(actor, 'Finance'),
         case when p_status = 'pending_approval' then actor end,
         case when p_status = 'pending_approval' then now() end);
  insert into public.fin_journal_lines(entry_id, account_id, debit, credit, memo, contact_id, site_id)
  select e_id,
         coalesce(l->>'accountId', l->>'account_id'),
         coalesce((l->>'dr')::numeric, (l->>'debit')::numeric, 0),
         coalesce((l->>'cr')::numeric, (l->>'credit')::numeric, 0),
         l->>'memo',
         coalesce(l->>'contactId', l->>'contact_id'),
         coalesce(l->>'siteId', l->>'site_id', p_site_id)
  from jsonb_array_elements(p_lines) l
  where coalesce((l->>'dr')::numeric, (l->>'debit')::numeric, 0) > 0
     or coalesce((l->>'cr')::numeric, (l->>'credit')::numeric, 0) > 0;
  if p_status = 'pending_approval' and p_source_id is not null then
    update public.fin_documents set status = 'pending_approval',
      payload = payload || jsonb_build_object('pendingStatus', status)
    where id = p_source_id and status <> 'pending_approval';
  end if;
  insert into public.fin_activity(actor, action, ref)
  values(coalesce(actor, 'Finance'),
         case when p_status = 'pending_approval' then 'Submitted journal ' || p_no || ' for approval' else 'Posted journal ' || p_no end,
         e_id);
  return e_id;
end $$;
revoke all on function public.post_journal(text, text, text, date, text, text, text, jsonb, text) from public;
grant execute on function public.post_journal(text, text, text, date, text, text, text, jsonb, text) to authenticated;

-- Direct publish is a CFO-only action; accountants submit instead.
create or replace function public.publish_fin_journal(p_id text)
returns void language plpgsql security definer set search_path = '' as $$
declare e public.fin_journal_entries%rowtype; dr numeric; cr numeric; lock_until date;
begin
  perform public.fin_require_role();
  if public.current_finance_level() = 'accountant' then raise exception 'Finance accountants submit journals for CFO approval'; end if;
  select * into e from public.fin_journal_entries where id = p_id for update;
  if not found then raise exception 'Journal entry not found'; end if;
  if e.status = 'pending_approval' then raise exception 'Pending journals are published through approval'; end if;
  if e.status <> 'draft' then raise exception 'Only draft journals can be published'; end if;
  select public.fin_locked_until() into lock_until;
  if lock_until is not null and e.date <= lock_until then
    raise exception 'Journal is in a locked accounting period';
  end if;
  select coalesce(sum(debit), 0), coalesce(sum(credit), 0) into dr, cr from public.fin_journal_lines where entry_id = e.id;
  if dr = 0 or abs(dr - cr) > 0.005 then raise exception 'Journal unbalanced: DR % <> CR %', dr, cr; end if;
  update public.fin_journal_entries set status = 'published' where id = e.id;
end $$;
revoke all on function public.publish_fin_journal(text) from public;
grant execute on function public.publish_fin_journal(text) to authenticated;

-- accountant (or any finance user) submits a saved draft for approval. Linked
-- documents wait as 'pending_approval'; a draft document intends to issue.
create or replace function public.submit_fin_journal(p_id text)
returns void language plpgsql security definer set search_path = '' as $$
declare e public.fin_journal_entries%rowtype; actor text;
begin
  perform public.fin_require_role();
  select * into e from public.fin_journal_entries where id = p_id for update;
  if not found then raise exception 'Journal entry not found'; end if;
  if e.status <> 'draft' then raise exception 'Only draft journals can be submitted for approval'; end if;
  select name into actor from public.profiles where id = public.current_profile_id();
  update public.fin_journal_entries
  set status = 'pending_approval', submitted_by = coalesce(actor, 'Finance'), submitted_at = now(), approval_note = null
  where id = e.id;
  if e.source_id is not null then
    update public.fin_documents set status = 'pending_approval',
      payload = payload || jsonb_build_object('pendingStatus', case when status = 'draft' then 'issued' else status end)
    where id = e.source_id and status <> 'pending_approval';
  end if;
  insert into public.fin_activity(actor, action, ref)
  values(coalesce(actor, 'Finance'), 'Submitted journal ' || e.no || ' for approval', e.id);
end $$;
revoke all on function public.submit_fin_journal(text) from public;
grant execute on function public.submit_fin_journal(text) to authenticated;

-- CFO/admin approves: balance + period checks, then publish and
-- release the linked document to the status it was raised with.
create or replace function public.approve_fin_journal(p_id text)
returns void language plpgsql security definer set search_path = '' as $$
declare e public.fin_journal_entries%rowtype; dr numeric; cr numeric; lock_until date; actor text;
begin
  perform public.fin_require_role();
  if not public.fin_can_approve() then raise exception 'CFO approval required'; end if;
  select * into e from public.fin_journal_entries where id = p_id for update;
  if not found then raise exception 'Journal entry not found'; end if;
  if e.status <> 'pending_approval' then raise exception 'Only journals awaiting approval can be approved'; end if;
  select public.fin_locked_until() into lock_until;
  if lock_until is not null and e.date <= lock_until then
    raise exception 'Journal is in a locked accounting period';
  end if;
  select coalesce(sum(debit), 0), coalesce(sum(credit), 0) into dr, cr from public.fin_journal_lines where entry_id = e.id;
  if dr = 0 or abs(dr - cr) > 0.005 then raise exception 'Journal unbalanced: DR % <> CR %', dr, cr; end if;
  select name into actor from public.profiles where id = public.current_profile_id();
  update public.fin_journal_entries set status = 'published', approved_by = coalesce(actor, 'Finance'), approved_at = now() where id = e.id;
  if e.source_id is not null then
    update public.fin_documents
    set status = coalesce(nullif(payload->>'pendingStatus', ''), 'issued'), payload = payload - 'pendingStatus'
    where id = e.source_id and status = 'pending_approval';
  end if;
  insert into public.fin_activity(actor, action, ref)
  values(coalesce(actor, 'Finance'), 'Approved journal ' || e.no || ' (submitted by ' || coalesce(e.submitted_by, e.created_by) || ')', e.id);
end $$;
revoke all on function public.approve_fin_journal(text) from public;
grant execute on function public.approve_fin_journal(text) to authenticated;

-- Rejection returns the journal (and its document) to draft with a reason.
create or replace function public.reject_fin_journal(p_id text, p_reason text)
returns void language plpgsql security definer set search_path = '' as $$
declare e public.fin_journal_entries%rowtype; actor text;
begin
  perform public.fin_require_role();
  if not public.fin_can_approve() then raise exception 'CFO approval required'; end if;
  if nullif(trim(coalesce(p_reason, '')), '') is null then raise exception 'A rejection reason is required'; end if;
  select * into e from public.fin_journal_entries where id = p_id for update;
  if not found then raise exception 'Journal entry not found'; end if;
  if e.status <> 'pending_approval' then raise exception 'Only journals awaiting approval can be rejected'; end if;
  select name into actor from public.profiles where id = public.current_profile_id();
  update public.fin_journal_entries set status = 'draft', approval_note = trim(p_reason) where id = e.id;
  update public.fin_documents set status = 'draft', payload = payload - 'pendingStatus'
  where id = e.source_id and status = 'pending_approval';
  insert into public.fin_activity(actor, action, ref)
  values(coalesce(actor, 'Finance'), 'Returned journal ' || e.no || ' to draft: ' || trim(p_reason), e.id);
end $$;
revoke all on function public.reject_fin_journal(text, text) from public;
grant execute on function public.reject_fin_journal(text, text) to authenticated;

-- A document waiting on approval cannot leave that state until its journal is
-- decided (approval publishes first, rejection returns it to draft).
create or replace function public.guard_fin_doc_pending()
returns trigger language plpgsql set search_path = '' as $$
begin
  if tg_op = 'UPDATE' and old.status = 'pending_approval' and new.status not in ('pending_approval', 'draft', 'void')
     and exists (select 1 from public.fin_journal_entries e where e.source_id = old.id and e.status = 'pending_approval') then
    raise exception 'Document is awaiting CFO approval';
  end if;
  if tg_op = 'DELETE' and old.status = 'pending_approval' then
    raise exception 'Document is awaiting CFO approval';
  end if;
  return coalesce(new, old);
end $$;
drop trigger if exists fin_doc_pending_guard on public.fin_documents;
create trigger fin_doc_pending_guard before update or delete on public.fin_documents
for each row execute function public.guard_fin_doc_pending();
