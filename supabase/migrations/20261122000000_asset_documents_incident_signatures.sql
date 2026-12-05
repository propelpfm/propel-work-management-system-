create table if not exists public.asset_documents (
  id uuid primary key default gen_random_uuid(),
  asset_id text not null references public.assets(id) on delete restrict,
  name text not null check (length(name) between 1 and 255),
  storage_path text not null unique,
  mime_type text not null,
  byte_size bigint not null check (byte_size between 1 and 10485760),
  created_by text not null references public.profiles(id) on delete restrict,
  created_at timestamptz not null default now()
);
create index if not exists asset_documents_asset_created_idx on public.asset_documents(asset_id, created_at desc);
alter table public.asset_documents enable row level security;
revoke all on public.asset_documents from anon, authenticated;
grant select on public.asset_documents to authenticated;
drop policy if exists asset_documents_read on public.asset_documents;
create policy asset_documents_read on public.asset_documents for select to authenticated
  using (exists (select 1 from public.assets a where a.id = asset_id));

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('asset-documents', 'asset-documents', false, 10485760, array['application/pdf', 'image/png', 'image/jpeg', 'image/webp', 'text/csv', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'])
on conflict (id) do nothing;
do $$ begin
  if exists (select 1 from storage.buckets where id = 'asset-documents' and public) then raise exception 'The asset-documents bucket must be private before this migration can proceed'; end if;
end $$;

drop policy if exists asset_documents_upload on storage.objects;
create policy asset_documents_upload on storage.objects for insert to authenticated with check (
  bucket_id = 'asset-documents'
  and (storage.foldername(storage.objects.name))[2] = public.current_profile_id()
  and exists (select 1 from public.assets a where a.id = (storage.foldername(storage.objects.name))[1]
    and (public.current_role() = 'admin' or (public.current_role() in ('facility_manager', 'technician') and a.site_id = any(public.current_site_ids()))))
);
drop policy if exists asset_documents_download on storage.objects;
create policy asset_documents_download on storage.objects for select to authenticated using (
  bucket_id = 'asset-documents' and exists (select 1 from public.asset_documents d where d.storage_path = storage.objects.name)
);

create or replace function public.register_asset_document(p_asset_id text, p_path text, p_name text)
returns public.asset_documents language plpgsql security definer set search_path = public, pg_temp as $$
declare a public.assets; o storage.objects; d public.asset_documents; actor text; bytes bigint; mime text;
begin
  actor := public.current_profile_id();
  if actor is null or not exists (select 1 from public.profiles where id = actor and active) then raise exception 'Sign in with an active account'; end if;
  select * into a from public.assets where id = p_asset_id;
  if not found or not (public.current_role() = 'admin' or (public.current_role() in ('facility_manager', 'technician') and a.site_id = any(public.current_site_ids()))) then raise exception 'Not authorised to attach documents to this asset'; end if;
  if (storage.foldername(p_path))[1] is distinct from a.id or (storage.foldername(p_path))[2] is distinct from actor then raise exception 'Document path does not match this asset and uploader'; end if;
  if length(trim(p_name)) not between 1 and 255 or lower(p_name) !~ '\.(pdf|png|jpe?g|webp|csv|docx|xlsx)$' then raise exception 'Unsupported document name or type'; end if;
  select * into d from public.asset_documents where storage_path = p_path;
  if found then
    if d.asset_id <> a.id or d.created_by <> actor or d.name <> trim(p_name) then raise exception 'Document has already been registered'; end if;
    return d;
  end if;
  select * into o from storage.objects where bucket_id = 'asset-documents' and name = p_path;
  if not found then raise exception 'Upload the document before registering it'; end if;
  bytes := (o.metadata->>'size')::bigint; mime := o.metadata->>'mimetype';
  if bytes is null or bytes not between 1 and 10485760 or mime is null or mime not in ('application/pdf', 'image/png', 'image/jpeg', 'image/webp', 'text/csv', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet') then raise exception 'Unsupported document content type or size'; end if;
  insert into public.asset_documents(asset_id, name, storage_path, mime_type, byte_size, created_by)
  values (a.id, trim(p_name), p_path, mime, bytes, actor) returning * into d;
  return d;
end $$;
revoke all on function public.register_asset_document(text, text, text) from public, anon;
grant execute on function public.register_asset_document(text, text, text) to authenticated;

create table if not exists public.incident_report_versions (
  id uuid primary key default gen_random_uuid(),
  incident_id uuid not null references public.incidents(id) on delete restrict,
  version integer not null check (version > 0),
  payload jsonb not null,
  created_by text not null references public.profiles(id) on delete restrict,
  created_at timestamptz not null default now(),
  unique (incident_id, version)
);
create table if not exists public.incident_report_signatures (
  id uuid primary key default gen_random_uuid(),
  version_id uuid not null references public.incident_report_versions(id) on delete restrict,
  slot text not null check (slot in ('reporter', 'supervisor')),
  signer_id text not null references public.profiles(id) on delete restrict,
  signer_name text not null,
  signer_role text not null,
  method text not null check (method in ('drawn', 'uploaded')),
  image_data text not null check (length(image_data) between 64 and 262144 and image_data ~ '^data:image/png;base64,iVBORw0KGgo[A-Za-z0-9+/]*={0,2}$'),
  signed_at timestamptz not null default now(),
  unique (version_id, slot)
);
alter table public.incident_report_versions enable row level security;
alter table public.incident_report_signatures enable row level security;
revoke all on public.incident_report_versions, public.incident_report_signatures from anon, authenticated;
grant select on public.incident_report_versions, public.incident_report_signatures to authenticated;
drop policy if exists incident_report_versions_read on public.incident_report_versions;
create policy incident_report_versions_read on public.incident_report_versions for select to authenticated
  using (exists (select 1 from public.incidents i where i.id = incident_id));
drop policy if exists incident_report_signatures_read on public.incident_report_signatures;
create policy incident_report_signatures_read on public.incident_report_signatures for select to authenticated
  using (exists (select 1 from public.incident_report_versions v where v.id = version_id));

create or replace function public.prevent_signed_report_changes()
returns trigger language plpgsql set search_path = public, pg_temp as $$
begin raise exception 'Signed report history is immutable'; end $$;
drop trigger if exists incident_versions_immutable on public.incident_report_versions;
create trigger incident_versions_immutable before update or delete on public.incident_report_versions for each row execute function public.prevent_signed_report_changes();
drop trigger if exists incident_signatures_immutable on public.incident_report_signatures;
create trigger incident_signatures_immutable before update or delete on public.incident_report_signatures for each row execute function public.prevent_signed_report_changes();

create or replace function public.guard_incident_report_identity()
returns trigger language plpgsql set search_path = public, pg_temp as $$
begin
  if exists (select 1 from public.incident_report_versions where incident_id = old.id) then
    if tg_op = 'DELETE' then raise exception 'Incidents with signed report history cannot be deleted'; end if;
    if new.id is distinct from old.id or new.site_id is distinct from old.site_id or new.reported_by is distinct from old.reported_by then raise exception 'Signed incident identity and facility cannot be replaced'; end if;
  end if;
  if tg_op = 'DELETE' then return old; end if;
  return new;
end $$;
drop trigger if exists incident_signed_identity on public.incidents;
create trigger incident_signed_identity before update or delete on public.incidents for each row execute function public.guard_incident_report_identity();

create or replace function public.sign_incident_report(p_incident_id uuid, p_slot text, p_method text, p_image_data text, p_expected_updated_at timestamptz, p_expected_version_id uuid default null)
returns uuid language plpgsql security definer set search_path = public, pg_temp as $$
declare i public.incidents; actor public.profiles; v public.incident_report_versions; s public.incident_report_signatures; snap jsonb;
begin
  select * into actor from public.profiles where auth_user_id = auth.uid() and active;
  if not found then raise exception 'Sign in with an active account'; end if;
  if p_slot not in ('reporter', 'supervisor') or p_method not in ('drawn', 'uploaded') or p_image_data is null or length(p_image_data) not between 64 and 262144 or p_image_data !~ '^data:image/png;base64,iVBORw0KGgo[A-Za-z0-9+/]*={0,2}$' then raise exception 'A valid drawn or uploaded PNG signature is required'; end if;
  select * into i from public.incidents where id = p_incident_id for update;
  if not found then raise exception 'Incident not found'; end if;
  if p_slot = 'reporter' then
    if not (actor.role = 'admin' or (actor.role in ('facility_manager', 'technician') and i.site_id = any(public.current_site_ids()))) then raise exception 'Not authorised to sign this incident report'; end if;
  else
    if actor.role <> 'supervisor' or (cardinality(public.current_site_ids()) > 0 and not (i.site_id = any(public.current_site_ids()))) then raise exception 'Only an authorised Supervisor can co-sign this report'; end if;
  end if;
  if i.updated_at is distinct from p_expected_updated_at then raise exception 'The incident changed. Refresh and review the latest report before signing'; end if;
  select * into v from public.incident_report_versions where incident_id = i.id and payload->'incident' = to_jsonb(i) order by version desc limit 1;
  if p_slot = 'supervisor' and (v.id is null or p_expected_version_id is distinct from v.id or not exists (select 1 from public.incident_report_signatures where version_id = v.id and slot = 'reporter')) then raise exception 'The current report must be signed by its preparer before Supervisor review'; end if;
  if v.id is null then
    select jsonb_build_object('incident', to_jsonb(i), 'site_name', st.name, 'site_address', st.address, 'reporter_name', pr.name) into snap
    from public.sites st left join public.profiles pr on pr.id = i.reported_by where st.id = i.site_id;
    insert into public.incident_report_versions(incident_id, version, payload, created_by)
    values (i.id, coalesce((select max(version) from public.incident_report_versions where incident_id = i.id), 0) + 1, snap, actor.id) returning * into v;
  end if;
  select * into s from public.incident_report_signatures where version_id = v.id and slot = p_slot;
  if found then
    if s.signer_id = actor.id and s.method = p_method and s.image_data = p_image_data then return v.id; end if;
    raise exception 'This report version has already been signed; signatures cannot be replaced';
  end if;
  insert into public.incident_report_signatures(version_id, slot, signer_id, signer_name, signer_role, method, image_data)
  values (v.id, p_slot, actor.id, actor.name, actor.role::text, p_method, p_image_data);
  return v.id;
end $$;
revoke all on function public.sign_incident_report(uuid, text, text, text, timestamptz, uuid) from public, anon;
grant execute on function public.sign_incident_report(uuid, text, text, text, timestamptz, uuid) to authenticated;
