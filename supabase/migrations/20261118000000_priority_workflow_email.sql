begin;

create table if not exists public.workflow_email_settings (
  singleton boolean primary key default true check (singleton),
  enabled boolean not null default false,
  enabled_at timestamptz,
  daily_limit integer not null default 80 check (daily_limit between 1 and 80)
);
insert into public.workflow_email_settings (singleton) values (true) on conflict do nothing;

create table if not exists public.workflow_email_daily_usage (
  day date primary key,
  attempts integer not null default 0 check (attempts between 0 and 80)
);

create table if not exists public.workflow_email_outbox (
  id uuid primary key default gen_random_uuid(),
  delivery_token uuid not null default gen_random_uuid(),
  request_id text not null,
  profile_id text references public.profiles(id) on delete set null,
  recipient_email text not null,
  event_kind text not null check (event_kind in ('approval', 'urgent_request', 'overdue')),
  event_key text not null,
  subject text not null,
  message text not null,
  state text not null default 'pending' check (state in ('pending', 'sending', 'sent', 'failed', 'cancelled', 'expired')),
  attempts integer not null default 0,
  created_at timestamptz not null default now(),
  first_attempt_at timestamptz,
  next_attempt_at timestamptz not null default now(),
  locked_until timestamptz,
  provider_id text,
  sent_at timestamptz,
  last_error text,
  unique (request_id, event_kind, event_key, profile_id)
);
create index if not exists workflow_email_ready_idx on public.workflow_email_outbox (state, next_attempt_at);

alter table public.workflow_email_settings enable row level security;
alter table public.workflow_email_daily_usage enable row level security;
alter table public.workflow_email_outbox enable row level security;
revoke all on public.workflow_email_settings, public.workflow_email_daily_usage, public.workflow_email_outbox from public, anon, authenticated;
grant select, insert, update on public.workflow_email_settings, public.workflow_email_daily_usage, public.workflow_email_outbox to service_role;

create or replace function public.queue_priority_workflow_email()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  settings public.workflow_email_settings%rowtype;
  kind text;
  key text;
  roles text[];
  heading text;
  detail text;
begin
  select * into settings from public.workflow_email_settings where singleton;
  if not settings.enabled then return new; end if;

  if tg_op = 'INSERT' then
    if new.priority::text not in ('high', 'critical') then return new; end if;
    kind := 'urgent_request';
    key := 'created';
    heading := 'Urgent new FM request';
    detail := 'Procurement review is required. This email does not authorise expenditure.';
    roles := array['procurement', 'admin'];
    if not exists (select 1 from public.profiles where active and role::text = 'procurement') then
      roles := roles || array['supervisor'];
    end if;
  elsif new.status::text in ('PO_GENERATED', 'SUPERVISOR_APPROVAL')
    and old.status::text not in ('PO_GENERATED', 'SUPERVISOR_APPROVAL') then
    kind := 'approval';
    key := coalesce(new.supervisor_received_at, new.updated_at, now())::text;
    heading := 'Request awaiting approval review';
    detail := 'Supervisor: review and record your decision in the portal. MD/Admin: management oversight; the standard workflow does not add a separate mandatory MD gate.';
    roles := array['supervisor', 'admin'];
  elsif new.sla_breached and not old.sla_breached
    and new.status::text not in ('PAID', 'CLOSED', 'REJECTED') then
    kind := 'overdue';
    key := new.sla_deadline::text;
    heading := 'Overdue request escalation';
    detail := 'Review the overdue request and coordinate the next action in the portal.';
    roles := array['supervisor', 'admin'];
  else
    return new;
  end if;

  insert into public.workflow_email_outbox (request_id, profile_id, recipient_email, event_kind, event_key, subject, message)
  select new.id, recipient.id, recipient.email, kind, key,
    heading || ' - ' || new.request_number,
    heading || E'\n\nRequest: ' || new.request_number || E'\nFacility: ' || new.site_name ||
    E'\nPriority: ' || new.priority::text || E'\n\n' || detail ||
    E'\n\nOpen the request: https://propelwms.com/request/' || new.id ||
    E'\n\nSign in using your own account. Review the request history and supporting documents before acting.'
  from public.profiles recipient
  where recipient.active and recipient.role::text = any(roles)
    and recipient.email ~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$'
  on conflict do nothing;
  return new;
