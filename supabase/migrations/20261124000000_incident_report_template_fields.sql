-- Optional narrative fields so the letterheaded incident report matches the
-- company incident template (description / assessment / sequence / security).
alter table public.incidents
  add column if not exists location_detail text,
  add column if not exists assessment text,
  add column if not exists sequence_of_events text,
  add column if not exists security_measures text;
