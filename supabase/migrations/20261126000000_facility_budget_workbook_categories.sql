alter table public.facility_budget_categories
  add column if not exists code text,
  add column if not exists category_group text,
  add column if not exists description text,
  add column if not exists budget_type text,
  add column if not exists sort_order integer;
create unique index if not exists facility_category_code_idx on public.facility_budget_categories(site_id, code) where code is not null;

create table if not exists public.facility_budget_line_items (
  id uuid primary key default gen_random_uuid(),
  category_id uuid not null,
  site_id text not null,
  code text not null check (length(trim(code)) between 1 and 20),
  name text not null check (length(trim(name)) between 1 and 150),
  item_type text not null check (length(trim(item_type)) between 1 and 60),
  source_budget_line text,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  foreign key (category_id, site_id) references public.facility_budget_categories(id, site_id) on delete restrict
);
create unique index if not exists facility_budget_line_item_code_idx on public.facility_budget_line_items(site_id, code);
alter table public.facility_budget_line_items enable row level security;
drop policy if exists facility_budget_line_items_read on public.facility_budget_line_items;
create policy facility_budget_line_items_read on public.facility_budget_line_items for select to authenticated
using (public.current_role() in ('finance','admin') or (public.current_role() in ('facility_manager','supervisor','technician') and site_id = any(public.current_site_ids())));
drop policy if exists facility_budget_line_items_write on public.facility_budget_line_items;
create policy facility_budget_line_items_write on public.facility_budget_line_items for all to authenticated
using (public.current_role() in ('finance','admin')) with check (public.current_role() in ('finance','admin'));

alter table public.requests add column if not exists budget_line_item_id uuid references public.facility_budget_line_items(id);

create or replace function public.guard_facility_budget_request()
returns trigger language plpgsql security definer set search_path = '' as $$
declare c public.facility_budget_categories%rowtype; li public.facility_budget_line_items%rowtype;
begin
  if tg_op='DELETE' then
    if exists(select 1 from public.facility_budget_payments where request_id=old.id) then raise exception 'Paid requests cannot be deleted'; end if;
    return old;
  end if;
  if tg_op='UPDATE' and exists(select 1 from public.facility_budget_payments where request_id=old.id) and
    (new.site_id is distinct from old.site_id or new.invoice_amount is distinct from old.invoice_amount or
     new.tax_type is distinct from old.tax_type or new.category is distinct from old.category or new.budget_line_item_id is distinct from old.budget_line_item_id or
     (old.status::text in ('PAID','CLOSED') and (new.budget_category_id is distinct from old.budget_category_id or new.paid_at is distinct from old.paid_at or new.gross_amount is distinct from old.gross_amount or new.tax_amount is distinct from old.tax_amount or new.net_payment is distinct from old.net_payment or new.status::text not in ('PAID','CLOSED')))) then
    raise exception 'Recorded payment financial details are immutable';
  end if;
  if new.status::text='PAID' and (tg_op='INSERT' or old.status is distinct from new.status) and not exists(select 1 from public.facility_budget_payments where request_id=new.id) then raise exception 'Use the facility payment workflow'; end if;
  if tg_op='INSERT' or new.budget_category_id is distinct from old.budget_category_id or new.budget_line_item_id is distinct from old.budget_line_item_id or new.site_id is distinct from old.site_id then
    if new.budget_line_item_id is not null then
      select * into li from public.facility_budget_line_items where id=new.budget_line_item_id;
      if not found or li.site_id<>new.site_id or not li.active then raise exception 'Invalid facility budget line item'; end if;
      select * into c from public.facility_budget_categories where id=li.category_id;
      if not found or c.site_id<>new.site_id or not c.active then raise exception 'Invalid facility budget category'; end if;
      new.budget_category_id := c.id;
      new.category := c.name;
    elsif new.budget_category_id is not null then
      select * into c from public.facility_budget_categories where id=new.budget_category_id;
      if not found or c.site_id<>new.site_id or (tg_op='INSERT' and not c.active) then raise exception 'Invalid facility budget category'; end if;
    elsif tg_op='INSERT' and exists(select 1 from public.facility_budget_categories where site_id=new.site_id) then
      select * into c from public.facility_budget_categories where site_id=new.site_id and active and lower(trim(name))=lower(trim(new.category));
      if not found then raise exception 'Choose a Finance-managed facility category'; end if;
      new.budget_category_id := c.id;
    end if;
  end if;
  return new;
end $$;
drop trigger if exists facility_budget_request_guard on public.requests;
create trigger facility_budget_request_guard before insert or update or delete on public.requests for each row execute function public.guard_facility_budget_request();

