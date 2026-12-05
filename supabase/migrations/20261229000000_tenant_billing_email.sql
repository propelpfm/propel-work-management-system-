-- Tenant billing emails: "Send rent invoice" and "Request service charge" queue
-- real emails through the Resend workflow outbox instead of opening a mailto
-- composer. One outbox row per recipient; the same event_key cannot be queued
-- twice while a row for it is pending, sending or sent.
begin;

alter table public.workflow_email_outbox drop constraint if exists workflow_email_outbox_event_kind_check;
alter table public.workflow_email_outbox add constraint workflow_email_outbox_event_kind_check
  check (event_kind in ('approval', 'urgent_request', 'overdue', 'payment', 'tenant_billing'));

-- Tenant recipients are external contacts like payment recipients: no staff
-- profile and no request eligibility gate — only a deliverable address.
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
  if job.event_kind in ('payment', 'tenant_billing') then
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

-- Queue a tenant billing email. Admin only (matches canManageTenants).
create or replace function public.queue_tenant_billing_email(
  p_tenant_id uuid, p_kind text, p_period text, p_due_date date default null
) returns text language plpgsql security definer set search_path = '' as $$
declare
  t public.tenants%rowtype;
  site_name text;
  subj text;
  msg text;
  units_label text;
  key text;
  recipient text;
  recipients text[];
  queued integer := 0;
begin
  if coalesce(public.current_role()::text, '') <> 'admin' then raise exception 'Admin access required'; end if;
  if p_kind not in ('rent', 'service_charge') then raise exception 'Unsupported billing email kind'; end if;
  if p_period is null or btrim(p_period) = '' then raise exception 'A billing period is required'; end if;
  if not exists (select 1 from public.workflow_email_settings where singleton and enabled) then
    return 'Email notifications are disabled';
  end if;
  select * into t from public.tenants where id = p_tenant_id;
  if not found then raise exception 'Tenant not found'; end if;
  select name into site_name from public.sites where id = t.site_id;
  recipients := array(
    select distinct lower(btrim(e))
    from unnest(coalesce(t.emails, '{}') || array[coalesce(t.email, '')]) as e
    where btrim(e) ~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$'
  );
  if coalesce(array_length(recipients, 1), 0) = 0 then
    raise exception 'This tenant has no valid email address on file';
  end if;
  units_label := coalesce(
    (select string_agg(u->>'label', ', ') from jsonb_array_elements(t.units) u where coalesce(u->>'label','') <> ''),
    nullif(t.unit, ''), '—');
  if p_kind = 'rent' then
    key := 'rent:' || left(btrim(p_period), 80);
    subj := 'Rent Invoice — ' || coalesce(site_name, 'Facility') || ' — ' || btrim(p_period);
    msg := 'Dear ' || t.name || E',\n\n'
      || 'This is your rent invoice for ' || btrim(p_period) || ' at ' || coalesce(site_name, 'your facility') || '.' || E'\n'
      || 'Unit(s): ' || units_label || E'\n\n'
      || 'Rent due: NGN ' || trim(to_char(t.monthly_rent, '999,999,999,990.00')) || E'\n\n'
      || 'Please remit payment to the facility account. Contact the facility manager with any questions.' || E'\n\n'
      || 'Propel Properties & Facilities Services Ltd.';
  else
    key := 'service_charge:' || left(btrim(p_period), 80);
    subj := 'Service Charge Invoice — ' || coalesce(site_name, 'Facility') || ' — ' || btrim(p_period);
    msg := 'Dear ' || t.name || E',\n\n'
      || 'This is your service charge invoice for ' || btrim(p_period) || ' at ' || coalesce(site_name, 'your facility') || ', ' || units_label || '.' || E'\n\n'
      || 'Service charge: NGN ' || trim(to_char(t.service_charge, '999,999,999,990.00')) || E'\n'
      || case when p_due_date is not null then 'Payment due: ' || to_char(p_due_date, 'DD Month YYYY') || E'\n' else '' end
      || E'\nPlease remit payment to the facility account. Contact the facility manager with any questions.' || E'\n\n'
      || 'Propel Properties & Facilities Services Ltd.';
  end if;
  foreach recipient in array recipients loop
    insert into public.workflow_email_outbox (request_id, profile_id, recipient_email, event_kind, event_key, subject, message)
    select t.id::text, null, recipient, 'tenant_billing', key, subj, msg
    where not exists (
      select 1 from public.workflow_email_outbox o
      where o.event_kind = 'tenant_billing' and o.request_id = t.id::text and o.event_key = key
        and lower(o.recipient_email) = recipient and o.state in ('pending', 'sending', 'sent')
    );
    if found then queued := queued + 1; end if;
  end loop;
  if queued = 0 then
    return 'This ' || case when p_kind = 'rent' then 'rent invoice' else 'service charge invoice' end
      || ' is already queued or sent to all recipients';
  end if;
  return 'Queued for ' || queued || ' recipient' || case when queued > 1 then 's' else '' end;
end;
$$;
revoke all on function public.queue_tenant_billing_email(uuid, text, text, date) from public, anon;
grant execute on function public.queue_tenant_billing_email(uuid, text, text, date) to authenticated;

commit;
