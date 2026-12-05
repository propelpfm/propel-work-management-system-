-- One-time finance data reset for pre-go-live testing cleanup.
-- CFO/admin only. Wipes transactional finance data atomically; optional flags
-- also clear setup data (contacts/items) and the chart of accounts.
-- The wipe itself is recorded in fin_activity before returning.

create or replace function public.clear_finance_data(
  p_include_setup boolean default false,
  p_include_accounts boolean default false
)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_journals bigint; v_docs bigint; v_contacts bigint; v_accounts bigint;
begin
  if not public.fin_can_approve() then
    raise exception 'CFO approval required';
  end if;

  select count(*) into v_journals from public.fin_journal_entries;
  select count(*) into v_docs from public.fin_documents;
  select count(*) into v_contacts from public.fin_contacts;
  select count(*) into v_accounts from public.fin_accounts;

  -- Guard/lock triggers block deletes on posted finance records by design;
  -- the wipe is an explicit break-glass action so disable them for this
  -- transaction only, then restore.
  alter table public.fin_documents disable trigger all;
  alter table public.fin_journal_entries disable trigger all;
  alter table public.fin_journal_lines disable trigger all;
  begin
    delete from public.fin_journal_lines;
    delete from public.fin_journal_entries;
    delete from public.fin_documents;
    delete from public.fin_budgets;
    delete from public.fin_recurring;
    delete from public.fin_recurring_journal_runs;
    delete from public.fin_recurring_journals;
    delete from public.fin_document_allocations;
    delete from public.fin_document_import_refs;
    delete from public.fin_document_import_batches;

    if p_include_setup then
      delete from public.fin_items;
      delete from public.fin_contacts;
    end if;
    if p_include_accounts then
      delete from public.fin_accounts;
    end if;
  exception when others then
    alter table public.fin_documents enable trigger all;
    alter table public.fin_journal_entries enable trigger all;
    alter table public.fin_journal_lines enable trigger all;
    raise;
  end;
  alter table public.fin_documents enable trigger all;
  alter table public.fin_journal_entries enable trigger all;
  alter table public.fin_journal_lines enable trigger all;

  insert into public.fin_activity(actor, action, ref)
    values (public.current_profile_id(),
            format('CLEARED ALL FINANCE DATA — %s journal(s), %s document(s) removed%s%s',
                   v_journals, v_docs,
                   case when p_include_setup then ', plus contacts/items' else '' end,
                   case when p_include_accounts then ', plus chart of accounts' else '' end),
            'DATA-RESET');

  return jsonb_build_object('journals', v_journals, 'documents', v_docs);
end $$;

revoke all on function public.clear_finance_data(boolean, boolean) from public, anon;
grant execute on function public.clear_finance_data(boolean, boolean) to authenticated;
