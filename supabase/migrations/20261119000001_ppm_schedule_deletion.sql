begin;

alter table public.ppm_schedules add column if not exists deleted_at timestamptz;
alter table public.ppm_schedules add column if not exists deleted_by text;

create or replace function public.guard_ppm_schedule_deletion()
returns trigger language plpgsql security definer set search_path = '' as $$
declare actor public.profiles%rowtype;
begin
  if tg_op = 'DELETE' then
    raise exception 'Remove PPM schedules through the Delete schedule action so maintenance history is retained';
  end if;
  if tg_op = 'INSERT' then
    if new.deleted_at is not null or new.deleted_by is not null then raise exception 'New PPM schedules must be active'; end if;
    return new;
  end if;
  if old.deleted_at is not null then
    raise exception 'This PPM schedule was deleted and cannot be edited';
  end if;
  if new.deleted_at is distinct from old.deleted_at or new.deleted_by is distinct from old.deleted_by then
    if new.deleted_at is null then raise exception 'Invalid PPM deletion metadata'; end if;
    select * into actor from public.profiles where auth_user_id = auth.uid() and active;
    if not found or not (actor.role::text in ('admin', 'supervisor') or
      (actor.role::text = 'facility_manager' and old.site_id = any(coalesce(public.current_site_ids(), '{}'::text[])))) then
      raise exception 'You do not have permission to delete this facility''s PPM schedule';
    end if;
    if (to_jsonb(new) - 'deleted_at' - 'deleted_by' - 'updated_at') is distinct from
      (to_jsonb(old) - 'deleted_at' - 'deleted_by' - 'updated_at') then
      raise exception 'Save schedule changes separately before deleting';
    end if;
    new.deleted_at := clock_timestamp();
    new.deleted_by := actor.id;
    insert into public.audit_logs(actor_profile_id, action, entity_type, entity_id, metadata)
    values(actor.id, 'PPM_SCHEDULE_DELETED', 'ppm_schedule', old.id::text,
      jsonb_build_object('siteId', old.site_id, 'title', old.title, 'actorName', actor.name, 'actorRole', actor.role, 'historyPreserved', true));
  end if;
  return new;
end;
$$;
revoke all on function public.guard_ppm_schedule_deletion() from public, anon, authenticated;
drop trigger if exists ppm_archive_guard on public.ppm_schedules;
create trigger ppm_archive_guard before insert or update or delete on public.ppm_schedules
for each row execute function public.guard_ppm_schedule_deletion();

create or replace function public.delete_ppm_schedule(p_schedule_id text)
returns void language plpgsql security definer set search_path = '' as $$
declare actor public.profiles%rowtype; schedule public.ppm_schedules%rowtype;
begin
  select * into actor from public.profiles where auth_user_id = auth.uid() and active;
  if not found then raise exception 'An active staff account is required'; end if;
  select * into schedule from public.ppm_schedules where id::text = p_schedule_id for update;
  if not found then raise exception 'PPM schedule not found'; end if;
  if not (actor.role::text in ('admin', 'supervisor') or
    (actor.role::text = 'facility_manager' and schedule.site_id = any(coalesce(public.current_site_ids(), '{}'::text[])))) then
    raise exception 'You do not have permission to delete this facility''s PPM schedule';
  end if;
  if schedule.deleted_at is not null then return; end if;
  update public.ppm_schedules set deleted_at = clock_timestamp(), deleted_by = actor.id where id = schedule.id;
end;
$$;
revoke all on function public.delete_ppm_schedule(text) from public, anon;
grant execute on function public.delete_ppm_schedule(text) to authenticated;

commit;
