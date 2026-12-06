const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { PGlite } = require('@electric-sql/pglite');

(async () => {
  const db = new PGlite();
  let checks = 0;
  const query = async (sql, args = []) => (await db.query(sql, args)).rows;
  const check = (c, m) => { assert.ok(c, m); checks++; };
  const rejects = async (sql, args = [], pattern) => { await assert.rejects(query(sql, args), pattern); checks++; };
  const seed = () => db.exec(`
    delete from fin_journal_lines; delete from fin_journal_entries; delete from fin_documents;
    delete from fin_budgets; delete from fin_recurring; delete from fin_recurring_journals; delete from fin_recurring_journal_runs;
    delete from fin_document_allocations; delete from fin_document_import_refs; delete from fin_document_import_batches;
    delete from fin_contacts; delete from fin_items; delete from fin_accounts;
    insert into fin_accounts values('cash','1000','Cash','Cash'),('ob','2140','Opening balance adjustments','Equity');
    insert into fin_journal_entries values('j1','MJ-1','journal',null,'2026-01-01',null,null,'published','finance1'),('j2','J-D1','document','d1','2026-01-01',null,null,'published','finance1');
    insert into fin_journal_lines values('j1','cash',100,0,null,null,null),('j2','cash',50,0,null,null,null);
    insert into fin_documents values('d1','invoice','INV-1','2026-01-01','issued',null,null,null,100,0,null,'{}','finance1'),('d2','bill','B-1','2026-01-01','issued',null,null,null,100,0,null,'{}','finance1');
    insert into fin_budgets values('b1','[]'); insert into fin_recurring values('r1');
    insert into fin_contacts values('c1','Vendor'); insert into fin_items values('i1','Item');
    insert into fin_document_import_batches values('m1');
  `);
  try {
    await db.exec(`
      create role authenticated; create role anon;
      create function public.current_role() returns text language sql as $$select coalesce(nullif(current_setting('app.role',true),''),'finance')$$;
      create function public.current_profile_id() returns text language sql as $$select coalesce(nullif(current_setting('app.profile',true),''),'finance1')$$;
      create table public.profiles(id text primary key, name text, role text);
      insert into public.profiles values('finance1','CFO','finance'),('accountant1','Junior','finance');
      create table public.fin_accounts(id text primary key, code text, name text, type text);
      create table public.fin_journal_entries(id text primary key, no text, source text, source_id text, date date, ref text, notes text, status text, created_by text);
      create table public.fin_journal_lines(entry_id text references public.fin_journal_entries(id), account_id text, debit numeric, credit numeric, memo text, contact_id text, site_id text);
      create table public.fin_documents(id text primary key, kind text, no text, date date, status text, contact_id text, site_id text, project_id text, total numeric default 0, paid numeric default 0, due_date date, payload jsonb default '{}', created_by text);
      create table public.fin_activity(actor text, action text, ref text);
      create table public.fin_budgets(id text primary key, lines jsonb);
      create table public.fin_recurring(id text primary key);
      create table public.fin_recurring_journals(id text primary key);
      create table public.fin_recurring_journal_runs(id text primary key);
      create table public.fin_document_import_batches(id text primary key);
      create table public.fin_document_import_refs(id text primary key);
      create table public.fin_document_allocations(id text primary key);
      create table public.fin_contacts(id text primary key, name text);
      create table public.fin_items(id text primary key, name text);
    `);
    await db.exec(fs.readFileSync(path.join(__dirname, '../supabase/migrations/20261205000000_journal_approval_workflow.sql'), 'utf8'));
    await db.exec(fs.readFileSync(path.join(__dirname, '../supabase/migrations/20261206000000_finance_data_reset.sql'), 'utf8'));
    const sql = fs.readFileSync(path.join(__dirname, '../supabase/migrations/20261207000000_finance_data_reset_sections.sql'), 'utf8');
    await db.exec(sql); await db.exec(sql); // idempotent
    await seed();

    // Accountant cannot wipe.
    await db.exec("update profiles set finance_level='accountant' where id='accountant1'; set app.profile='accountant1'");
    await rejects("select public.clear_finance_data(array['journals'],null)", [], /CFO approval required/);
    await db.exec("set app.profile='finance1'");

    // Validation: empty + unknown sections rejected.
    await rejects('select public.clear_finance_data(array[]::text[],null)', [], /at least one/);
    await rejects("select public.clear_finance_data(array['nonsense'],null)", [], /Unknown section/);
    check(true, 'Section validation');

    // Journals only: manual entries+lines gone, doc-linked entries and docs kept.
    await query("select public.clear_finance_data(array['journals'],null)");
    check((await query("select count(*) n from fin_journal_entries where id='j1'"))[0].n === 0, 'manual journal cleared');
    check((await query("select count(*) n from fin_journal_entries where id='j2'"))[0].n === 1, 'document-linked journal kept');
    check((await query("select count(*) n from fin_documents"))[0].n === 2, 'documents untouched');
    check((await query("select count(*) n from fin_contacts"))[0].n === 1, 'contacts untouched');

    // Sales documents only: invoice + its journal gone, bill kept.
    await seed();
    await query("select public.clear_finance_data(array['documents'],array['sales'])");
    check((await query("select count(*) n from fin_documents where kind='invoice'"))[0].n === 0, 'invoice cleared');
    check((await query("select count(*) n from fin_documents where kind='bill'"))[0].n === 1, 'bill kept');
    check((await query("select count(*) n from fin_journal_entries where id='j2'"))[0].n === 0, 'doc journal removed with its document');
    check((await query("select count(*) n from fin_journal_lines where entry_id='j2'"))[0].n === 0, 'doc journal lines removed');

    // Budgets + contacts only.
    await seed();
    await query("select public.clear_finance_data(array['budgets','contacts'],null)");
    check((await query("select count(*) n from fin_budgets"))[0].n === 0, 'budgets cleared');
    check((await query("select count(*) n from fin_contacts"))[0].n === 0, 'contacts cleared');
    check((await query("select count(*) n from fin_documents"))[0].n === 2, 'documents kept');
    check((await query("select count(*) n from fin_accounts"))[0].n === 2, 'accounts kept');

    // Full wipe incl. accounts + migration.
    await seed();
    await query("select public.clear_finance_data(array['journals','documents','budgets','recurring','migration','contacts','items','accounts'],null)");
    check((await query("select count(*) n from fin_accounts"))[0].n === 0, 'accounts cleared');
    check((await query("select count(*) n from fin_document_import_batches"))[0].n === 0, 'migration cleared');
    check((await query("select count(*) n from fin_documents"))[0].n === 0, 'all documents cleared');
    check((await query("select count(*) n from fin_activity where ref='DATA-RESET'"))[0].n === 4, 'every wipe recorded in activity');

    console.log(`PASS: ${checks} finance data reset checks. Scratch PGlite only.`);
    await db.close();
    process.exit(0);
  } catch (err) {
    console.error('FAIL:', err.message);
    process.exit(1);
  }
})();
