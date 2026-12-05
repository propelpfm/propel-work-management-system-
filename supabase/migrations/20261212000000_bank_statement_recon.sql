-- Bank statement import and reconciliation (accountant walkthrough, item 13).
-- Statements import per Bank-type GL account. Each line is matched against the
-- journal lines already posted on that account; anything unmatched is flagged
-- as unreconciled and stays visible until resolved.

create table if not exists public.bank_statements (
  id uuid primary key default gen_random_uuid(),
  bank_account_id text not null references public.fin_accounts(id),
  filename text not null check (length(trim(filename)) between 1 and 255),
  imported_by text not null references public.profiles(id),
  created_at timestamptz not null default now()
);

create table if not exists public.bank_statement_lines (
  id uuid primary key default gen_random_uuid(),
  statement_id uuid not null references public.bank_statements(id) on delete cascade,
  bank_account_id text not null references public.fin_accounts(id),
  line_date date not null,
  description text not null default '',
  reference text not null default '',
  amount numeric(14,2) not null check (amount <> 0), -- positive = money in, negative = money out
  status text not null default 'unmatched' check (status in ('unmatched','matched','unreconciled','ignored')),
  matched_line_id text references public.fin_journal_lines(id),
  note text not null default '',
  resolved_by text references public.profiles(id),
  resolved_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists bank_statement_lines_account_idx on public.bank_statement_lines(bank_account_id, status);
create unique index if not exists bank_statement_lines_match_uq on public.bank_statement_lines(matched_line_id) where matched_line_id is not null;

alter table public.bank_statements enable row level security;
alter table public.bank_statement_lines enable row level security;

drop policy if exists bank_statements_read on public.bank_statements;
create policy bank_statements_read on public.bank_statements for select to authenticated
using (public.current_role() in ('finance','admin','supervisor'));
drop policy if exists bank_statements_write on public.bank_statements;
create policy bank_statements_write on public.bank_statements for all to authenticated
using (public.current_role() in ('finance','admin')) with check (public.current_role() in ('finance','admin'));
drop policy if exists bank_statement_lines_read on public.bank_statement_lines;
create policy bank_statement_lines_read on public.bank_statement_lines for select to authenticated
using (public.current_role() in ('finance','admin','supervisor'));
drop policy if exists bank_statement_lines_write on public.bank_statement_lines;
create policy bank_statement_lines_write on public.bank_statement_lines for all to authenticated
using (public.current_role() in ('finance','admin')) with check (public.current_role() in ('finance','admin'));

-- Import a parsed statement file. p_lines: jsonb array of
-- {date:'YYYY-MM-DD', description, reference, amount} — amount signed
-- (+ money in / - money out). Rows identical to an existing line on the same
-- account (same date, amount, description, reference) are skipped so a file can
-- be re-uploaded safely. Returns {statement_id, inserted, skipped}.
create or replace function public.import_bank_statement(p_bank_account_id text, p_filename text, p_lines jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_acc record; v_stmt uuid; v_row jsonb; v_date date; v_amount numeric;
        v_inserted integer := 0; v_skipped integer := 0;
begin
  if coalesce(public.current_role()::text, '') not in ('finance','admin') then raise exception 'Finance access required'; end if;
  select id into v_acc from public.fin_accounts where id = p_bank_account_id and type = 'Bank';
  if not found then raise exception 'Pick a Bank-type account'; end if;
  if coalesce(trim(p_filename), '') = '' then raise exception 'Filename required'; end if;
  if jsonb_typeof(p_lines) <> 'array' or jsonb_array_length(p_lines) < 1 or jsonb_array_length(p_lines) > 20000
    then raise exception 'Provide 1–20,000 statement lines'; end if;
  insert into public.bank_statements(bank_account_id, filename, imported_by)
  values (p_bank_account_id, left(trim(p_filename), 255), public.current_profile_id()) returning id into v_stmt;
  for v_row in select * from jsonb_array_elements(p_lines) loop
    begin
      v_date := (v_row->>'date')::date;
      v_amount := round((v_row->>'amount')::numeric, 2);
    exception when others then
      v_skipped := v_skipped + 1; continue;
    end;
    if v_date is null or v_amount is null or v_amount = 0 then v_skipped := v_skipped + 1; continue; end if;
    if exists (select 1 from public.bank_statement_lines l
      where l.bank_account_id = p_bank_account_id and l.line_date = v_date and l.amount = v_amount
        and l.description = coalesce(v_row->>'description','') and l.reference = coalesce(v_row->>'reference',''))
      then v_skipped := v_skipped + 1; continue; end if;
    insert into public.bank_statement_lines(statement_id, bank_account_id, line_date, description, reference, amount)
    values (v_stmt, p_bank_account_id, v_date, left(coalesce(v_row->>'description',''), 500), left(coalesce(v_row->>'reference',''), 200), v_amount);
    v_inserted := v_inserted + 1;
  end loop;
  if v_inserted = 0 then
    delete from public.bank_statements where id = v_stmt;
    raise exception 'No new lines to import — every line was invalid or already imported (% skipped)', v_skipped;
  end if;
  insert into public.fin_activity(actor, action, ref)
  select name, 'Imported bank statement ' || left(trim(p_filename), 255) || ' (' || v_inserted || ' lines, ' || v_skipped || ' skipped)', v_stmt::text
  from public.profiles where id = public.current_profile_id();
  return jsonb_build_object('statement_id', v_stmt, 'inserted', v_inserted, 'skipped', v_skipped);
end $$;

-- Match a statement line to a posted journal line on the same account.
-- Money in must equal a debit on the bank account; money out must equal a
-- credit. The journal line must not already be matched to another line.
create or replace function public.match_bank_statement_line(p_line_id uuid, p_journal_line_id text)
returns void language plpgsql security definer set search_path = '' as $$
declare v_l public.bank_statement_lines%rowtype; v_jl record;
begin
  if coalesce(public.current_role()::text, '') not in ('finance','admin') then raise exception 'Finance access required'; end if;
  select * into v_l from public.bank_statement_lines where id = p_line_id for update;
  if not found then raise exception 'Statement line not found'; end if;
  select l.id, l.debit, l.credit, l.account_id, e.status as entry_status
    into v_jl from public.fin_journal_lines l join public.fin_journal_entries e on e.id = l.entry_id
    where l.id = p_journal_line_id;
  if not found then raise exception 'Journal line not found'; end if;
  if v_jl.account_id <> v_l.bank_account_id then raise exception 'Journal line is on a different account'; end if;
  if v_jl.entry_status <> 'published' then raise exception 'Only published journal lines can be matched'; end if;
  if exists (select 1 from public.bank_statement_lines where matched_line_id = p_journal_line_id and id <> p_line_id)
    then raise exception 'That journal line is already matched'; end if;
  if v_l.amount > 0 and abs(v_jl.debit - v_l.amount) > 0.01 then raise exception 'Money in must match a debit of the same amount'; end if;
  if v_l.amount < 0 and abs(v_jl.credit - abs(v_l.amount)) > 0.01 then raise exception 'Money out must match a credit of the same amount'; end if;
  update public.bank_statement_lines
  set status = 'matched', matched_line_id = p_journal_line_id, resolved_by = public.current_profile_id(), resolved_at = now(), note = ''
  where id = p_line_id;
end $$;

-- Flag or reopen a statement line. 'unreconciled' requires a note (it means
-- money moved with no system record — it stays visible until investigated).
create or replace function public.resolve_bank_statement_line(p_line_id uuid, p_status text, p_note text default '')
returns void language plpgsql security definer set search_path = '' as $$
begin
  if coalesce(public.current_role()::text, '') not in ('finance','admin') then raise exception 'Finance access required'; end if;
  if p_status not in ('unmatched','unreconciled','ignored') then raise exception 'Status must be unmatched, unreconciled or ignored'; end if;
  if p_status = 'unreconciled' and coalesce(trim(p_note), '') = '' then raise exception 'Explain why this line is unreconciled'; end if;
  update public.bank_statement_lines
  set status = p_status, matched_line_id = null, note = left(coalesce(p_note,''), 1000),
      resolved_by = case when p_status = 'unmatched' then null else public.current_profile_id() end,
      resolved_at = case when p_status = 'unmatched' then null else now() end
  where id = p_line_id;
  if not found then raise exception 'Statement line not found'; end if;
end $$;

revoke all on function public.import_bank_statement(text, text, jsonb) from public;
revoke all on function public.match_bank_statement_line(uuid, text) from public;
revoke all on function public.resolve_bank_statement_line(uuid, text, text) from public;
grant execute on function public.import_bank_statement(text, text, jsonb) to authenticated;
grant execute on function public.match_bank_statement_line(uuid, text) to authenticated;
grant execute on function public.resolve_bank_statement_line(uuid, text, text) to authenticated;

do $$ declare t text; begin
  foreach t in array array['bank_statements','bank_statement_lines'] loop
    if not exists(select 1 from pg_publication_tables where pubname='supabase_realtime' and schemaname='public' and tablename=t) then execute format('alter publication supabase_realtime add table public.%I',t); end if;
  end loop;
end $$;
