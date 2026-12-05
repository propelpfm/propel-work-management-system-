create table if not exists public.property_units (
  id uuid primary key default gen_random_uuid(),
  site_id text not null references public.sites(id) on delete restrict,
  label text not null check (length(trim(label)) between 1 and 100),
  unit_type text not null check (length(trim(unit_type)) between 1 and 100),
  floor text not null default '' check (length(floor) <= 100),
  market_rent numeric(14,2) not null default 0 check (market_rent >= 0),
  current_tenant_id uuid references public.tenants(id) on delete restrict,
  change_note text not null default '' check (length(change_note) <= 2000),
  revision bigint not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index if not exists property_units_site_label_idx on public.property_units(site_id, lower(trim(label)));
create index if not exists property_units_tenant_idx on public.property_units(current_tenant_id) where current_tenant_id is not null;

create table if not exists public.tenancy_activity (
  id uuid primary key default gen_random_uuid(),
  site_id text not null references public.sites(id) on delete restrict,
  entity_type text not null check (entity_type in ('unit', 'tenant')),
  entity_id uuid not null,
  related_tenant_ids uuid[] not null default '{}',
  action text not null check (action in ('created', 'updated', 'deleted', 'note')),
  actor_id text,
  actor_name text not null,
  actor_role text not null,
  before_data jsonb,
  after_data jsonb,
  note text not null default '' check (length(note) <= 4000),
  created_at timestamptz not null default clock_timestamp()
);
create index if not exists tenancy_activity_entity_date_idx on public.tenancy_activity(entity_type, entity_id, created_at desc);
create index if not exists tenancy_activity_site_date_idx on public.tenancy_activity(site_id, created_at desc);
create index if not exists tenancy_activity_related_tenants_idx on public.tenancy_activity using gin(related_tenant_ids);
alter table public.property_units enable row level security;
alter table public.tenancy_activity enable row level security;
revoke all on public.property_units, public.tenancy_activity from anon, authenticated;
grant select, insert, update on public.property_units to authenticated;
grant select on public.tenancy_activity to authenticated;
drop policy if exists property_units_read on public.property_units;
create policy property_units_read on public.property_units for select to authenticated using (
  public.current_role() in ('admin', 'supervisor', 'finance') or site_id = any(public.current_site_ids())
);
drop policy if exists property_units_create on public.property_units;
create policy property_units_create on public.property_units for insert to authenticated with check (public.current_role() = 'admin');
drop policy if exists property_units_update on public.property_units;
create policy property_units_update on public.property_units for update to authenticated using (public.current_role() = 'admin') with check (public.current_role() = 'admin');
drop policy if exists tenancy_activity_read on public.tenancy_activity;
create policy tenancy_activity_read on public.tenancy_activity for select to authenticated using (
  public.current_role() in ('admin', 'supervisor', 'finance') or site_id = any(public.current_site_ids())
);

create or replace function public.guard_property_unit()
returns trigger language plpgsql set search_path = public, pg_temp as $$
begin
  if tg_op = 'UPDATE' then
    if new.id is distinct from old.id or new.site_id is distinct from old.site_id then raise exception 'A registered unit cannot be moved to a different facility or identity'; end if;
    new.revision := old.revision + 1;
    new.created_at := old.created_at;
  else
    new.revision := 1;
    new.created_at := clock_timestamp();
  end if;
  if new.current_tenant_id is not null and not exists (select 1 from public.tenants where id = new.current_tenant_id and site_id = new.site_id) then raise exception 'Select a tenant from this unit’s facility'; end if;
  new.label := trim(new.label); new.unit_type := trim(new.unit_type); new.floor := trim(new.floor);
  new.updated_at := clock_timestamp();
  return new;
end $$;
drop trigger if exists property_units_guard on public.property_units;
create trigger property_units_guard before insert or update on public.property_units for each row execute function public.guard_property_unit();

create or replace function public.guard_tenancy_identity()
returns trigger language plpgsql set search_path = public, pg_temp as $$
begin
  if new.id is distinct from old.id or new.site_id is distinct from old.site_id then raise exception 'Create a separate tenancy for a different facility; the existing tenancy identity is retained for billing and history'; end if;
  return new;
end $$;
drop trigger if exists tenancy_identity_guard on public.tenants;
create trigger tenancy_identity_guard before update on public.tenants for each row execute function public.guard_tenancy_identity();

create or replace function public.record_tenancy_activity()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
declare before_payload jsonb; after_payload jsonb; actor public.profiles; subject_id uuid; facility text; related uuid[]; kind text;
begin
  if tg_table_schema <> 'public' or tg_table_name not in ('property_units', 'tenants') then raise exception 'Unsupported tenancy audit source'; end if;
  if tg_op <> 'INSERT' then before_payload := to_jsonb(old); end if;
  if tg_op <> 'DELETE' then after_payload := to_jsonb(new); end if;
  if tg_op = 'UPDATE' and (before_payload - 'updated_at') = (after_payload - 'updated_at') then return new; end if;
  kind := case when tg_table_name = 'property_units' then 'unit' else 'tenant' end;
  subject_id := coalesce(after_payload->>'id', before_payload->>'id')::uuid;
  facility := coalesce(after_payload->>'site_id', before_payload->>'site_id');
  if kind = 'unit' then
    related := array_remove(array[(before_payload->>'current_tenant_id')::uuid, (after_payload->>'current_tenant_id')::uuid], null);
    if before_payload is not null then before_payload := before_payload || jsonb_build_object('tenant_name', (select name from public.tenants where id = (before_payload->>'current_tenant_id')::uuid)); end if;
    if after_payload is not null then after_payload := after_payload || jsonb_build_object('tenant_name', (select name from public.tenants where id = (after_payload->>'current_tenant_id')::uuid)); end if;
  else related := array[subject_id];
  end if;
  select * into actor from public.profiles where auth_user_id = auth.uid() and active;
  insert into public.tenancy_activity(site_id, entity_type, entity_id, related_tenant_ids, action, actor_id, actor_name, actor_role, before_data, after_data, note)
  values (facility, kind, subject_id, related, case tg_op when 'INSERT' then 'created' when 'UPDATE' then 'updated' else 'deleted' end,
    actor.id, coalesce(actor.name, 'System'), coalesce(actor.role::text, 'system'), before_payload, after_payload,
    case when kind = 'unit' then coalesce(after_payload->>'change_note', '') else '' end);
  if tg_op = 'DELETE' then return old; end if;
  return new;
end $$;
revoke all on function public.record_tenancy_activity() from public, anon, authenticated;
drop trigger if exists property_units_audit on public.property_units;
create trigger property_units_audit after insert or update or delete on public.property_units for each row execute function public.record_tenancy_activity();
drop trigger if exists tenants_profile_audit on public.tenants;
create trigger tenants_profile_audit after insert or update or delete on public.tenants for each row execute function public.record_tenancy_activity();

create or replace function public.keep_tenancy_history()
returns trigger language plpgsql set search_path = public, pg_temp as $$
begin raise exception 'Tenancy history is append-only'; end $$;
drop trigger if exists tenancy_activity_immutable on public.tenancy_activity;
create trigger tenancy_activity_immutable before update or delete on public.tenancy_activity for each row execute function public.keep_tenancy_history();

create or replace function public.add_tenancy_note(p_entity_type text, p_entity_id uuid, p_note text, p_note_id uuid)
returns uuid language plpgsql security definer set search_path = public, pg_temp as $$
declare actor public.profiles; facility text; existing public.tenancy_activity; related uuid[];
begin
  select * into actor from public.profiles where auth_user_id = auth.uid() and active and role = 'admin';
  if not found then raise exception 'Only an active Admin can add tenancy notes'; end if;
  if p_entity_type is null or p_entity_type not in ('unit', 'tenant') or p_note_id is null or p_entity_id is null or p_note is null or length(trim(p_note)) not between 1 and 4000 then raise exception 'Select a profile and enter a note of 1–4000 characters'; end if;
  if p_entity_type = 'unit' then
    select site_id, array_remove(array[current_tenant_id], null) into facility, related from public.property_units where id = p_entity_id;
  else
    select site_id, array[id] into facility, related from public.tenants where id = p_entity_id;
  end if;
  if facility is null then raise exception 'The unit or tenancy no longer exists'; end if;
  perform pg_advisory_xact_lock(hashtextextended(p_note_id::text, 0));
  select * into existing from public.tenancy_activity where id = p_note_id;
  if found then
    if existing.action = 'note' and existing.actor_id = actor.id and existing.entity_type = p_entity_type and existing.entity_id = p_entity_id and existing.note = trim(p_note) then return existing.id; end if;
    raise exception 'This note identifier is already in use';
  end if;
  insert into public.tenancy_activity(id, site_id, entity_type, entity_id, related_tenant_ids, action, actor_id, actor_name, actor_role, note)
  values (p_note_id, facility, p_entity_type, p_entity_id, related, 'note', actor.id, actor.name, actor.role::text, trim(p_note));
  return p_note_id;
end $$;
revoke all on function public.add_tenancy_note(text, uuid, text, uuid) from public, anon;
grant execute on function public.add_tenancy_note(text, uuid, text, uuid) to authenticated;

create or replace function public.fetch_tenancy_activity(p_entity_type text, p_entity_id uuid, p_before_at timestamptz default null, p_before_id uuid default null)
returns setof public.tenancy_activity language sql stable security invoker set search_path = public, pg_temp as $$
  select a.* from public.tenancy_activity a
  where ((a.entity_type = p_entity_type and a.entity_id = p_entity_id) or (p_entity_type = 'tenant' and p_entity_id = any(a.related_tenant_ids)))
    and (p_before_at is null or (a.created_at, a.id) < (p_before_at, p_before_id))
  order by a.created_at desc, a.id desc limit 51
$$;
revoke all on function public.fetch_tenancy_activity(text, uuid, timestamptz, uuid) from public, anon;
grant execute on function public.fetch_tenancy_activity(text, uuid, timestamptz, uuid) to authenticated;
