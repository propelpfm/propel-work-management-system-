-- Selective finance data reset: caller picks which sections to clear.
-- Replaces the all-or-nothing clear_finance_data(boolean,boolean).

drop function if exists public.clear_finance_data(boolean, boolean);

create or replace function public.clear_finance_data(
  p_sections text[],
  p_doc_kinds text[] default null
)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_allowed constant text[] := array['journals','documents','budgets','recurring','migration','contacts','items','accounts'];
  v_kinds constant text[] := array['sales','purchases','other'];
  v_removed jsonb := '{}'::jsonb;
  v_n bigint;
begin
  if not public.fin_can_approve() then
    raise exception 'CFO approval required';
  end if;
  if p_sections is null or array_length(p_sections, 1) is null then
    raise exception 'Select at least one section to clear';
  end if;
  if p_sections <@ v_allowed is not true then
    raise exception 'Unknown section: %', (select s from unnest(p_sections) s where not (s = any(v_allowed)) limit 1);
  end if;
  if p_doc_kinds is not null and not (p_doc_kinds <@ v_kinds) then
    raise exception 'Unknown document group';
  end if;

  alter table public.fin_documents disable trigger all;
  alter table public.fin_journal_entries disable trigger all;
  alter table public.fin_journal_lines disable trigger all;
  begin
    -- Documents (optionally limited to sales / purchases / other groups):
    -- removes the documents AND their posted journal entries + lines.
    if 'documents' = any(p_sections) then
      with doomed_docs as (
        delete from public.fin_documents
        where p_doc_kinds is null
           or ('sales' = any(p_doc_kinds) and kind in ('invoice','receipt','credit_note','quote','sales_order'))
           or ('purchases' = any(p_doc_kinds) and kind in ('bill','payment','expense','vendor_credit'))
           or ('other' = any(p_doc_kinds) and kind not in ('invoice','receipt','credit_note','quote','sales_order','bill','payment','expense','vendor_credit'))
        returning id
      ),
      doomed_entries as (
        delete from public.fin_journal_entries
        where source_id in (select id from doomed_docs)
        returning id
      ),
      doomed_lines as (
        delete from public.fin_journal_lines
        where entry_id in (select id from doomed_entries)
        returning entry_id
      )
      select (select count(*) from doomed_docs) into v_n;
      v_removed := v_removed || jsonb_build_object('documents', v_n);
    end if;

    -- Manual journals (and FX adjustments) not linked to a document.
    if 'journals' = any(p_sections) then
      with doomed as (
        delete from public.fin_journal_entries
        where source in ('journal','fx','depreciation') or source_id is null
        returning id
      ), lines as (
        delete from public.fin_journal_lines where entry_id in (select id from doomed) returning entry_id
      ) select (select count(*) from doomed) into v_n;
      v_removed := v_removed || jsonb_build_object('journals', v_n);
    end if;

    if 'budgets' = any(p_sections) then
      delete from public.fin_budgets; get diagnostics v_n = row_count;
      v_removed := v_removed || jsonb_build_object('budgets', v_n);
    end if;
    if 'recurring' = any(p_sections) then
      delete from public.fin_recurring_journal_runs;
      delete from public.fin_recurring_journals; get diagnostics v_n = row_count;
      delete from public.fin_recurring;
      v_removed := v_removed || jsonb_build_object('recurring', v_n);
    end if;
    if 'migration' = any(p_sections) then
      delete from public.fin_document_allocations;
      delete from public.fin_document_import_refs;
      delete from public.fin_document_import_batches; get diagnostics v_n = row_count;
      v_removed := v_removed || jsonb_build_object('migration_batches', v_n);
    end if;
    if 'contacts' = any(p_sections) then
      delete from public.fin_contacts; get diagnostics v_n = row_count;
      v_removed := v_removed || jsonb_build_object('contacts', v_n);
    end if;
    if 'items' = any(p_sections) then
      delete from public.fin_items; get diagnostics v_n = row_count;
      v_removed := v_removed || jsonb_build_object('items', v_n);
    end if;
    if 'accounts' = any(p_sections) then
      delete from public.fin_accounts; get diagnostics v_n = row_count;
      v_removed := v_removed || jsonb_build_object('accounts', v_n);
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
            'Cleared finance data — sections: ' || array_to_string(p_sections, ', ')
              || coalesce(' (' || array_to_string(p_doc_kinds, ',') || ' docs)', ''),
            'DATA-RESET');

  return v_removed;
end $$;

revoke all on function public.clear_finance_data(text[], text[]) from public, anon;
grant execute on function public.clear_finance_data(text[], text[]) to authenticated;
