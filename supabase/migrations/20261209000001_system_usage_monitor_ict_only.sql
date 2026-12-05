-- Storage monitor is ICT-only: remove Admin access granted in 20261209000000.

create or replace function public.get_system_usage()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_plan text;
begin
  if coalesce(public.current_role()::text, '') <> 'ict_admin' then
    raise exception 'ICT access required';
  end if;
  select plan into v_plan from public.system_usage_plan where id = 1;
  v_plan := coalesce(v_plan, 'free');
  return jsonb_build_object(
    'plan', v_plan,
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
  if coalesce(public.current_role()::text, '') <> 'ict_admin' then
    raise exception 'ICT access required';
  end if;
  if p_plan not in ('free', 'pro') then raise exception 'Plan must be free or pro'; end if;
  update public.system_usage_plan set plan = p_plan, updated_at = now(), updated_by = public.current_profile_id() where id = 1;
end $$;
