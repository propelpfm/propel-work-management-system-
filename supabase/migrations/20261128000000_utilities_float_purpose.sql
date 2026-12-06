alter table public.petty_cash_entries
  add column if not exists purpose text not null default 'petty'
  check (purpose in ('petty','utilities'));
create index if not exists petty_cash_purpose_idx on public.petty_cash_entries(site_id, purpose);