with src(facility, category_code, category_name, category_group, description, budget_type) as (values
  ('Adunola House','ADM','Admin & Office Supplies','Soft Services','Stationery, data, bottled water and shredding','Planned'),
  ('Adunola House','BLD','Building & Civil','Hard Services','Civil works, furniture, painting, signage and one-off purchases','Planned'),
  ('Adunola House','CLN','Cleaning & Janitorial','Soft Services','Cleaning services, consumables, façade and deep cleaning','Planned'),
  ('Adunola House','CLR','Client Requests','Open Budget','Open pool for anything the landlord/client asks for, paid from their funds','Open'),
  ('Adunola House','CON','Contingency','Open Budget','Open pool for unplanned breakdowns, call-outs and purchases needed to keep the building running','Open'),
  ('Adunola House','ELE','Electrical','Hard Services','HV/LV, transformer, UPS, solar and electrical repairs','Planned'),
  ('Adunola House','FLS','Fire & Life Safety','Hard Services','Fire alarm, extinguishers, FM200, drills and fire certificates','Planned'),
  ('Adunola House','HVC','HVAC','Hard Services','Air conditioning planned maintenance, repairs and consumables','Planned'),
  ('Adunola House','LFT','Lifts & Escalators','Hard Services','Lift/escalator maintenance, repairs and certification','Planned'),
  ('Adunola House','LND','Landscaping','Soft Services','Gardening services, tools and consumables','Planned'),
  ('Adunola House','PER','Personnel','Personnel','Onsite staff, statutory staff costs, uniforms and PPE','Planned'),
  ('Adunola House','PLB','Plumbing','Hard Services','Plumbing consumables and repairs','Planned'),
  ('Adunola House','POL','Pool & Water Features','Hard Services','Swimming pool and fountain','Planned'),
  ('Adunola House','PST','Pest Control','Soft Services','Fumigation and pest control','Planned'),
  ('Adunola House','PWR','Power & Energy','Hard Services','Generator, diesel, grid electricity and gas','Planned'),
  ('Adunola House','SEC','Security','Soft Services','Guard services, CCTV and access control','Planned'),
  ('Adunola House','STA','Statutory & Compliance','Statutory','Land Use Charge, insurance, estate dues','Planned'),
  ('Adunola House','WST','Waste Management','Soft Services','Refuse disposal (LAWMA / PSP)','Planned'),
  ('Adunola House','WTR','Water & Sewage','Hard Services','Water treatment, boreholes, pumps, tanks and sewage','Planned'),
  ('Justitia','BLD','Building & Civil','Hard Services','Civil works, furniture, painting, signage and one-off purchases','Planned'),
  ('Justitia','CLN','Cleaning & Janitorial','Soft Services','Cleaning services, consumables, façade and deep cleaning','Planned'),
  ('Justitia','CLR','Client Requests','Open Budget','Open pool for anything the landlord/client asks for, paid from their funds','Open'),
  ('Justitia','CON','Contingency','Open Budget','Open pool for unplanned breakdowns, call-outs and purchases needed to keep the building running','Open'),
  ('Justitia','ELE','Electrical','Hard Services','HV/LV, transformer, UPS, solar and electrical repairs','Planned'),
  ('Justitia','FLS','Fire & Life Safety','Hard Services','Fire alarm, extinguishers, FM200, drills and fire certificates','Planned'),
  ('Justitia','HVC','HVAC','Hard Services','Air conditioning planned maintenance, repairs and consumables','Planned'),
  ('Justitia','LFT','Lifts & Escalators','Hard Services','Lift/escalator maintenance, repairs and certification','Planned'),
  ('Justitia','LND','Landscaping','Soft Services','Gardening services, tools and consumables','Planned'),
  ('Justitia','PER','Personnel','Personnel','Onsite staff, statutory staff costs, uniforms and PPE','Planned'),
  ('Justitia','PLB','Plumbing','Hard Services','Plumbing consumables and repairs','Planned'),
  ('Justitia','PST','Pest Control','Soft Services','Fumigation and pest control','Planned'),
  ('Justitia','PWR','Power & Energy','Hard Services','Generator, diesel, grid electricity and gas','Planned'),
  ('Justitia','SEC','Security','Soft Services','Guard services, CCTV and access control','Planned'),
  ('Justitia','UTL','Utilities & Subscriptions','Soft Services','Internet and TV subscriptions','Planned'),
  ('Justitia','WST','Waste Management','Soft Services','Refuse disposal (LAWMA / PSP)','Planned'),
  ('Justitia','WTR','Water & Sewage','Hard Services','Water treatment, boreholes, pumps, tanks and sewage','Planned'),
  ('McKinsey Apartments','CLR','Client Requests','Open Budget','Open pool for anything the landlord/client asks for, paid from their funds','Open'),
  ('McKinsey Apartments','CON','Contingency','Open Budget','Open pool for unplanned breakdowns, call-outs and purchases needed to keep the building running','Open'),
  ('McKinsey Apartments','HOS','Hospitality & Guest Services','Soft Services','Serviced-apartment items such as groceries','Planned'),
  ('McKinsey Apartments','PER','Personnel','Personnel','Onsite staff, statutory staff costs, uniforms and PPE','Planned'),
  ('McKinsey Apartments','PWR','Power & Energy','Hard Services','Generator, diesel, grid electricity and gas','Planned'),
  ('McKinsey Apartments','UTL','Utilities & Subscriptions','Soft Services','Internet and TV subscriptions','Planned'),
  ('McKinsey Office','ADM','Admin & Office Supplies','Soft Services','Stationery, data, bottled water and shredding','Planned'),
  ('McKinsey Office','BLD','Building & Civil','Hard Services','Civil works, furniture, painting, signage and one-off purchases','Planned'),
  ('McKinsey Office','CLN','Cleaning & Janitorial','Soft Services','Cleaning services, consumables, façade and deep cleaning','Planned'),
  ('McKinsey Office','CLR','Client Requests','Open Budget','Open pool for anything the landlord/client asks for, paid from their funds','Open'),
  ('McKinsey Office','CON','Contingency','Open Budget','Open pool for unplanned breakdowns, call-outs and purchases needed to keep the building running','Open'),
  ('McKinsey Office','ELE','Electrical','Hard Services','HV/LV, transformer, UPS, solar and electrical repairs','Planned'),
  ('McKinsey Office','FLS','Fire & Life Safety','Hard Services','Fire alarm, extinguishers, FM200, drills and fire certificates','Planned'),
  ('McKinsey Office','HVC','HVAC','Hard Services','Air conditioning planned maintenance, repairs and consumables','Planned'),
  ('McKinsey Office','PER','Personnel','Personnel','Onsite staff, statutory staff costs, uniforms and PPE','Planned'),
  ('McKinsey Office','PST','Pest Control','Soft Services','Fumigation and pest control','Planned'),
  ('McKinsey Office','SEC','Security','Soft Services','Guard services, CCTV and access control','Planned'),
  ('McKinsey Office','UTL','Utilities & Subscriptions','Soft Services','Internet and TV subscriptions','Planned'),
  ('OSD','BLD','Building & Civil','Hard Services','Civil works, furniture, painting, signage and one-off purchases','Planned'),
  ('OSD','CLN','Cleaning & Janitorial','Soft Services','Cleaning services, consumables, façade and deep cleaning','Planned'),
  ('OSD','CLR','Client Requests','Open Budget','Open pool for anything the landlord/client asks for, paid from their funds','Open'),
  ('OSD','CON','Contingency','Open Budget','Open pool for unplanned breakdowns, call-outs and purchases needed to keep the building running','Open'),
  ('OSD','ELE','Electrical','Hard Services','HV/LV, transformer, UPS, solar and electrical repairs','Planned'),
  ('OSD','FLS','Fire & Life Safety','Hard Services','Fire alarm, extinguishers, FM200, drills and fire certificates','Planned'),
  ('OSD','HVC','HVAC','Hard Services','Air conditioning planned maintenance, repairs and consumables','Planned'),
  ('OSD','LFT','Lifts & Escalators','Hard Services','Lift/escalator maintenance, repairs and certification','Planned'),
  ('OSD','LND','Landscaping','Soft Services','Gardening services, tools and consumables','Planned'),
  ('OSD','PER','Personnel','Personnel','Onsite staff, statutory staff costs, uniforms and PPE','Planned'),
  ('OSD','PLB','Plumbing','Hard Services','Plumbing consumables and repairs','Planned'),
  ('OSD','POL','Pool & Water Features','Hard Services','Swimming pool and fountain','Planned'),
  ('OSD','PST','Pest Control','Soft Services','Fumigation and pest control','Planned'),
  ('OSD','PWR','Power & Energy','Hard Services','Generator, diesel, grid electricity and gas','Planned'),
  ('OSD','SEC','Security','Soft Services','Guard services, CCTV and access control','Planned'),
  ('OSD','STA','Statutory & Compliance','Statutory','Land Use Charge, insurance, estate dues','Planned'),
  ('OSD','UTL','Utilities & Subscriptions','Soft Services','Internet and TV subscriptions','Planned'),
  ('OSD','WST','Waste Management','Soft Services','Refuse disposal (LAWMA / PSP)','Planned'),
  ('OSD','WTR','Water & Sewage','Hard Services','Water treatment, boreholes, pumps, tanks and sewage','Planned')
)
insert into public.facility_budget_categories(site_id,name,code,category_group,description,budget_type,sort_order,active)
select s.id, src.category_name, src.category_code, src.category_group, src.description, src.budget_type,
       array_position(array['PER','HVC','ELE','PWR','LFT','FLS','SEC','WTR','POL','GYM','PLB','BLD','CLN','PST','WST','LND','UTL','ADM','STA','HOS','CON','CLR'], src.category_code), true
