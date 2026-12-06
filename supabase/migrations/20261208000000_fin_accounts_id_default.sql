-- fin_accounts.id had no default, so any insert that didn't supply an id
-- (new chart-of-account rows from the UI) failed with a not-null violation.
alter table public.fin_accounts alter column id set default ('acc_' || gen_random_uuid()::text);
alter table public.fin_recurring_journals alter column id set default ('rj_' || gen_random_uuid()::text);
