begin;

create or replace function public.protect_request_references()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  old_number text;
  new_number text := nullif(btrim(new.purchase_order ->> 'poNumber'), '');
begin
  if tg_op = 'UPDATE' then
    if new.request_number is distinct from old.request_number then
      raise exception 'The original FM request reference cannot be changed';
    end if;
    old_number := nullif(btrim(old.purchase_order ->> 'poNumber'), '');
    if old_number is not null then
      if new.purchase_order ->> 'poNumber' is distinct from old.purchase_order ->> 'poNumber'
        or new.purchase_order ->> 'id' is distinct from old.purchase_order ->> 'id'
        or new.purchase_order ->> 'requestId' is distinct from old.purchase_order ->> 'requestId'
        or new.purchase_order ->> 'generatedAt' is distinct from old.purchase_order ->> 'generatedAt'
        or new.purchase_order ->> 'generatedBy' is distinct from old.purchase_order ->> 'generatedBy' then
        raise exception 'An issued PO reference cannot be removed or replaced. Amend its details under the existing number';
      end if;
      return new;
    end if;
  end if;
  if new_number is not null then
    perform pg_advisory_xact_lock(2026111901);
    if new.purchase_order ->> 'requestId' is distinct from new.id then
      raise exception 'The PO must reference its original request';
    end if;
    if exists (select 1 from public.requests r where r.id <> new.id and lower(btrim(r.purchase_order ->> 'poNumber')) = lower(new_number)) then
      raise exception 'This PO number is already assigned to another request';
    end if;
  end if;
  return new;
end;
$$;
revoke all on function public.protect_request_references() from public, anon, authenticated;
drop trigger if exists protect_request_references on public.requests;
create trigger protect_request_references before insert or update of request_number, purchase_order on public.requests
for each row execute function public.protect_request_references();

create or replace function public.ensure_request_po(p_request_id text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  actor public.profiles%rowtype;
  req public.requests%rowtype;
  po jsonb;
  po_number text;
  action text;
  at_time timestamptz := now();
begin
  select * into actor from public.profiles where auth_user_id = auth.uid() and active;
  if not found or not (actor.role::text in ('procurement', 'admin') or
    (actor.role::text = 'supervisor' and not exists (select 1 from public.profiles where active and role::text = 'procurement'))) then
    raise exception 'Only authorised purchasing staff can issue or resubmit a PO';
  end if;
  select * into req from public.requests where id = p_request_id for update;
  if not found then raise exception 'Request not found'; end if;
  po_number := nullif(btrim(req.purchase_order ->> 'poNumber'), '');
  if po_number is not null and req.status::text <> 'PROCUREMENT_REVIEW' then
    return to_jsonb(req);
  end if;
  if req.status::text <> 'PROCUREMENT_REVIEW' then
    raise exception 'Accept the request into Procurement review before issuing its PO';
  end if;
  if po_number is null then
    perform pg_advisory_xact_lock(2026111901);
    po_number := public.generate_po_number(req.site_id, at_time);
    po := jsonb_build_object('id', gen_random_uuid()::text, 'poNumber', po_number, 'requestId', req.id,
      'vendorId', coalesce(req.vendor_id, ''), 'description', req.description, 'amount', coalesce(req.invoice_amount, 0),
      'generatedBy', actor.name, 'generatedAt', at_time);
    action := 'Purchase Order ' || po_number || ' generated. Request reference: ' || req.request_number;
  else
    po := req.purchase_order;
    if coalesce((po ->> 'amount')::numeric, 0) <> coalesce(req.invoice_amount, 0)
      or coalesce(po ->> 'vendorId', '') <> coalesce(req.vendor_id, '')
      or coalesce(po ->> 'description', '') <> req.description then
      raise exception 'Review and amend the existing PO details to match this request before resubmitting. Keep its original number';
    end if;
    action := 'Existing purchase order ' || po_number || ' resubmitted for approval. Request reference: ' || req.request_number;
  end if;
  update public.requests set
    purchase_order = po, status = 'PO_GENERATED', procurement_handled_at = at_time,
    supervisor_received_at = at_time, updated_at = at_time,
    audit_trail = coalesce(audit_trail, '[]'::jsonb) || jsonb_build_array(jsonb_build_object(
      'id', gen_random_uuid()::text, 'requestId', req.id, 'userId', actor.id, 'userName', actor.name,
      'userRole', actor.role, 'department', actor.department, 'action', action,
      'timestamp', at_time, 'tatHours', greatest(0, round(extract(epoch from (at_time - req.updated_at)) / 3600))))
  where id = req.id returning * into req;
  return to_jsonb(req);
end;
$$;
revoke all on function public.ensure_request_po(text) from public, anon;
grant execute on function public.ensure_request_po(text) to authenticated;

commit;