from src join public.sites s on s.name = case src.facility when 'Justitia' then 'Justitia Building' when 'McKinsey Apartments' then 'Mary''s Court' else src.facility end
on conflict do nothing;

with src(facility, category_code, category_name, category_group, description, budget_type) as (values
  ('Adunola House','ADM','Admin & Office Supplies','Soft Services','Stationery, data, bottled water and shredding','Planned'),
  ('Adunola House','BLD','Building & Civil','Hard Services','Civil works, furniture, painting, signage and one-off purchases','Planned'),
  ('Adunola House','CLN','Cleaning & Janitorial','Soft Services','Cleaning services, consumables, façade and deep cleaning','Planned'),
  ('Adunola House','CLR','Client Requests','Open Budget','Open pool for anything the landlord/client asks for, paid from their funds','Open'),
  ('Adunola House','CON','Contingency','Open Budget','Open pool for unplanned breakdowns, call-outs and purchases needed to keep the building running','Open'),
  ('Adunola House','ELE','Electrical','Hard Services','HV/LV, transformer, UPS, solar and electrical repairs','Planned'),
  ('Adunola House','FLS','Fire & Life Safety','Hard Services','Fire alarm, extinguishers, FM200, drills and fire certificates','Planned'),
  ('Adunola House','HVC','HVAC','Hard Services','Air conditioning planned maintenance, repairs and consumables','Planned'),
  ('Adunola House','LFT','Lifts & Escalators','Hard Services','Lift/escalator maintenance, repairs and certification','Planned'),
  ('Adunola House','LND','Landscaping','Soft Services','Gardening services, tools and consumables','Planned'),
  ('Adunola House','PER','Personnel','Personnel','Onsite staff, statutory staff costs, uniforms and PPE','Planned'),
  ('Adunola House','PLB','Plumbing','Hard Services','Plumbing consumables and repairs','Planned'),
  ('Adunola House','POL','Pool & Water Features','Hard Services','Swimming pool and fountain','Planned'),
  ('Adunola House','PST','Pest Control','Soft Services','Fumigation and pest control','Planned'),
  ('Adunola House','PWR','Power & Energy','Hard Services','Generator, diesel, grid electricity and gas','Planned'),
  ('Adunola House','SEC','Security','Soft Services','Guard services, CCTV and access control','Planned'),
  ('Adunola House','STA','Statutory & Compliance','Statutory','Land Use Charge, insurance, estate dues','Planned'),
  ('Adunola House','WST','Waste Management','Soft Services','Refuse disposal (LAWMA / PSP)','Planned'),
  ('Adunola House','WTR','Water & Sewage','Hard Services','Water treatment, boreholes, pumps, tanks and sewage','Planned'),
  ('Justitia','BLD','Building & Civil','Hard Services','Civil works, furniture, painting, signage and one-off purchases','Planned'),
  ('Justitia','CLN','Cleaning & Janitorial','Soft Services','Cleaning services, consumables, façade and deep cleaning','Planned'),
  ('Justitia','CLR','Client Requests','Open Budget','Open pool for anything the landlord/client asks for, paid from their funds','Open'),
  ('Justitia','CON','Contingency','Open Budget','Open pool for unplanned breakdowns, call-outs and purchases needed to keep the building running','Open'),
  ('Justitia','ELE','Electrical','Hard Services','HV/LV, transformer, UPS, solar and electrical repairs','Planned'),
  ('Justitia','FLS','Fire & Life Safety','Hard Services','Fire alarm, extinguishers, FM200, drills and fire certificates','Planned'),
  ('Justitia','HVC','HVAC','Hard Services','Air conditioning planned maintenance, repairs and consumables','Planned'),
  ('Justitia','LFT','Lifts & Escalators','Hard Services','Lift/escalator maintenance, repairs and certification','Planned'),
  ('Justitia','LND','Landscaping','Soft Services','Gardening services, tools and consumables','Planned'),
  ('Justitia','PER','Personnel','Personnel','Onsite staff, statutory staff costs, uniforms and PPE','Planned'),
  ('Justitia','PLB','Plumbing','Hard Services','Plumbing consumables and repairs','Planned'),
  ('Justitia','PST','Pest Control','Soft Services','Fumigation and pest control','Planned'),
  ('Justitia','PWR','Power & Energy','Hard Services','Generator, diesel, grid electricity and gas','Planned'),
  ('Justitia','SEC','Security','Soft Services','Guard services, CCTV and access control','Planned'),
  ('Justitia','UTL','Utilities & Subscriptions','Soft Services','Internet and TV subscriptions','Planned'),
  ('Justitia','WST','Waste Management','Soft Services','Refuse disposal (LAWMA / PSP)','Planned'),
  ('Justitia','WTR','Water & Sewage','Hard Services','Water treatment, boreholes, pumps, tanks and sewage','Planned'),
  ('McKinsey Apartments','CLR','Client Requests','Open Budget','Open pool for anything the landlord/client asks for, paid from their funds','Open'),
  ('McKinsey Apartments','CON','Contingency','Open Budget','Open pool for unplanned breakdowns, call-outs and purchases needed to keep the building running','Open'),
  ('McKinsey Apartments','HOS','Hospitality & Guest Services','Soft Services','Serviced-apartment items such as groceries','Planned'),
  ('McKinsey Apartments','PER','Personnel','Personnel','Onsite staff, statutory staff costs, uniforms and PPE','Planned'),
  ('McKinsey Apartments','PWR','Power & Energy','Hard Services','Generator, diesel, grid electricity and gas','Planned'),
  ('McKinsey Apartments','UTL','Utilities & Subscriptions','Soft Services','Internet and TV subscriptions','Planned'),
  ('McKinsey Office','ADM','Admin & Office Supplies','Soft Services','Stationery, data, bottled water and shredding','Planned'),
  ('McKinsey Office','BLD','Building & Civil','Hard Services','Civil works, furniture, painting, signage and one-off purchases','Planned'),
  ('McKinsey Office','CLN','Cleaning & Janitorial','Soft Services','Cleaning services, consumables, façade and deep cleaning','Planned'),
  ('McKinsey Office','CLR','Client Requests','Open Budget','Open pool for anything the landlord/client asks for, paid from their funds','Open'),
  ('McKinsey Office','CON','Contingency','Open Budget','Open pool for unplanned breakdowns, call-outs and purchases needed to keep the building running','Open'),
  ('McKinsey Office','ELE','Electrical','Hard Services','HV/LV, transformer, UPS, solar and electrical repairs','Planned'),
  ('McKinsey Office','FLS','Fire & Life Safety','Hard Services','Fire alarm, extinguishers, FM200, drills and fire certificates','Planned'),
  ('McKinsey Office','HVC','HVAC','Hard Services','Air conditioning planned maintenance, repairs and consumables','Planned'),
  ('McKinsey Office','PER','Personnel','Personnel','Onsite staff, statutory staff costs, uniforms and PPE','Planned'),
  ('McKinsey Office','PST','Pest Control','Soft Services','Fumigation and pest control','Planned'),
  ('McKinsey Office','SEC','Security','Soft Services','Guard services, CCTV and access control','Planned'),
  ('McKinsey Office','UTL','Utilities & Subscriptions','Soft Services','Internet and TV subscriptions','Planned'),
  ('OSD','BLD','Building & Civil','Hard Services','Civil works, furniture, painting, signage and one-off purchases','Planned'),
  ('OSD','CLN','Cleaning & Janitorial','Soft Services','Cleaning services, consumables, façade and deep cleaning','Planned'),
  ('OSD','CLR','Client Requests','Open Budget','Open pool for anything the landlord/client asks for, paid from their funds','Open'),
  ('OSD','CON','Contingency','Open Budget','Open pool for unplanned breakdowns, call-outs and purchases needed to keep the building running','Open'),
  ('OSD','ELE','Electrical','Hard Services','HV/LV, transformer, UPS, solar and electrical repairs','Planned'),
  ('OSD','FLS','Fire & Life Safety','Hard Services','Fire alarm, extinguishers, FM200, drills and fire certificates','Planned'),
  ('OSD','HVC','HVAC','Hard Services','Air conditioning planned maintenance, repairs and consumables','Planned'),
  ('OSD','LFT','Lifts & Escalators','Hard Services','Lift/escalator maintenance, repairs and certification','Planned'),
  ('OSD','LND','Landscaping','Soft Services','Gardening services, tools and consumables','Planned'),
  ('OSD','PER','Personnel','Personnel','Onsite staff, statutory staff costs, uniforms and PPE','Planned'),
  ('OSD','PLB','Plumbing','Hard Services','Plumbing consumables and repairs','Planned'),
  ('OSD','POL','Pool & Water Features','Hard Services','Swimming pool and fountain','Planned'),
  ('OSD','PST','Pest Control','Soft Services','Fumigation and pest control','Planned'),
  ('OSD','PWR','Power & Energy','Hard Services','Generator, diesel, grid electricity and gas','Planned'),
  ('OSD','SEC','Security','Soft Services','Guard services, CCTV and access control','Planned'),
  ('OSD','STA','Statutory & Compliance','Statutory','Land Use Charge, insurance, estate dues','Planned'),
  ('OSD','UTL','Utilities & Subscriptions','Soft Services','Internet and TV subscriptions','Planned'),
  ('OSD','WST','Waste Management','Soft Services','Refuse disposal (LAWMA / PSP)','Planned'),
  ('OSD','WTR','Water & Sewage','Hard Services','Water treatment, boreholes, pumps, tanks and sewage','Planned')
)
update public.facility_budget_categories c
set code=src.category_code, category_group=src.category_group, description=src.description, budget_type=src.budget_type
from src join public.sites s on s.name = case src.facility when 'Justitia' then 'Justitia Building' when 'McKinsey Apartments' then 'Mary''s Court' else src.facility end
where c.site_id=s.id and lower(trim(c.name))=lower(trim(src.category_name));