end;
$$;
revoke all on function public.queue_priority_workflow_email() from public, anon, authenticated;
drop trigger if exists requests_queue_priority_email on public.requests;
create trigger requests_queue_priority_email after insert or update on public.requests
for each row execute function public.queue_priority_workflow_email();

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
  select status::text, sla_deadline into request_status, request_deadline from public.requests where id = job.request_id;
  select active, email, role::text into recipient_active, recipient_address, recipient_role from public.profiles where id = job.profile_id;
  if request_status is null or not coalesce(recipient_active, false) or recipient_address is distinct from job.recipient_email
    or (job.event_kind = 'approval' and (request_status not in ('PO_GENERATED', 'SUPERVISOR_APPROVAL') or recipient_role not in ('supervisor', 'admin')))
    or (job.event_kind = 'urgent_request' and (request_status not in ('REQUEST_CREATED', 'PROCUREMENT_REVIEW') or recipient_role not in ('procurement', 'admin', 'supervisor')))
    or (job.event_kind = 'overdue' and (request_status in ('PAID', 'CLOSED', 'REJECTED') or request_deadline > now() or recipient_role not in ('supervisor', 'admin'))) then
    update public.workflow_email_outbox set state = 'cancelled', last_error = 'Request or recipient no longer eligible' where id = job.id;
    return null;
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

create or replace function public.finish_workflow_email(p_id uuid, p_token uuid, p_attempt integer, p_provider_id text, p_retry boolean, p_error text)
returns boolean language plpgsql security definer set search_path = '' as $$
begin
  update public.workflow_email_outbox
  set state = case when p_provider_id is not null then 'sent' when p_retry and attempts < 3 then 'pending' else 'failed' end,
    provider_id = p_provider_id,
    sent_at = case when p_provider_id is not null then now() else null end,
    next_attempt_at = now() + interval '5 minutes' * attempts,
    locked_until = null,
    last_error = case when p_provider_id is not null then null else left(p_error, 300) end
  where id = p_id and delivery_token = p_token and state = 'sending' and attempts = p_attempt;
  return found;
end;
$$;
revoke all on function public.finish_workflow_email(uuid, uuid, integer, text, boolean, text) from public, anon, authenticated;
grant execute on function public.finish_workflow_email(uuid, uuid, integer, text, boolean, text) to service_role;

create or replace function public.enqueue_overdue_workflow_emails()
returns integer language plpgsql security definer set search_path = '' as $$
declare
  queued integer;
begin
  insert into public.workflow_email_outbox (request_id, profile_id, recipient_email, event_kind, event_key, subject, message)
  select request.id, recipient.id, recipient.email, 'overdue', request.sla_deadline::text,
    'Overdue request escalation - ' || request.request_number,
    'An open request has passed its SLA deadline.' || E'\n\nRequest: ' || request.request_number ||
    E'\nFacility: ' || request.site_name || E'\n\nReview and coordinate the next action: https://propelwms.com/request/' || request.id
  from public.requests request
  join public.workflow_email_settings settings on settings.singleton and settings.enabled
  cross join public.profiles recipient
  where request.created_at >= settings.enabled_at and request.sla_deadline < now()
    and request.status::text not in ('PAID', 'CLOSED', 'REJECTED')
    and recipient.active and recipient.role::text in ('supervisor', 'admin')
    and recipient.email ~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$'
  on conflict do nothing;
  get diagnostics queued = row_count;
  return queued;
end;
$$;
revoke all on function public.enqueue_overdue_workflow_emails() from public, anon, authenticated;
grant execute on function public.enqueue_overdue_workflow_emails() to service_role;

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
    order by case event_kind when 'approval' then 0 when 'overdue' then 1 else 2 end, created_at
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

commit;
