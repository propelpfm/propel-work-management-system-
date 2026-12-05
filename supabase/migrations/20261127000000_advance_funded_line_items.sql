-- Utility items are paid from an FM utilities float (Finance sends money to the
-- FM's account; the FM pays DisCo/LAWMA/ISP directly), not through vendor POs.
alter table public.facility_budget_line_items
  add column if not exists advance_funded boolean not null default false;

update public.facility_budget_line_items set advance_funded = true
where code in ('PWR-04','PWR-05','PWR-06','WTR-05','UTL-01','UTL-02','ADM-02','ADM-03','WST-01');

alter table public.requests add column if not exists is_advance_request boolean not null default false;