with src(facility, category_code, line_code, line_name, item_type, source_budget_line) as (values
  ('OSD','PER','PER-01','Facility Manager','Personnel','Facility Manager'),
  ('OSD','PER','PER-06','Gardener','Personnel','Gardener'),
  ('OSD','PER','PER-13','Uniforms, PPE & Working Tools','Repairs & Consumables','Ppe working tools'),
  ('OSD','HVC','HVC-01','HVAC Planned Maintenance','Planned Maintenance','HVAC Maintenance'),
  ('OSD','HVC','HVC-02','HVAC Repairs & Consumables','Repairs & Consumables','HVAC minor repairs & consumables'),
  ('OSD','ELE','ELE-01','HV/LV Installations & Distribution Board Servicing','Planned Maintenance','Maintenance of HV/LV Installations, earthen systems and panel distribution board'),
  ('OSD','ELE','ELE-02','Transformer Maintenance','Planned Maintenance','Transformer Maintenance'),
  ('OSD','ELE','ELE-03','Electrical Consumables & Repairs','Repairs & Consumables','Electricals consumables & Repairs'),
  ('OSD','ELE','ELE-04','UPS Maintenance','Planned Maintenance','UPS Maintenance servicing the Elevator'),
  ('OSD','ELE','ELE-05','UPS Repairs, Consumables & Battery Replacement','Repairs & Consumables','UPS consumables /Repairs'),
  ('OSD','ELE','ELE-06','Solar System Maintenance','Planned Maintenance','Solar System (ARNEGY)'),
  ('OSD','ELE','ELE-07','Home Automation & Cinema System (Control4)','Service Contract','Cinema and Home automation | Control4($150)'),
  ('OSD','PWR','PWR-01','Generator Maintenance','Planned Maintenance','Generator maintenance'),
  ('OSD','PWR','PWR-02','Generator Repairs & Consumables','Repairs & Consumables','Generator repairs / consumables'),
  ('OSD','PWR','PWR-03','Diesel Supply','Utility','Diesel Expense Proj 2025'),
  ('OSD','PWR','PWR-04','Grid Electricity (DisCo)','Utility','Projected Electricity Payment 2025 (VAT Inclusive)'),
  ('OSD','PWR','PWR-06','Cooking Gas','Utility','Cooking Gas'),
  ('OSD','LFT','LFT-01','Lift & Escalator Maintenance','Service Contract','Lift Maintenance -Mitsulift'),
  ('OSD','LFT','LFT-02','Lift Repairs & Parts Replacement','Repairs & Consumables','Lift repairs / parts replacement.'),
  ('OSD','FLS','FLS-01','Fire Alarm System Maintenance','Planned Maintenance','Fire Alarm and prevention maintenance'),
  ('OSD','SEC','SEC-02','CCTV Maintenance','Planned Maintenance','Quarterly CCTV Maintenance'),
  ('OSD','SEC','SEC-03','CCTV Repairs, Consumables & Data Subscription','Repairs & Consumables','CCTV Repairs & Consumables'),
  ('OSD','SEC','SEC-04','Access Control System (2N)','Service Contract','My 2n access($37)'),
  ('OSD','WTR','WTR-01','Water Treatment Plant Maintenance','Planned Maintenance','Water Treatment Maintenance (Household water & Swimming pool) chemicals.'),
  ('OSD','WTR','WTR-03','Laboratory Test – Treated Water','Planned Maintenance','Laboratory test for treated water'),
  ('OSD','WTR','WTR-04','Tank Cleaning & Disinfection','Planned Maintenance','Servicing of the water treatment plant, Tank cleaning and disinfection.'),
  ('OSD','WTR','WTR-06','Borehole Maintenance','Planned Maintenance','Borehole Maintenance'),
  ('OSD','WTR','WTR-07','Pump Maintenance & Repairs','Planned Maintenance','Pump maintenance/repairs'),
  ('OSD','POL','POL-01','Swimming Pool Maintenance','Service Contract','Pool Maintenance'),
  ('OSD','POL','POL-02','Swimming Pool Filter Media','Repairs & Consumables','Swimming pool filter media'),
  ('OSD','PLB','PLB-01','Plumbing Consumables','Repairs & Consumables','Plumbing consumables & repairs'),
  ('OSD','PLB','PLB-02','Plumbing Repairs','Repairs & Consumables','Plumbing consumables & repairs'),
  ('OSD','BLD','BLD-01','General Building Repairs (Civil Works)','Repairs & Consumables','General Building Maintenance- Civil/furniture works/'),
  ('OSD','BLD','BLD-02','Furniture Repairs','Repairs & Consumables','General Building Maintenance- Civil/furniture works/'),
  ('OSD','BLD','BLD-05','One-off Purchases','One-off','one-off purchases'),
  ('OSD','CLN','CLN-01','Cleaning / Janitorial Services','Service Contract','Cleaners'),
  ('OSD','CLN','CLN-03','Cleaning Tools & Consumables','Repairs & Consumables','Cleaning Consumables'),
  ('OSD','PST','PST-01','Fumigation / Pest Control','Service Contract','FUMIGATION SERVICES'),
  ('OSD','WST','WST-01','Refuse Disposal (LAWMA / PSP)','Service Contract','REFUSE DISPOSAL'),
  ('OSD','LND','LND-02','Gardening Tools','Repairs & Consumables','Gardening Tools & consumables'),
  ('OSD','LND','LND-03','Gardening Consumables','Repairs & Consumables','Gardening Tools & consumables'),
  ('OSD','UTL','UTL-01','Internet Services','Utility','Internet services'),
  ('OSD','UTL','UTL-02','DSTV Subscription','Utility','Dstv Services'),
  ('OSD','STA','STA-01','Land Use Charge','Statutory','Land Use Charge'),
  ('OSD','STA','STA-02','Building Insurance','Statutory','Certificate of Insurance'),
  ('OSD','STA','STA-03','Estate / Association Dues','Statutory','BIPORAL Annual Dues 2025'),
  ('OSD','CON','CON-01','Repairs & Services','Open Budget','Open budget (contingency / client request)'),
  ('OSD','CON','CON-02','Purchases','Open Budget','Open budget (contingency / client request)'),
  ('OSD','CLR','CLR-01','Procurement','Open Budget','Open budget (contingency / client request)'),
  ('OSD','CLR','CLR-02','Repairs & Services','Open Budget','Open budget (contingency / client request)'),
  ('Justitia','PER','PER-01','Facility Manager','Personnel','Facility Manager'),
  ('Justitia','PER','PER-02','Receptionist / Admin Officer','Personnel','Receptionist - Admin'),
  ('Justitia','PER','PER-03','HVAC Technician','Personnel','HVAC Technician'),
  ('Justitia','PER','PER-04','Electrician','Personnel','Electrical Technician'),
  ('Justitia','PER','PER-05','Plumber','Personnel','Plumber'),
  ('Justitia','PER','PER-09','Staff Healthcare (HMO)','Personnel','Healthcare'),
  ('Justitia','PER','PER-10','Pension – Employer Contribution','Personnel','Pension - Employer'),
  ('Justitia','PER','PER-11','PAYE','Personnel','PAYE'),
  ('Justitia','PER','PER-12','13th Month / Staff Welfare Provision','Personnel','Provision for Staff Welfare (13th Month)'),
  ('Justitia','PER','PER-13','Uniforms, PPE & Working Tools','Repairs & Consumables','Uniforms & PPE'),
  ('Justitia','HVC','HVC-01','HVAC Planned Maintenance','Planned Maintenance','Air Conditioner Mtce.'),
  ('Justitia','ELE','ELE-02','Transformer Maintenance','Planned Maintenance','Transformer Maintenance'),
  ('Justitia','ELE','ELE-03','Electrical Consumables & Repairs','Repairs & Consumables','Electrical Services'),
  ('Justitia','ELE','ELE-04','UPS Maintenance','Planned Maintenance','UPS Maintenance'),
  ('Justitia','PWR','PWR-01','Generator Maintenance','Planned Maintenance','Annual Generator Maintained and Repairs'),
  ('Justitia','PWR','PWR-03','Diesel Supply','Utility','Diesel Expense Proj 2025'),
  ('Justitia','PWR','PWR-04','Grid Electricity (DisCo)','Utility','Projected IKEDC Payment 2025 (VAT Inclusive)'),
  ('Justitia','PWR','PWR-05','Power Handling Charge','Utility','Projected Power Handling Charges @ 10% 2025'),
  ('Justitia','LFT','LFT-01','Lift & Escalator Maintenance','Service Contract','Lift Maintenance'),
  ('Justitia','LFT','LFT-03','Lift Certification (LSSC)','Certification','Lift Certification'),
  ('Justitia','FLS','FLS-01','Fire Alarm System Maintenance','Planned Maintenance','CCTV Maintenance& fire alarm'),
  ('Justitia','FLS','FLS-02','Fire Extinguishers & Hose Reels Maintenance','Planned Maintenance','Fire Extinguishers Mtce'),
  ('Justitia','FLS','FLS-06','Fire Drill','Planned Maintenance','Fire drill'),
  ('Justitia','SEC','SEC-01','Manned Guard Services','Service Contract','Security'),
  ('Justitia','SEC','SEC-02','CCTV Maintenance','Planned Maintenance','CCTV Maintenance& fire alarm'),
  ('Justitia','WTR','WTR-01','Water Treatment Plant Maintenance','Planned Maintenance','Water Treatment'),
  ('Justitia','WTR','WTR-03','Laboratory Test – Treated Water','Planned Maintenance','Laboratory test for treated water'),
  ('Justitia','WTR','WTR-04','Tank Cleaning & Disinfection','Planned Maintenance','Washing of tanks'),
  ('Justitia','WTR','WTR-05','Tankered Water Supply','Utility','Tankered water supply'),
  ('Justitia','WTR','WTR-07','Pump Maintenance & Repairs','Planned Maintenance','Pump mtce - bearings and sorts'),
  ('Justitia','WTR','WTR-08','Sewage Evacuation / Dislodgement','Service Contract','Evacuation of Sewage sludge from the septic tank'),
  ('Justitia','PLB','PLB-01','Plumbing Consumables','Repairs & Consumables','Provisions for plumbing consumables'),
  ('Justitia','BLD','BLD-01','General Building Repairs (Civil Works)','Repairs & Consumables','General Building Repair'),
  ('Justitia','BLD','BLD-03','Common Area Painting','Planned Maintenance','Painting of the common area'),
  ('Justitia','BLD','BLD-04','Signage','One-off','Signage'),
  ('Justitia','CLN','CLN-01','Cleaning / Janitorial Services','Service Contract','Cleaning | Janitorial Services'),
  ('Justitia','CLN','CLN-03','Cleaning Tools & Consumables','Repairs & Consumables','Cleaning consumables'),
  ('Justitia','CLN','CLN-04','Façade & Wall Cleaning','Planned Maintenance','Façade and Wall Cleaning'),
  ('Justitia','PST','PST-01','Fumigation / Pest Control','Service Contract','Fumigation'),
  ('Justitia','WST','WST-01','Refuse Disposal (LAWMA / PSP)','Service Contract','Waste Mgt (Lawma)'),
  ('Justitia','LND','LND-01','Gardening & Horticulture Services','Service Contract','Horticulture'),
  ('Justitia','UTL','UTL-01','Internet Services','Utility','Office Internet'),
  ('Justitia','CON','CON-01','Repairs & Services','Open Budget','Open budget (contingency / client request)'),
  ('Justitia','CON','CON-02','Purchases','Open Budget','Open budget (contingency / client request)'),
  ('Justitia','CLR','CLR-01','Procurement','Open Budget','Open budget (contingency / client request)'),
  ('Justitia','CLR','CLR-02','Repairs & Services','Open Budget','Open budget (contingency / client request)'),
  ('Adunola House','PER','PER-01','Facility Manager','Personnel','Facility Manager'),
  ('Adunola House','PER','PER-04','Electrician','Personnel','Electrician'),
  ('Adunola House','PER','PER-05','Plumber','Personnel','Plumber'),
  ('Adunola House','PER','PER-13','Uniforms, PPE & Working Tools','Repairs & Consumables','PPEs, Uniforms for onsite team and working tools.'),
  ('Adunola House','HVC','HVC-01','HVAC Planned Maintenance','Planned Maintenance','HVAC Maintenance'),
  ('Adunola House','HVC','HVC-02','HVAC Repairs & Consumables','Repairs & Consumables','HVAC minor repairs & consumables'),
  ('Adunola House','ELE','ELE-02','Transformer Maintenance','Planned Maintenance','Transformer Maintenance'),
  ('Adunola House','ELE','ELE-03','Electrical Consumables & Repairs','Repairs & Consumables','Electricals consumables | Electricals repairs'),
  ('Adunola House','ELE','ELE-04','UPS Maintenance','Planned Maintenance','UPS Maintenance X2 - 30KVA'),
  ('Adunola House','ELE','ELE-05','UPS Repairs, Consumables & Battery Replacement','Repairs & Consumables','UPS consumables /Repairs/Battery replacemnt.'),
  ('Adunola House','PWR','PWR-01','Generator Maintenance','Planned Maintenance','Generator maintenance'),
  ('Adunola House','PWR','PWR-02','Generator Repairs & Consumables','Repairs & Consumables','Generator repairs / consumables'),
  ('Adunola House','LFT','LFT-01','Lift & Escalator Maintenance','Service Contract','Lift Maintenance (C &D)- Panoramic - ELEVATOR & ESCALATOR | Lift Maintenance (A) & (B)'),
  ('Adunola House','LFT','LFT-02','Lift Repairs & Parts Replacement','Repairs & Consumables','Lift repairs / parts replacement (A & B + C&D)'),
  ('Adunola House','LFT','LFT-03','Lift Certification (LSSC)','Certification','Lift certification by LSSC'),
  ('Adunola House','FLS','FLS-01','Fire Alarm System Maintenance','Planned Maintenance','Fire Alarm system maintenance'),
  ('Adunola House','FLS','FLS-02','Fire Extinguishers & Hose Reels Maintenance','Planned Maintenance','Fire extinguishers/hose reels- MTC'),
  ('Adunola House','FLS','FLS-03','Fire Extinguishers & Hose Reels Repairs','Repairs & Consumables','Fire extinguishers/hose reels-Repairs'),
  ('Adunola House','FLS','FLS-07','Fire Certificate – Federal','Certification','Fire Certificate (Federal)'),
  ('Adunola House','FLS','FLS-08','Fire Certificate – Lagos State','Certification','Fire Certificate (Lagos State)'),
  ('Adunola House','SEC','SEC-01','Manned Guard Services','Service Contract','SECURITY SERVICES'),
  ('Adunola House','SEC','SEC-02','CCTV Maintenance','Planned Maintenance','CCTV maintenance, service support and Data subscriptions for IP cameras.'),
  ('Adunola House','WTR','WTR-01','Water Treatment Plant Maintenance','Planned Maintenance','Water Treatment Plant Maintenance - Filtration system Reverse Osmosis Maintenance, and chemicals.'),
  ('Adunola House','WTR','WTR-02','Water Treatment Plant Upgrade','One-off','Water treatment plant upgrade'),
  ('Adunola House','WTR','WTR-06','Borehole Maintenance','Planned Maintenance','Borehole Maintenance'),
  ('Adunola House','WTR','WTR-07','Pump Maintenance & Repairs','Planned Maintenance','Pump maintenance/repairs'),
  ('Adunola House','WTR','WTR-08','Sewage Evacuation / Dislodgement','Service Contract','Sewage Evacuation//dislodgement'),
  ('Adunola House','WTR','WTR-09','Sewage & Water Treatment Plant Plumbing Repairs','Repairs & Consumables','Sewage & Water treatment plant (plumbing repairs).'),
  ('Adunola House','WTR','WTR-10','Waste Water Treatment Plant Re-certification','Certification','Re-certification of waste water treatment plant'),
  ('Adunola House','POL','POL-03','Fountain Maintenance','Planned Maintenance','Fountain maintenance'),
  ('Adunola House','POL','POL-04','Fountain Repairs','Repairs & Consumables','Fountain repairs'),
  ('Adunola House','PLB','PLB-01','Plumbing Consumables','Repairs & Consumables','Plumbing consumables'),
  ('Adunola House','PLB','PLB-02','Plumbing Repairs','Repairs & Consumables','Plumbing repairs'),
  ('Adunola House','BLD','BLD-01','General Building Repairs (Civil Works)','Repairs & Consumables','General Building Maintenance-'),
  ('Adunola House','BLD','BLD-02','Furniture Repairs','Repairs & Consumables','Civil/furniture works'),
  ('Adunola House','CLN','CLN-01','Cleaning / Janitorial Services','Service Contract','Cleaners- 6 @70,000'),
  ('Adunola House','CLN','CLN-02','Cleaning Supervisor','Personnel','Cleaning supervisor- 1 @80,000'),
  ('Adunola House','CLN','CLN-03','Cleaning Tools & Consumables','Repairs & Consumables','Cleaning tools & consumables'),
  ('Adunola House','CLN','CLN-04','Façade & Wall Cleaning','Planned Maintenance','FAÇADE CLEANING'),
  ('Adunola House','PST','PST-01','Fumigation / Pest Control','Service Contract','FUMIGATION SERVICES'),
  ('Adunola House','WST','WST-01','Refuse Disposal (LAWMA / PSP)','Service Contract','REFUSE DISPOSAL'),
  ('Adunola House','LND','LND-01','Gardening & Horticulture Services','Service Contract','Gardening maintenance'),
  ('Adunola House','LND','LND-02','Gardening Tools','Repairs & Consumables','Gardening Tools'),
  ('Adunola House','LND','LND-03','Gardening Consumables','Repairs & Consumables','Gardening consumables'),
  ('Adunola House','ADM','ADM-01','Stationery & Printing','Repairs & Consumables','STATIONARIES/DATA/DISPENSER BOTTLE WATER'),
  ('Adunola House','ADM','ADM-02','Data & Airtime','Utility','STATIONARIES/DATA/DISPENSER BOTTLE WATER'),
  ('Adunola House','ADM','ADM-03','Dispenser Bottled Water','Repairs & Consumables','STATIONARIES/DATA/DISPENSER BOTTLE WATER'),
  ('Adunola House','STA','STA-01','Land Use Charge','Statutory','Land Use Charge'),
  ('Adunola House','STA','STA-02','Building Insurance','Statutory','Certificate of Insurance'),
  ('Adunola House','CON','CON-01','Repairs & Services','Open Budget','Open budget (contingency / client request)'),
  ('Adunola House','CON','CON-02','Purchases','Open Budget','Open budget (contingency / client request)'),
  ('Adunola House','CLR','CLR-01','Procurement','Open Budget','Open budget (contingency / client request)'),
  ('Adunola House','CLR','CLR-02','Repairs & Services','Open Budget','Open budget (contingency / client request)'),
  ('McKinsey Office','PER','PER-01','Facility Manager','Personnel','Facility Manager'),
  ('McKinsey Office','PER','PER-02','Receptionist / Admin Officer','Personnel','Receptionist for Mckinsey office'),
  ('McKinsey Office','PER','PER-07','Driver','Personnel','Driver for Mckinsey office'),
  ('McKinsey Office','HVC','HVC-01','HVAC Planned Maintenance','Planned Maintenance','Server room split (AC Maintenance@NGN70,000 Per unit.'),
  ('McKinsey Office','ELE','ELE-01','HV/LV Installations & Distribution Board Servicing','Planned Maintenance','LV/HV servicing of electrical distribution board'),
  ('McKinsey Office','ELE','ELE-03','Electrical Consumables & Repairs','Repairs & Consumables','Electricals consumables & Repairs'),
  ('McKinsey Office','ELE','ELE-04','UPS Maintenance','Planned Maintenance','UPS servicing'),
  ('McKinsey Office','FLS','FLS-04','FM200 Integrity Test','Planned Maintenance','FM 200 integrity test.'),
  ('McKinsey Office','FLS','FLS-05','Fire Ball Replacement','Repairs & Consumables','Fire Ball Replacement'),
  ('McKinsey Office','SEC','SEC-01','Manned Guard Services','Service Contract','Gather world security'),
  ('McKinsey Office','BLD','BLD-01','General Building Repairs (Civil Works)','Repairs & Consumables','General office Maintenance'),
  ('McKinsey Office','CLN','CLN-01','Cleaning / Janitorial Services','Service Contract','Squeaklen cleaning services'),
  ('McKinsey Office','CLN','CLN-03','Cleaning Tools & Consumables','Repairs & Consumables','Office cleaning consumables'),
  ('McKinsey Office','CLN','CLN-05','Deep Cleaning (Carpet, Upholstery)','Planned Maintenance','December Deep Cleaning (Carpert cleaning, office painting, furniture repairs)'),
  ('McKinsey Office','PST','PST-01','Fumigation / Pest Control','Service Contract','FUMIGATION SERVICES'),
  ('McKinsey Office','UTL','UTL-02','DSTV Subscription','Utility','DSTV SUBSCRIPTION'),
  ('McKinsey Office','ADM','ADM-04','Office Paper Shredding','Service Contract','Office paper shredding'),
  ('McKinsey Office','CON','CON-01','Repairs & Services','Open Budget','Open budget (contingency / client request)'),
  ('McKinsey Office','CON','CON-02','Purchases','Open Budget','Open budget (contingency / client request)'),
  ('McKinsey Office','CLR','CLR-01','Procurement','Open Budget','Open budget (contingency / client request)'),
  ('McKinsey Office','CLR','CLR-02','Repairs & Services','Open Budget','Open budget (contingency / client request)'),
  ('McKinsey Apartments','PER','PER-01','Facility Manager','Personnel','Facility Manager (staff)'),
  ('McKinsey Apartments','PER','PER-08','Steward','Personnel','Steward (staff)'),
  ('McKinsey Apartments','PWR','PWR-04','Grid Electricity (DisCo)','Utility','Total Electricty unit consumption (anually)'),
  ('McKinsey Apartments','PWR','PWR-06','Cooking Gas','Utility','Quaterly gas consumption (quaterly)'),
  ('McKinsey Apartments','UTL','UTL-01','Internet Services','Utility','ipNX subcription (Gold) | Timeless wifi subscription'),
  ('McKinsey Apartments','UTL','UTL-02','DSTV Subscription','Utility','DSTV subscription premium package'),
  ('McKinsey Apartments','HOS','HOS-01','Groceries','Repairs & Consumables','Grociries'),
  ('McKinsey Apartments','CON','CON-01','Repairs & Services','Open Budget','Open budget (contingency / client request)'),
  ('McKinsey Apartments','CON','CON-02','Purchases','Open Budget','Open budget (contingency / client request)'),
  ('McKinsey Apartments','CLR','CLR-01','Procurement','Open Budget','Open budget (contingency / client request)'),
  ('McKinsey Apartments','CLR','CLR-02','Repairs & Services','Open Budget','Open budget (contingency / client request)')
)
insert into public.facility_budget_line_items(category_id,site_id,code,name,item_type,source_budget_line,active)
select c.id,c.site_id,src.line_code,src.line_name,src.item_type,src.source_budget_line,true
from src
join public.sites s on s.name = case src.facility when 'Justitia' then 'Justitia Building' when 'McKinsey Apartments' then 'Mary''s Court' else src.facility end
join public.facility_budget_categories c on c.site_id=s.id and c.code=src.category_code
on conflict (site_id, code) do update set name=excluded.name,item_type=excluded.item_type,source_budget_line=excluded.source_budget_line,active=true,category_id=excluded.category_id;

-- Retire legacy ad-hoc choices only where the workbook now supplies the facility's taxonomy.
update public.facility_budget_categories c set active=false
where c.code is null and exists(select 1 from public.facility_budget_categories n where n.site_id=c.site_id and n.code is not null);

do $$ begin
  if not exists(select 1 from pg_publication_tables where pubname='supabase_realtime' and schemaname='public' and tablename='facility_budget_line_items') then
    alter publication supabase_realtime add table public.facility_budget_line_items;
  end if;
end $$;
