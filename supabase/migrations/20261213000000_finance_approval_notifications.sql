-- In-app notifications for the finance approval workflow (item 17):
-- CFOs are told when a journal is submitted; the submitter is told when it is
-- approved or returned; and anything sitting >1 working day escalates to admin
-- (MD override), matching the FM request flow.

create or replace function public.notify_fin_journal_event()
returns trigger language plpgsql security definer set search_path = '' as $$
declare v_kind text := case new.source
  when 'bill' then 'Bill' when 'invoice' then 'Invoice' when 'expense' then 'Expense'
  when 'payment' then 'Payment' when 'receipt' then 'Receipt' when 'fx' then 'FX journal'
  when 'credit_note' then 'Credit note' when 'vendor_credit' then 'Vendor credit'
  when 'facility_bill' then 'Facility bill' when 'facility_payment' then 'Facility payment'
  else 'Journal' end;
begin
  -- Submitted for approval -> every CFO-level finance profile is notified
  if new.status = 'pending_approval' and old.status is distinct from 'pending_approval' then
    insert into public.notifications (profile_id, title, body, link)
    select p.id, v_kind || ' awaiting your approval',
           new.no || ' submitted by ' || coalesce(new.submitted_by, new.created_by),
           '/finance/ledger/journals'
    from public.profiles p
    where p.active = true and p.role::text = 'finance' and coalesce(p.finance_level, 'cfo') = 'cfo'
    on conflict do nothing;
  -- Approved -> the person who submitted is told
  elsif old.status = 'pending_approval' and new.status = 'published' then
    insert into public.notifications (profile_id, title, body, link)
    select p.id, 'Your ' || lower(v_kind) || ' was approved',
           new.no || ' was approved by ' || coalesce(new.approved_by, 'the CFO') || ' and posted to the ledger',
           '/finance/ledger/journals'
    from public.profiles p
    where p.active = true and p.name in (new.submitted_by, new.created_by)
    on conflict do nothing;
  -- Returned for correction -> the submitter gets the reason
  elsif old.status = 'pending_approval' and new.status = 'draft' then
    insert into public.notifications (profile_id, title, body, link)
    select p.id, 'Your ' || lower(v_kind) || ' was returned for correction',
           new.no || ': ' || coalesce(new.approval_note, 'no reason given'),
           '/finance/ledger/journals'
    from public.profiles p
    where p.active = true and p.name in (new.submitted_by, new.created_by)
    on conflict do nothing;
  end if;
  return new;
end $$;
drop trigger if exists fin_journal_notify on public.fin_journal_entries;
create trigger fin_journal_notify
after insert or update of status on public.fin_journal_entries
for each row execute function public.notify_fin_journal_event();

-- Escalation: journals pending for more than one working day notify admins
-- (the MD override). Each entry escalates once — repeat runs skip it.
create or replace function public.notify_stale_finance_approvals()
returns integer language plpgsql security definer set search_path = '' as $$
declare v_count integer := 0;
begin
  insert into public.notifications (profile_id, title, body, link)
  select p.id, 'Approval overdue — finance escalation',
         e.no || ' has awaited CFO approval since ' || to_char(e.submitted_at at time zone 'Africa/Lagos', 'DD Mon YYYY') || ' (submitted by ' || coalesce(e.submitted_by, e.created_by) || '). You can action it.',
         '/finance/ledger/journals'
  from public.fin_journal_entries e
  cross join public.profiles p
  where e.status = 'pending_approval'
    and e.submitted_at < now() - interval '1 day'
    and p.active = true and p.role::text = 'admin'
    and not exists (
      select 1 from public.notifications n
      where n.profile_id = p.id and n.body like e.no || ' has awaited CFO approval%'
    );
  get diagnostics v_count = row_count;
  return v_count;
end $$;
revoke all on function public.notify_stale_finance_approvals() from public;
grant execute on function public.notify_stale_finance_approvals() to authenticated;
