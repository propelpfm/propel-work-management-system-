-- Stacking plan support: wing, lettable area and a free-text occupant fallback on property_units.
alter table public.property_units add column if not exists wing text not null default '' check (length(wing) <= 100);
alter table public.property_units add column if not exists area_sqm numeric not null default 0 check (area_sqm >= 0);
alter table public.property_units add column if not exists occupant_label text not null default '' check (length(occupant_label) <= 200);

create or replace function public.guard_property_unit()
returns trigger language plpgsql set search_path = public, pg_temp as $$
begin
  if tg_op = 'UPDATE' then
    if new.id is distinct from old.id or new.site_id is distinct from old.site_id then raise exception 'A registered unit cannot be moved to a different facility or identity'; end if;
    new.revision := old.revision + 1;
    new.created_at := old.created_at;
  else
    new.revision := 1;
    new.created_at := clock_timestamp();
  end if;
  if new.current_tenant_id is not null and not exists (select 1 from public.tenants where id = new.current_tenant_id and site_id = new.site_id) then raise exception 'Select a tenant from this unit’s facility'; end if;
  new.label := trim(new.label); new.unit_type := trim(new.unit_type); new.floor := trim(new.floor);
  new.wing := trim(new.wing); new.occupant_label := trim(new.occupant_label);
  new.updated_at := clock_timestamp();
  return new;
end $$;
drop trigger if exists property_units_guard on public.property_units;
create trigger property_units_guard before insert or update on public.property_units for each row execute function public.guard_property_unit();

-- Seed Adunola House and Justitia Building stacking plans from the client workbook (idempotent).
insert into public.property_units (id, site_id, label, unit_type, floor, wing, area_sqm, occupant_label, market_rent)
select gen_random_uuid(), v.site_id, v.label, v.unit_type, v.floor, v.wing, v.area_sqm, v.occupant_label, 0
from (values
  ('SITE-ADU','GF Wing A','Office','GF','A',328,'Airtel Nig'),
  ('SITE-ADU','1st Floor Wing A','Office','1st','A',328,'Airtel Nig.'),
  ('SITE-ADU','2nd Floor Wing A','Office','2nd','A',328,'Olaniwun Ajayi Legal Practitioners'),
  ('SITE-ADU','3rd Floor Wing A','Office','3rd','A',328,'Sankore Securities Limited'),
  ('SITE-ADU','4th Floor Wing A','Office','4th','A',328,'Eastcastle Infrastructure Ltd.'),
  ('SITE-ADU','5th Floor Wing A','Office','5th','A',328,'Commerzbank/OALP'),
  ('SITE-ADU','6th Floor Wing A','Office','6th','A',328,'Olaniwun Ajayi Legal Practitioners'),
  ('SITE-ADU','7th Floor Wing A','Office','7th','A',328,'Olaniwun Ajayi Legal Practitioners'),
  ('SITE-ADU','8th Floor Wing A','Office','8th','A',328,'Olaniwun Ajayi Legal Practitioners'),
  ('SITE-ADU','9th Floor Wing A','Office','9th','A',328,'Olaniwun Ajayi Legal Practitioners'),
  ('SITE-ADU','GF Wing B','Office','GF','B',328,'Innovation Lab / Evercare Hospital'),
  ('SITE-ADU','1st Floor Wing B','Office','1st','B',328,'Airtel Nig.'),
  ('SITE-ADU','2nd Floor Wing B','Office','2nd','B',328,'Airtel Nig.'),
  ('SITE-ADU','3rd Floor Wing B','Office','3rd','B',328,'Airtel Nig.'),
  ('SITE-ADU','4th Floor Wing B','Office','4th','B',328,'Airtel Nig.'),
  ('SITE-ADU','5th Floor Wing B','Office','5th','B',328,'Airtel Nig.'),
  ('SITE-ADU','6th Floor Wing B','Office','6th','B',328,'Airtel Nig.'),
  ('SITE-ADU','7th Floor Wing B','Office','7th','B',328,'Airtel Nig.'),
  ('SITE-ADU','8th Floor Wing B','Office','8th','B',328,'Airtel Nig.'),
  ('SITE-ADU','9th Floor Wing B','Office','9th','B',328,'Airtel Nig.'),
  ('SITE-ADU','GF Rotunda','Common area','GF','Rotunda',80,''),
  ('SITE-ADU','2nd Floor Rotunda','Common area','2nd','Rotunda',80,''),
  ('SITE-ADU','3rd Floor Rotunda','Common area','3rd','Rotunda',80,''),
  ('SITE-ADU','4th Floor Rotunda','Common area','4th','Rotunda',80,''),
  ('SITE-ADU','5th Floor Rotunda','Common area','5th','Rotunda',80,''),
  ('SITE-ADU','6th Floor Rotunda','Common area','6th','Rotunda',80,''),
  ('SITE-ADU','7th Floor Rotunda','Common area','7th','Rotunda',80,''),
  ('SITE-ADU','8th Floor Rotunda','Common area','8th','Rotunda',80,''),
  ('SITE-ADU','9th Floor Rotunda','Common area','9th','Rotunda',80,''),
  ('SITE-ADU','Common Area','Common area','','',2395,''),
  ('SITE-ADU','Bristol Hall','Event space','','Annexe',165,''),
  ('SITE-JUS','GF','Office','GF','A',0,'Facility office / Drivers lounge'),
  ('SITE-JUS','1st Floor','Office','1st','A',406,'Sunking'),
  ('SITE-JUS','2nd Floor','Office','2nd','A',406,'Sunking'),
  ('SITE-JUS','3rd Floor','Office','3rd','A',406,'Symrise'),
  ('SITE-JUS','4th Floor','Office','4th','A',406,'Sunking'),
  ('SITE-JUS','5th Floor','Office','5th','A',196,'')
) as v(site_id,label,unit_type,floor,wing,area_sqm,occupant_label)
where exists (select 1 from public.sites where id = v.site_id)
  and not exists (select 1 from public.property_units u where u.site_id = v.site_id and lower(trim(u.label)) = lower(trim(v.label)));
