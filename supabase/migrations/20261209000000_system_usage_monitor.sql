-- ICT storage monitor: database size and file storage usage against the
-- Supabase plan limits. Read-only measurement; ICT/Admin only.

create table if not exists public.system_usage_plan (
  id int primary key default 1 check (id = 1),
  plan text not null default 'free' check (plan in ('free', 'pro')),
  updated_at timestamptz not null default now(),
  updated_by text
);
insert into public.system_usage_plan(id) values (1) on conflict (id) do nothing;
alter table public.system_usage_plan enable row level security;
revoke all on public.system_usage_plan from anon, authenticated;

create or replace function public.get_system_usage()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_plan text;
begin
  if coalesce(public.current_role()::text, '') not in ('ict_admin', 'admin') then
    raise exception 'ICT or Admin access required';
  end if;
  select plan into v_plan from public.system_usage_plan where id = 1;
  v_plan := coalesce(v_plan, 'free');
  return jsonb_build_object(
    'plan', v_plan,
    -- Supabase plan quotas (MB): Free 500 MB database / 1 GB files; Pro 8 GB / 100 GB included.
    'db_limit_bytes', case when v_plan = 'pro' then 8::bigint * 1024 * 1024 * 1024 else 500::bigint * 1024 * 1024 end,
    'file_limit_bytes', case when v_plan = 'pro' then 100::bigint * 1024 * 1024 * 1024 else 1::bigint * 1024 * 1024 * 1024 end,
    'db_bytes', pg_database_size(current_database()),
    'file_bytes', (select coalesce(sum((metadata->>'size')::bigint), 0) from storage.objects),
    'file_count', (select count(*) from storage.objects),
    'buckets', (select coalesce(jsonb_agg(b order by b->>'bytes' desc), '[]'::jsonb) from (
      select jsonb_build_object('bucket', bucket_id, 'files', count(*), 'bytes', coalesce(sum((metadata->>'size')::bigint), 0)) b
      from storage.objects group by bucket_id) x),
    'tables', (select coalesce(jsonb_agg(t), '[]'::jsonb) from (
      select jsonb_build_object('table', relname, 'rows', n_live_tup, 'bytes', pg_total_relation_size(relid)) t
      from pg_stat_user_tables where schemaname = 'public'
      order by pg_total_relation_size(relid) desc limit 8) y),
    'measured_at', now()
  );
end $$;

create or replace function public.set_system_usage_plan(p_plan text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if coalesce(public.current_role()::text, '') not in ('ict_admin', 'admin') then
    raise exception 'ICT or Admin access required';
  end if;
  if p_plan not in ('free', 'pro') then raise exception 'Plan must be free or pro'; end if;
  update public.system_usage_plan set plan = p_plan, updated_at = now(), updated_by = public.current_profile_id() where id = 1;
end $$;

revoke all on function public.get_system_usage() from public, anon;
revoke all on function public.set_system_usage_plan(text) from public, anon;
grant execute on function public.get_system_usage() to authenticated;
grant execute on function public.set_system_usage_plan(text) to authenticated;
