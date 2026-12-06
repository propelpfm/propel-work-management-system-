-- Facility managers may register/edit units for their own facilities (stacking plan editing).
drop policy if exists property_units_create on public.property_units;
create policy property_units_create on public.property_units for insert to authenticated with check (
  public.current_role() = 'admin'
  or (public.current_role() = 'facility_manager' and site_id = any(public.current_site_ids()))
);
drop policy if exists property_units_update on public.property_units;
create policy property_units_update on public.property_units for update to authenticated using (
  public.current_role() = 'admin'
  or (public.current_role() = 'facility_manager' and site_id = any(public.current_site_ids()))
) with check (
  public.current_role() = 'admin'
  or (public.current_role() = 'facility_manager' and site_id = any(public.current_site_ids()))
);

-- Tenancy agreement documents per tenant (private bucket; images compressed client-side before upload).
create table if not exists public.tenant_documents (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  site_id text not null,
  name text not null check (length(trim(name)) between 1 and 255),
  storage_path text not null unique,
  mime_type text not null check (length(mime_type) <= 100),
  byte_size bigint not null default 0 check (byte_size >= 0),
  created_by uuid,
  created_at timestamptz not null default clock_timestamp()
);
create index if not exists tenant_documents_tenant_idx on public.tenant_documents(tenant_id);
alter table public.tenant_documents enable row level security;
revoke all on public.tenant_documents from anon, authenticated;
grant select, insert, delete on public.tenant_documents to authenticated;
drop policy if exists tenant_documents_read on public.tenant_documents;
create policy tenant_documents_read on public.tenant_documents for select to authenticated using (
  public.current_role() in ('admin', 'supervisor', 'finance') or site_id = any(public.current_site_ids())
);
drop policy if exists tenant_documents_write on public.tenant_documents;
create policy tenant_documents_write on public.tenant_documents for insert to authenticated with check (public.current_role() = 'admin');
drop policy if exists tenant_documents_delete on public.tenant_documents;
create policy tenant_documents_delete on public.tenant_documents for delete to authenticated using (public.current_role() = 'admin');

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('tenant-documents', 'tenant-documents', false, 5242880, array['application/pdf', 'image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do nothing;
drop policy if exists tenant_documents_storage_read on storage.objects;
create policy tenant_documents_storage_read on storage.objects for select to authenticated using (bucket_id = 'tenant-documents');
drop policy if exists tenant_documents_storage_insert on storage.objects;
create policy tenant_documents_storage_insert on storage.objects for insert to authenticated with check (bucket_id = 'tenant-documents' and public.current_role() = 'admin');
drop policy if exists tenant_documents_storage_delete on storage.objects;
create policy tenant_documents_storage_delete on storage.objects for delete to authenticated using (bucket_id = 'tenant-documents' and public.current_role() = 'admin');
