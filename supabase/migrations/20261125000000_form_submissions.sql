-- Digitised company forms: facility-scoped submissions for the Forms & templates library.
create table if not exists public.form_submissions (
  id uuid primary key default gen_random_uuid(),
  template_key text not null,
  site_id text not null references public.sites(id) on delete restrict,
  submitted_by uuid references auth.users(id) on delete set null,
  submitted_by_name text not null default '',
  payload jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists form_submissions_site_date_idx on public.form_submissions(site_id, created_at desc);
create index if not exists form_submissions_template_idx on public.form_submissions(template_key, created_at desc);

alter table public.form_submissions enable row level security;

-- Read: facility members read their facility's submissions; supervisor/admin/finance have oversight.
drop policy if exists form_submissions_read on public.form_submissions;
create policy form_submissions_read on public.form_submissions for select to authenticated using (
  public.current_role() in ('admin', 'supervisor', 'finance') or site_id = any(public.current_site_ids())
);

-- Write: facility staff submit for their own facilities; supervisor/admin may submit for any.
drop policy if exists form_submissions_create on public.form_submissions;
create policy form_submissions_create on public.form_submissions for insert to authenticated with check (
  public.current_role() in ('admin', 'supervisor', 'facility_manager', 'technician')
  and (public.current_role() in ('admin', 'supervisor') or site_id = any(public.current_site_ids()))
);

-- Submissions are retained for audit; no update/delete policies.

drop function if exists public.submit_form(text, text, jsonb);
create or replace function public.submit_form(p_template_key text, p_site_id text, p_payload jsonb)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  actor record;
  new_id uuid;
begin
  select * into actor from public.profiles where auth_user_id = auth.uid() and active;
  if actor.id is null then raise exception 'Not authenticated'; end if;
  if actor.role not in ('admin', 'supervisor', 'facility_manager', 'technician') then
    raise exception 'Your role cannot submit facility forms';
  end if;
  if actor.role not in ('admin', 'supervisor') and not (p_site_id = any(public.current_site_ids())) then
    raise exception 'Forms can only be submitted for your own facility';
  end if;
  insert into public.form_submissions(template_key, site_id, submitted_by, submitted_by_name, payload)
  values (p_template_key, p_site_id, actor.auth_user_id, coalesce(actor.name, ''), coalesce(p_payload, '{}'::jsonb))
  returning id into new_id;
  return new_id;
end;
$$;

revoke all on function public.submit_form(text, text, jsonb) from public, anon;
grant execute on function public.submit_form(text, text, jsonb) to authenticated;
