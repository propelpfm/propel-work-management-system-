-- Optional payment notification email (item 14.5): finance can tick "email the
-- vendor" when recording a payment. The message goes through the existing
-- workflow_email_outbox pipeline with a new 'payment' event kind; the
-- recipient is the vendor's contact email, not a staff profile.

alter table public.workflow_email_outbox drop constraint if exists workflow_email_outbox_event_kind_check;
alter table public.workflow_email_outbox add constraint workflow_email_outbox_event_kind_check
  check (event_kind in ('approval', 'urgent_request', 'overdue', 'payment'));

-- Vendor emails have no staff profile and no backing request, so the request/
-- profile eligibility checks only apply to the staff-facing event kinds.
create or replace function public.claim_workflow_email(p_id uuid, p_token uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  settings public.workflow_email_settings%rowtype;
  job public.workflow_email_outbox%rowtype;
  request_status text;
  recipient_active boolean;
  recipient_address text;
  recipient_role text;
  request_deadline timestamptz;
  quota integer;
  today_utc date := (now() at time zone 'UTC')::date;
begin
  select * into settings from public.workflow_email_settings where singleton;
  if not settings.enabled then return null; end if;
  select * into job from public.workflow_email_outbox where id = p_id and delivery_token = p_token for update;
  if not found or job.state not in ('pending', 'sending') or job.next_attempt_at > now()
    or (job.state = 'sending' and job.locked_until > now()) then return null; end if;
  if job.created_at < now() - interval '24 hours' or job.first_attempt_at < now() - interval '22 hours' then
    update public.workflow_email_outbox set state = 'expired', last_error = 'Alert expired; consult the portal queue' where id = job.id;
    return null;
  end if;
  if job.attempts >= 3 then
    update public.workflow_email_outbox set state = 'failed', last_error = 'Retry limit reached' where id = job.id;
    return null;
  end if;
  if job.event_kind = 'payment' then
    -- one-off vendor notification: only the address must still be deliverable
    if job.recipient_email !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$' then
      update public.workflow_email_outbox set state = 'cancelled', last_error = 'Recipient no longer eligible' where id = job.id;
      return null;
    end if;
  else
    select status::text, sla_deadline into request_status, request_deadline from public.requests where id = job.request_id;
    select active, email, role::text into recipient_active, recipient_address, recipient_role from public.profiles where id = job.profile_id;
    if request_status is null or not coalesce(recipient_active, false) or recipient_address is distinct from job.recipient_email
      or (job.event_kind = 'approval' and (request_status not in ('PO_GENERATED', 'SUPERVISOR_APPROVAL') or recipient_role not in ('supervisor', 'admin')))
      or (job.event_kind = 'urgent_request' and (request_status not in ('REQUEST_CREATED', 'PROCUREMENT_REVIEW') or recipient_role not in ('procurement', 'admin', 'supervisor')))
      or (job.event_kind = 'overdue' and (request_status in ('PAID', 'CLOSED', 'REJECTED') or request_deadline > now() or recipient_role not in ('supervisor', 'admin'))) then
      update public.workflow_email_outbox set state = 'cancelled', last_error = 'Request or recipient no longer eligible' where id = job.id;
      return null;
    end if;
  end if;
  insert into public.workflow_email_daily_usage (day) values (today_utc) on conflict do nothing;
  update public.workflow_email_daily_usage set attempts = attempts + 1
    where day = today_utc and attempts < settings.daily_limit returning attempts into quota;
  if not found then
    update public.workflow_email_outbox set state = 'pending', locked_until = null,
      next_attempt_at = ((today_utc + 1)::timestamp at time zone 'UTC'), last_error = 'Daily workflow-email allowance reached'
      where id = job.id;
    return null;
  end if;
  update public.workflow_email_outbox set state = 'sending', attempts = attempts + 1,
    first_attempt_at = coalesce(first_attempt_at, now()), locked_until = now() + interval '3 minutes'
    where id = job.id returning * into job;
  return jsonb_build_object('id', job.id, 'to', job.recipient_email, 'subject', job.subject, 'message', job.message, 'attempt', job.attempts);
end;
$$;
revoke all on function public.claim_workflow_email(uuid, uuid) from public, anon, authenticated;
grant execute on function public.claim_workflow_email(uuid, uuid) to service_role;

-- Queue a payment notification for the vendor on a posted payment document.
create or replace function public.queue_payment_notification(p_doc_no text)
returns text language plpgsql security definer set search_path = '' as $$
declare
  d record; vendor record; bank_name text; wht numeric; net numeric;
  msg text; subj text;
begin
  if coalesce(public.current_role()::text, '') not in ('finance','admin') then raise exception 'Finance access required'; end if;
  if not exists (select 1 from public.workflow_email_settings where singleton and enabled) then return 'Email notifications are disabled'; end if;
  select * into d from public.fin_documents where no = p_doc_no and kind in ('payment','receipt');
  if not found then raise exception 'Payment document not found'; end if;
  select * into vendor from public.fin_contacts where id = d.contact_id;
  if not found or coalesce(vendor.email, '') !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$'
    then raise exception 'The % has no email address on record', case when d.kind='payment' then 'vendor' else 'customer' end; end if;
  select code || ' · ' || name into bank_name from public.fin_accounts where id = d.payload->>'bankAccountId';
  wht := coalesce((d.payload->>'wht')::numeric, 0);
  net := d.total - wht;
  subj := 'Payment notification - ' || d.no;
  msg := 'Dear ' || vendor.name || E',\n\n'
    || case when d.kind = 'payment' then 'This confirms a payment made to you' else 'This confirms a receipt recorded from you' end
    || ' by Propel.' || E'\n\n'
    || 'Payment reference: ' || d.no || E'\n'
    || 'Date: ' || d.date::text || E'\n'
    || 'Method: ' || coalesce(d.payload->>'method', 'bank_transfer') || E'\n'
    || coalesce('Paid through: ' || bank_name || E'\n', '')
    || 'Gross amount: NGN ' || trim(to_char(d.total, '999,999,999,990.00')) || E'\n'
    || case when wht > 0 then 'Withholding tax deducted: NGN ' || trim(to_char(wht, '999,999,999,990.00')) || E'\n' else '' end
    || 'Net ' || case when d.kind = 'payment' then 'paid' else 'received' end || ': NGN ' || trim(to_char(net, '999,999,999,990.00')) || E'\n'
    || coalesce(E'\nNote: ' || (d.payload->>'memo') || E'\n', '')
    || E'\nPlease retain this message for your records.';
  insert into public.workflow_email_outbox (request_id, profile_id, recipient_email, event_kind, event_key, subject, message)
  select d.id, null, vendor.email, 'payment', d.no, subj, msg
  where not exists (
    select 1 from public.workflow_email_outbox o
    where o.event_kind = 'payment' and o.event_key = d.no and o.recipient_email = vendor.email
      and o.state in ('pending','sending','sent')
  );
  if not found then return 'A notification for this payment is already queued or sent'; end if;
  return 'Payment notification queued for ' || vendor.email;
end $$;
revoke all on function public.queue_payment_notification(text) from public, anon;
grant execute on function public.queue_payment_notification(text) to authenticated;

-- Pick up 'payment' rows alongside the existing kinds when dispatching.
create or replace function public.dispatch_workflow_emails()
returns integer language plpgsql security definer set search_path = '' as $$
declare
  job record;
  dispatched integer := 0;
begin
  if not exists (select 1 from public.workflow_email_settings where singleton and enabled) then return 0; end if;
  perform pg_advisory_xact_lock(611180001);
  perform public.enqueue_overdue_workflow_emails();
  update public.workflow_email_outbox set state = 'expired', last_error = 'Alert expired; consult the portal queue'
    where state in ('pending', 'sending') and created_at < now() - interval '24 hours';
  for job in
    select id, delivery_token from public.workflow_email_outbox
    where state in ('pending', 'sending') and next_attempt_at <= now()
      and (locked_until is null or locked_until <= now())
    order by case event_kind when 'approval' then 0 when 'payment' then 1 when 'overdue' then 2 else 3 end, created_at
    limit 2 for update skip locked
  loop
    perform net.http_post(
      url := 'https://zibibvbhzzkfqrzzhhgt.supabase.co/functions/v1/send-workflow-email',
      headers := '{"Content-Type":"application/json"}'::jsonb,
      body := jsonb_build_object('id', job.id, 'token', job.delivery_token), timeout_milliseconds := 30000
    );
    update public.workflow_email_outbox set locked_until = now() + interval '1 minute' where id = job.id;
    dispatched := dispatched + 1;
  end loop;
  return dispatched;
end;
$$;
revoke all on function public.dispatch_workflow_emails() from public, anon, authenticated;
grant execute on function public.dispatch_workflow_emails() to service_role;
