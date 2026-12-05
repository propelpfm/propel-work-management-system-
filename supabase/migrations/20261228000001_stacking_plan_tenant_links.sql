-- Create tenant records for the occupants named on the Adunola/Justitia stacking plans
-- and link each unit's current_tenant_id. Idempotent: skips existing tenants and linked units.
insert into public.tenants (site_id, name, unit)
select v.site_id, v.name, v.unit
from (values
  ('SITE-ADU','Airtel Nigeria','Wing A GF–1st · Wing B 1st–9th'),
  ('SITE-ADU','Olaniwun Ajayi Legal Practitioners','Wing A 2nd, 6th–9th'),
  ('SITE-ADU','Sankore Securities Limited','Wing A 3rd'),
  ('SITE-ADU','Eastcastle Infrastructure Ltd.','Wing A 4th'),
  ('SITE-ADU','Commerzbank/OALP','Wing A 5th'),
  ('SITE-ADU','Innovation Lab / Evercare Hospital','Wing B GF'),
  ('SITE-JUS','Sunking','1st, 2nd, 4th floors'),
  ('SITE-JUS','Symrise','3rd floor')
) as v(site_id, name, unit)
where not exists (select 1 from public.tenants t where t.site_id = v.site_id and lower(trim(t.name)) = lower(trim(v.name)));

update public.property_units u
set current_tenant_id = t.id
from public.tenants t
where t.site_id = u.site_id
  and u.current_tenant_id is null
  and (
    (t.name = 'Airtel Nigeria' and lower(u.occupant_label) like 'airtel%')
    or (t.name = 'Olaniwun Ajayi Legal Practitioners' and lower(u.occupant_label) like 'olaniwun%')
    or (t.name = 'Sankore Securities Limited' and lower(u.occupant_label) like 'sankore%')
    or (t.name = 'Eastcastle Infrastructure Ltd.' and lower(u.occupant_label) like 'eastcastle%')
    or (t.name = 'Commerzbank/OALP' and lower(u.occupant_label) like 'commerzbank%')
    or (t.name = 'Innovation Lab / Evercare Hospital' and lower(u.occupant_label) like 'innovation lab%')
    or (t.name = 'Sunking' and lower(u.occupant_label) like 'sunking%')
    or (t.name = 'Symrise' and lower(u.occupant_label) like 'symrise%')
  );
