-- Full data export support: table enumerator for the full-data-export edge function.
-- Callable only by the service role; the edge function performs its own caller role check.

create or replace function public.export_table_names()
returns setof text
language sql
stable
security definer
set search_path = public
as $$
  select table_name::text
  from information_schema.tables
  where table_schema = 'public'
    and table_type = 'BASE TABLE'
  order by table_name;
$$;

revoke all on function public.export_table_names() from public;
revoke execute on function public.export_table_names() from anon, authenticated;
grant execute on function public.export_table_names() to service_role;
