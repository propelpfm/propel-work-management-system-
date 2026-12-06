-- CFO-controlled module access: the CFO decides which finance-portal sections
-- each accountant sees. profiles.finance_modules holds the allowed top-level nav
-- paths; NULL means full access (existing accounts keep seeing everything).

alter table public.profiles add column if not exists finance_modules text[];

create or replace function public.set_finance_modules(p_profile_id text, p_modules text[])
returns void language plpgsql security definer set search_path = '' as $$
declare actor text; target public.profiles%rowtype;
begin
  perform public.fin_require_role();
  if not public.fin_can_approve() then raise exception 'CFO approval level required'; end if;
  select * into target from public.profiles where id = p_profile_id for update;
  if not found then raise exception 'Profile not found'; end if;
  if target.role::text <> 'finance' then raise exception 'Module access applies to finance accounts only'; end if;
  update public.profiles set finance_modules = case when p_modules is null then null else coalesce(p_modules, '{}') end where id = target.id;
  select name into actor from public.profiles where id = public.current_profile_id();
  insert into public.fin_activity(actor, action, ref)
  values(coalesce(actor, 'Finance'), 'Set ' || target.name || ' module access (' || coalesce(array_length(p_modules, 1), 0) || ' modules)', target.id);
end $$;
revoke all on function public.set_finance_modules(text, text[]) from public, anon;
grant execute on function public.set_finance_modules(text, text[]) to authenticated;
