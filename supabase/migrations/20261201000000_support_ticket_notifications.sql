-- Support ticket notifications: alert ICT/admins on new tickets and keep the
-- raiser informed as their ticket moves through the queue.
create or replace function public.notify_support_ticket_event()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    -- Help desk gets the queue alert (ICT + admin manage tickets).
    insert into public.notifications (profile_id, title, body, link)
    select recipient.id, 'New support ticket',
      coalesce(new.subject, 'Support request') || ' — ' || coalesce(new.priority, 'medium') || ' priority',
      '/support'
    from public.profiles recipient
    where recipient.active = true
      and recipient.role in ('ict_admin', 'admin')
      and recipient.id <> new.raised_by
    on conflict do nothing;

    -- Confirm receipt to the person who raised it.
    insert into public.notifications (profile_id, title, body, link)
    values (new.raised_by, 'Ticket received',
      '"' || coalesce(new.subject, 'Your support request') || '" was logged — the ICT team will pick it up.',
      '/support')
    on conflict do nothing;
  elsif new.status is distinct from old.status then
    -- Raiser hears about progress and resolution.
    insert into public.notifications (profile_id, title, body, link)
    values (new.raised_by, 'Support ticket ' || replace(new.status, '_', ' '),
      '"' || coalesce(new.subject, 'Your support request') || '" is now ' || replace(new.status, '_', ' ') || '.',
      '/support')
    on conflict do nothing;
  else
    return new;
  end if;

  return new;
end;
$$;

drop trigger if exists support_tickets_notify_after_write on public.support_tickets;
create trigger support_tickets_notify_after_write
after insert or update of status on public.support_tickets
for each row execute function public.notify_support_ticket_event();
