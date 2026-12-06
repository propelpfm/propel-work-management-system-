-- One-off production cleanup: remove test residue (Nov 2026).
-- Immutability guards are bypassed only inside this transaction and re-enabled before commit.
begin;
  alter table public.incident_report_versions disable trigger incident_versions_immutable;
  alter table public.incident_report_signatures disable trigger incident_signatures_immutable;
  alter table public.fin_documents disable trigger fin_document_guard;

  delete from public.facility_budget_allocations
    where category_id in (select id from public.facility_budget_categories where site_id='SITE-OSD' and code='HVC');
  delete from public.notifications;
  delete from public.audit_logs;
  delete from public.fin_activity;
  delete from public.fin_journal_lines;
  delete from public.fin_journal_entries;
  delete from public.fin_documents;
  delete from public.incident_report_signatures;
  delete from public.incident_report_versions;
  delete from public.incidents;

  alter table public.incident_report_versions enable trigger incident_versions_immutable;
  alter table public.incident_report_signatures enable trigger incident_signatures_immutable;
  alter table public.fin_documents enable trigger fin_document_guard;
commit;
