create table if not exists public.fin_document_import_batches (
 id uuid primary key, source_book text not null, cutoff date not null, records jsonb not null, result jsonb not null,
 created_by text not null references public.profiles(id), created_at timestamptz not null default now()
);
create table if not exists public.fin_document_import_refs (
 source_book text not null, kind text not null, source_key text not null, document_id text not null unique references public.fin_documents(id),
 batch_id uuid not null references public.fin_document_import_batches(id), primary key(source_book,kind,source_key)
);
create table if not exists public.fin_document_allocations (
 id text primary key, settlement_id text not null references public.fin_documents(id), target_id text not null references public.fin_documents(id),
 amount numeric not null check(amount>0), wht numeric not null default 0 check(wht>=0 and wht<=amount),
 kind text not null check(kind in ('cash','credit')), applied_on date not null, created_at timestamptz not null default now()
);
do $$ declare t text;begin foreach t in array array['fin_document_import_batches','fin_document_import_refs','fin_document_allocations'] loop
 execute format('alter table public.%I enable row level security',t);
 execute format('revoke all on public.%I from public,anon,authenticated',t);
 execute format('grant select on public.%I to authenticated',t);
 execute format('drop policy if exists finance_read on public.%I',t);
 execute format('create policy finance_read on public.%I for select to authenticated using(public.current_role() in (''finance'',''admin''))',t);
end loop;end $$;

create or replace function public.fin_migration_money(p_value text,p_signed boolean default false)
returns numeric language plpgsql immutable set search_path='' as $$
declare n numeric;
begin
 if p_value is null or p_value !~ '^-?\d+(\.\d{1,2})?$' then raise exception 'A valid two-decimal amount is required';end if;
 n:=p_value::numeric;if abs(n)>1000000000000 or (n<0 and not p_signed) then raise exception 'Amount outside allowed range';end if;return n;
end $$;
create or replace function public.fin_migration_account(p_id text,p_types text[] default null)
returns text language plpgsql stable set search_path='' as $$
begin
 if not exists(select 1 from public.fin_accounts where id=p_id and (p_types is null or type=any(p_types))) then raise exception 'Missing or incompatible account: %',p_id;end if;return p_id;
end $$;
create or replace function public.fin_migration_detail_account(p_id text)
returns text language sql stable set search_path='' as $$
 select public.fin_migration_account(p_id,array['Cash','Bank','Other Current Asset','Fixed Asset','Other Current Liability','Long Term Liability','Equity','Income','Other Income','Cost of Goods Sold','Expense','Other Expense'])
$$;
create or replace function public.fin_migration_line(p_account text,p_amount numeric,p_debit boolean,p_contact text,p_site text,p_memo text)
returns jsonb language sql immutable set search_path='' as $$
 select jsonb_build_object('accountId',p_account,'dr',case when (p_debit and p_amount>=0) or (not p_debit and p_amount<0) then abs(p_amount) else 0 end,'cr',case when (not p_debit and p_amount>=0) or (p_debit and p_amount<0) then abs(p_amount) else 0 end,'contactId',p_contact,'siteId',p_site,'memo',p_memo)
$$;
create or replace function public.fin_migration_target(p_kind text,p_no text,p_docs jsonb)
returns jsonb language plpgsql set search_path='' as $$
declare d public.fin_documents%rowtype; result jsonb; control_id text; control_total numeric; count_accounts integer; key text:=p_kind||':'||p_no;
begin
 result:=p_docs->key;if result is not null then return result;end if;
 select * into d from public.fin_documents where kind=p_kind and no=p_no and status in ('issued','part_paid','paid');
 if not found then raise exception 'No posted % with reference %; import it first or include it in this batch',p_kind,p_no;end if;
 if d.payload is not null and jsonb_typeof(d.payload)<>'object' then raise exception 'Target document metadata needs review';end if;
 select count(distinct l.account_id),min(l.account_id),sum(case when p_kind='invoice' then l.debit-l.credit else l.credit-l.debit end) into count_accounts,control_id,control_total from public.fin_journal_entries e join public.fin_journal_lines l on l.entry_id=e.id join public.fin_accounts a on a.id=l.account_id where e.source_id=d.id and e.status='published' and a.type=case when p_kind='invoice' then 'Accounts Receivable' else 'Accounts Payable' end;
 if count_accounts<>1 or control_total is distinct from d.total then raise exception 'Target % needs one unambiguous posted AR/AP control account matching its total',p_no;end if;
 return jsonb_build_object('id',d.id,'kind',d.kind,'no',d.no,'date',d.date,'contactId',d.contact_id,'siteId',d.site_id,'controlAccountId',control_id,'total',d.total,'paid',d.paid,'credits',coalesce((d.payload->>'creditsApplied')::numeric,0));
end $$;

create or replace function public.fin_prepare_document_migration(p_batch uuid,p_book text,p_cutoff date,p_records jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare r jsonb; l jsonb; a jsonb; d jsonb; target jsonb; target_key text; targets jsonb:='{}'; states jsonb:='{}'; state jsonb; plans jsonb:='[]'; checks jsonb:='[]'; keys jsonb:='{}';
 k text; doc_id text; external_key text; control_id text; contact_id text; site_id text; target_kind text; lines jsonb; links jsonb; total numeric; subtotal numeric; vat numeric; discount numeric; adjustment numeric; amount numeric; withholding numeric; settled numeric; tax_id text; debit_side boolean; credit_doc boolean; seen jsonb; paid numeric; credits numeric; bal numeric; idx integer:=0; cash_total numeric; wht_total numeric; application_date date;
begin
 perform public.fin_require_role();
 if p_batch is null or p_cutoff is null or coalesce(p_book,'') !~ '^[a-zA-Z0-9][a-zA-Z0-9._-]{2,79}$' then raise exception 'Stable batch ID, source-book identifier and cutover/as-of date required';end if;
 if jsonb_typeof(p_records) is distinct from 'array' or jsonb_array_length(p_records) not between 1 and 500 or octet_length(p_records::text)>10485760 then raise exception 'Use 1 to 500 documents and at most 10 MB per atomic batch';end if;
 for r in select * from jsonb_array_elements(p_records) loop
  k:=r->>'kind';external_key:=coalesce(nullif(r->>'sourceKey',''),r->>'no');
  if coalesce(k,'') not in ('invoice','bill','receipt','payment','credit_note','vendor_credit') or coalesce(trim(r->>'no'),'')='' or coalesce(r->>'date','') !~ '^\d{4}-\d{2}-\d{2}$' then raise exception 'Document type, original reference and ISO date required';end if;
  if (r->>'date')::date>p_cutoff then raise exception '% is after the selected as-of date',r->>'no';end if;
  if coalesce(r->>'currency','NGN')<>'NGN' then raise exception 'Only NGN records are supported; no FX conversion is inferred';end if;
  if coalesce(r->>'action','new') not in ('new','check') or (r->>'action'='check' and k not in ('invoice','bill')) then raise exception 'Only invoices/bills support verify-existing mode';end if;
  if keys?(k||':'||(r->>'no')) then raise exception 'Duplicate document reference in batch: %',r->>'no';end if;
  if keys?('source:'||k||':'||external_key) then raise exception 'Duplicate external document ID in batch';end if;
  keys:=keys||jsonb_build_object(k||':'||(r->>'no'),true,'source:'||k||':'||external_key,true);
  if coalesce(r->>'action','new')='new' and (exists(select 1 from public.fin_document_import_refs where source_book=p_book and kind=k and source_key=coalesce(nullif(r->>'sourceKey',''),r->>'no')) or exists(select 1 from public.fin_documents where kind=k and no=r->>'no')) then raise exception 'Document % already exists, including historical/void records; use verify-existing mode for balances',r->>'no';end if;
  if coalesce(r->>'action','new')='new' and public.fin_section_locked_until(public.fin_source_section(k)) is not null and (r->>'date')::date<=public.fin_section_locked_until(public.fin_source_section(k)) then raise exception '% is in a locked accounting section',r->>'no';end if;
  contact_id:=r->>'contactId';site_id:=nullif(r->>'siteId','');
  if not exists(select 1 from public.fin_contacts where id=contact_id and type in ('both',case when k in ('invoice','receipt','credit_note') then 'customer' else 'vendor' end)) then raise exception '%: customer/vendor missing or incompatible',r->>'no';end if;
  if site_id is not null and not exists(select 1 from public.sites where id=site_id) then raise exception 'Unknown facility';end if;
 end loop;
 for r in select x from jsonb_array_elements(p_records) x order by case when x->>'kind' in ('invoice','bill') then 0 else 1 end loop
  idx:=idx+1;k:=r->>'kind';credit_doc:=k in ('credit_note','vendor_credit');debit_side:=k in ('bill','credit_note');contact_id:=r->>'contactId';site_id:=nullif(r->>'siteId','');
  total:=public.fin_migration_money(r->>'total');if total<=0 then raise exception '% needs a positive total',r->>'no';end if;
  doc_id:='doc_mig_'||p_batch::text||'_'||idx;lines:='[]';links:='[]';
  if r->>'action'='check' then
   d:=public.fin_migration_target(k,r->>'no',targets);
   if exists(select 1 from public.fin_document_allocations where target_id=d->>'id' and applied_on>p_cutoff) then raise exception 'Existing document has allocations after this as-of date; use a current snapshot or reviewed historical migration';end if;
   if d->>'contactId' is distinct from contact_id or (d->>'total')::numeric<>total or d->>'date'<>r->>'date' or nullif(d->>'siteId','') is distinct from site_id then raise exception 'Existing document facts differ for %',r->>'no';end if;
  elsif k in ('invoice','bill','credit_note','vendor_credit') then
   control_id:=public.fin_migration_account(r->>'controlAccountId',array[case when k in ('invoice','credit_note') then 'Accounts Receivable' else 'Accounts Payable' end]);
   subtotal:=0;vat:=public.fin_migration_money(coalesce(r->>'vat','0'));discount:=public.fin_migration_money(coalesce(r->>'discount','0'));adjustment:=public.fin_migration_money(coalesce(r->>'adjustment','0'),true);
   if jsonb_typeof(r->'lines') is distinct from 'array' or jsonb_array_length(r->'lines') not between 1 and 500 then raise exception '% needs 1 to 500 net line amounts',r->>'no';end if;
   for l in select * from jsonb_array_elements(r->'lines') loop
    amount:=public.fin_migration_money(l->>'amount');subtotal:=subtotal+amount;
    perform public.fin_migration_detail_account(l->>'accountId');
    if amount>0 then lines:=lines||jsonb_build_array(public.fin_migration_line(l->>'accountId',amount,debit_side,contact_id,site_id,l->>'memo'));end if;
   end loop;
   if subtotal-discount+vat+adjustment<>total then raise exception '% total does not match net lines minus discount plus VAT/adjustment',r->>'no';end if;
   if discount>0 then lines:=lines||jsonb_build_array(public.fin_migration_line(public.fin_migration_detail_account(r->>'discountAccountId'),discount,not debit_side,contact_id,site_id,'Document discount'));end if;
   if adjustment<>0 then lines:=lines||jsonb_build_array(public.fin_migration_line(public.fin_migration_detail_account(r->>'adjustmentAccountId'),adjustment,debit_side,contact_id,site_id,'Document adjustment'));end if;
   if vat>0 then
    tax_id:=public.fin_migration_account(r->>'taxAccountId',array[case when k in ('invoice','credit_note') then 'Other Current Liability' else 'Other Current Asset' end]);
    lines:=lines||jsonb_build_array(public.fin_migration_line(tax_id,vat,debit_side,contact_id,site_id,'VAT'));
   end if;
   lines:=lines||jsonb_build_array(public.fin_migration_line(control_id,total,not debit_side,contact_id,site_id,'AR/AP control'));
   d:=jsonb_build_object('id',doc_id,'kind',k,'no',r->>'no','date',r->>'date','contactId',contact_id,'siteId',site_id,'controlAccountId',control_id,'total',total,'paid',0,'credits',0);
  else
   perform public.fin_migration_account(r->>'bankAccountId',array['Cash','Bank']);
   d:=jsonb_build_object('id',doc_id,'kind',k,'no',r->>'no','date',r->>'date','contactId',contact_id,'siteId',site_id,'total',total,'paid',total,'credits',0);
  end if;
  if k in ('invoice','bill') then
   targets:=targets||jsonb_build_object(k||':'||(r->>'no'),d);
   if not states?(d->>'id') then states:=states||jsonb_build_object(d->>'id',d);end if;
   checks:=checks||jsonb_build_array(jsonb_build_object('id',d->>'id','no',r->>'no','paid',public.fin_migration_money(r->>'expectedPaid'),'credits',public.fin_migration_money(r->>'expectedCredits'),'balance',public.fin_migration_money(r->>'expectedBalance')));
  else
   if jsonb_typeof(r->'allocations') is distinct from 'array' or jsonb_array_length(r->'allocations')>500 or (not credit_doc and jsonb_array_length(r->'allocations')=0) then raise exception '% needs explicit invoice/bill allocations',r->>'no';end if;
   settled:=0;wht_total:=0;seen:='{}';target_kind:=case when k in ('receipt','credit_note') then 'invoice' else 'bill' end;
   for a in select * from jsonb_array_elements(r->'allocations') loop
    target:=public.fin_migration_target(target_kind,a->>'targetNo',targets);
    if target->>'contactId' is distinct from contact_id then raise exception 'Allocation customer/vendor mismatch for %',r->>'no';end if;
    if site_id is not null and nullif(target->>'siteId','') is distinct from site_id then raise exception 'Allocation facility mismatch';end if;
    if credit_doc and (target->>'controlAccountId' is distinct from control_id or nullif(target->>'siteId','') is distinct from site_id) then raise exception 'Credits must use the target control account and facility';end if;
    if exists(select 1 from public.fin_document_allocations where target_id=target->>'id' and applied_on>p_cutoff) then raise exception 'Linked document has allocations after this as-of date; use a current snapshot or reviewed historical migration';end if;
    application_date:=coalesce(nullif(a->>'date','')::date,(r->>'date')::date);
    if application_date<greatest((r->>'date')::date,(target->>'date')::date) or application_date>p_cutoff then raise exception 'Allocation date must be on/after both documents and no later than as-of date';end if;
    amount:=public.fin_migration_money(a->>'amount');withholding:=public.fin_migration_money(coalesce(a->>'wht','0'));
    if amount<=0 or withholding>amount or (credit_doc and withholding<>0) then raise exception 'Invalid allocation/WHT amount';end if;
    state:=coalesce(states->(target->>'id'),target);
    paid:=coalesce((state->>'paid')::numeric,0);credits:=coalesce((state->>'credits')::numeric,0);
    if paid+credits+amount>(target->>'total')::numeric then raise exception 'Allocation exceeds open balance of %',a->>'targetNo';end if;
    if credit_doc then credits:=credits+amount;else paid:=paid+amount;end if;
    states:=states||jsonb_build_object(target->>'id',state||jsonb_build_object('paid',paid,'credits',credits));
    links:=links||jsonb_build_array(jsonb_build_object('targetId',target->>'id','amount',amount,'wht',withholding,'kind',case when credit_doc then 'credit' else 'cash' end,'date',application_date));
    settled:=settled+amount;wht_total:=wht_total+withholding;
    if not credit_doc then
     lines:=lines||jsonb_build_array(public.fin_migration_line(target->>'controlAccountId',amount,k='payment',contact_id,nullif(target->>'siteId',''),'Invoice/bill settlement'));
     cash_total:=amount-withholding;
     if cash_total>0 then lines:=lines||jsonb_build_array(public.fin_migration_line(r->>'bankAccountId',cash_total,k='receipt',contact_id,nullif(target->>'siteId',''),'Cash movement'));end if;
     if withholding>0 then
      tax_id:=public.fin_migration_account(r->>'whtAccountId',array[case when k='receipt' then 'Other Current Asset' else 'Other Current Liability' end]);
      lines:=lines||jsonb_build_array(public.fin_migration_line(tax_id,withholding,k='receipt',contact_id,nullif(target->>'siteId',''),'Withholding tax'));
     end if;
    end if;
   end loop;
   if credit_doc then
    if settled>total or settled<>public.fin_migration_money(r->>'expectedApplied') then raise exception '% credit applications do not reconcile to source applied amount',r->>'no';end if;
   elsif settled<>total or wht_total<>public.fin_migration_money(coalesce(r->>'wht','0')) then raise exception '% allocations/WHT do not reconcile to source payment total',r->>'no';end if;
   if not credit_doc and r->>'netCash' is not null and public.fin_migration_money(r->>'netCash')<>total-wht_total then raise exception '% source net cash plus WHT differs from gross settlement',r->>'no';end if;
  end if;
  if r->>'action' is distinct from 'check' then
   if nullif(r->>'dueDate','') is not null and ((r->>'dueDate') !~ '^\d{4}-\d{2}-\d{2}$' or (r->>'dueDate')::date<(r->>'date')::date) then raise exception 'Invalid due date';end if;
   plans:=plans||jsonb_build_array(jsonb_build_object('document',d,'source',r,'lines',lines,'links',links,'applied',case when credit_doc then settled else 0 end));
  end if;
 end loop;
 for a in select * from jsonb_array_elements(checks) loop
  state:=states->(a->>'id');paid:=(state->>'paid')::numeric;credits:=(state->>'credits')::numeric;bal:=(state->>'total')::numeric-paid-credits;
  if paid<>(a->>'paid')::numeric or credits<>(a->>'credits')::numeric or bal<>(a->>'balance')::numeric then raise exception '% source closing figures do not reconcile: computed paid %, credits %, balance %',a->>'no',paid,credits,bal;end if;
 end loop;
 return jsonb_build_object('documents',plans,'states',states,'checks',checks,'sourceBook',p_book,'cutoff',p_cutoff,'batchId',p_batch);
end $$;

create or replace function public.fin_execute_document_plan(p_plan jsonb,p_records jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare item jsonb; d jsonb; r jsonb; a jsonb; s jsonb; p jsonb; doc_id text; actor text; batch_id uuid:=(p_plan->>'batchId')::uuid; n integer:=0; result jsonb;
begin
 actor:=public.current_profile_id();
 result:=jsonb_build_object('batchId',batch_id,'documents',jsonb_array_length(p_plan->'documents'),'checked',jsonb_array_length(p_plan->'checks'));
 insert into public.fin_document_import_batches(id,source_book,cutoff,records,result,created_by) values(batch_id,p_plan->>'sourceBook',(p_plan->>'cutoff')::date,p_records,result,actor);
 for item in select * from jsonb_array_elements(p_plan->'documents') loop
  d:=item->'document';r:=item->'source';
  p:=jsonb_build_object('lines',coalesce(r->'lines','[]'),'vat',coalesce(r->'vat','0'::jsonb),'discount',coalesce(r->'discount','0'::jsonb),'adjustment',coalesce(r->'adjustment','0'::jsonb),'memo',r->>'memo','allocations',coalesce(r->'allocations','[]'::jsonb),'method',r->>'method','linkedDocId',case when jsonb_array_length(item->'links')=1 then item->'links'->0->>'targetId' else null end,'taxAccountId',r->>'taxAccountId','whtAccountId',r->>'whtAccountId','bankAccountId',r->>'bankAccountId','wht',coalesce(r->'wht','0'::jsonb),'arAccountId',case when d->>'kind' in ('invoice','credit_note') then d->>'controlAccountId' else null end,'apAccountId',case when d->>'kind' in ('bill','vendor_credit') then d->>'controlAccountId' else null end,'applied',item->'applied','unapplied',case when d->>'kind' in ('credit_note','vendor_credit') then (d->>'total')::numeric-(item->>'applied')::numeric else 0 end,'migration',jsonb_build_object('batchId',batch_id,'sourceBook',p_plan->>'sourceBook','sourceKey',coalesce(nullif(r->>'sourceKey',''),d->>'no'),'original',r));
  insert into public.fin_documents(id,kind,no,date,status,contact_id,site_id,total,paid,due_date,payload,created_by)
  values(d->>'id',d->>'kind',d->>'no',(d->>'date')::date,case when d->>'kind' in ('receipt','payment') then 'paid' else 'issued' end,d->>'contactId',nullif(d->>'siteId',''),(d->>'total')::numeric,case when d->>'kind' in ('receipt','payment') then (d->>'total')::numeric else 0 end,nullif(r->>'dueDate','')::date,p,(select name from public.profiles where id=actor));
  perform public.post_journal('ZM-'||(d->>'id'),d->>'kind',d->>'id',(d->>'date')::date,d->>'no',r->>'memo','published',item->'lines',nullif(d->>'siteId',''));
  insert into public.fin_document_import_refs(source_book,kind,source_key,document_id,batch_id) values(p_plan->>'sourceBook',d->>'kind',coalesce(nullif(r->>'sourceKey',''),d->>'no'),d->>'id',batch_id);
  for a in select * from jsonb_array_elements(item->'links') loop
   insert into public.fin_document_allocations(id,settlement_id,target_id,amount,wht,kind,applied_on) values('alloc_'||gen_random_uuid()::text,d->>'id',a->>'targetId',(a->>'amount')::numeric,(a->>'wht')::numeric,a->>'kind',(a->>'date')::date);
  end loop;
 end loop;
 for doc_id,s in select key,value from jsonb_each(p_plan->'states') loop
  update public.fin_documents set paid=(s->>'paid')::numeric,payload=payload||jsonb_build_object('creditsApplied',(s->>'credits')::numeric),status=case when (s->>'paid')::numeric+(s->>'credits')::numeric=(s->>'total')::numeric then 'paid' when (s->>'paid')::numeric+(s->>'credits')::numeric>0 then 'part_paid' else 'issued' end where id=doc_id;
 end loop;
 insert into public.fin_activity(actor,action,ref) select name,'Committed document migration: '||(p_plan->>'sourceBook')||' ('||jsonb_array_length(p_plan->'documents')||' documents)',batch_id::text from public.profiles where id=actor;
 return result;
end $$;

create or replace function public.preview_fin_document_migration(p_batch uuid,p_book text,p_cutoff date,p_records jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
begin return public.fin_prepare_document_migration(p_batch,p_book,p_cutoff,p_records);end $$;
create or replace function public.commit_fin_document_migration(p_batch uuid,p_book text,p_cutoff date,p_records jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare existing public.fin_document_import_batches%rowtype;plan jsonb;
begin
 perform public.fin_require_role();perform pg_advisory_xact_lock_shared(726302);perform pg_advisory_xact_lock(726306);
 select * into existing from public.fin_document_import_batches where id=p_batch;
 if found then if existing.records is distinct from p_records or existing.source_book is distinct from p_book or existing.cutoff is distinct from p_cutoff then raise exception 'Batch ID already committed with different data';end if;return existing.result;end if;
 lock table public.fin_documents in share row exclusive mode;
 lock table public.fin_accounts,public.fin_contacts,public.sites in share mode;
 plan:=public.fin_prepare_document_migration(p_batch,p_book,p_cutoff,p_records);
 return public.fin_execute_document_plan(plan,p_records);
end $$;

create or replace function public.record_fin_linked_document(p_request uuid,p_record jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
begin
 perform public.fin_require_role();
 if coalesce(p_record->>'kind','') not in ('receipt','payment','credit_note','vendor_credit') then raise exception 'Only linked settlements/credits use this RPC';end if;
 return public.commit_fin_document_migration(p_request,'manual-entry',(p_record->>'date')::date,jsonb_build_array(p_record));
end $$;
revoke all on function public.record_fin_linked_document(uuid,jsonb) from public,anon;
grant execute on function public.record_fin_linked_document(uuid,jsonb) to authenticated;

create or replace function public.guard_fin_migrated_document()
returns trigger language plpgsql set search_path='' as $$
begin
 if current_user in ('authenticated','anon') and (old.payload?'migration' or exists(select 1 from public.fin_document_allocations where target_id=old.id or settlement_id=old.id)) and (new.paid is distinct from old.paid or new.status is distinct from old.status or new.payload->'creditsApplied' is distinct from old.payload->'creditsApplied') then raise exception 'Use the atomic linked-document RPC for settlement state changes';end if;
 if new.status='void' and old.status<>'void' and exists(select 1 from public.fin_document_allocations where target_id=old.id or settlement_id=old.id) then raise exception 'Linked settlement history must be reversed through a controlled correction, not ordinary void';end if;
 if old.payload?'migration' and (new.payload->'migration' is distinct from old.payload->'migration' or (new.payload-array['creditsApplied','memo','attachments','notes']) is distinct from (old.payload-array['creditsApplied','memo','attachments','notes'])) then raise exception 'Imported financial/source details are immutable';end if;
 return new;
end $$;
drop trigger if exists migrated_document_guard on public.fin_documents;
create trigger migrated_document_guard before update on public.fin_documents for each row execute function public.guard_fin_migrated_document();

create or replace function public.guard_fin_migrated_journal()
returns trigger language plpgsql set search_path='' as $$
begin
 if tg_op='DELETE' or (new.status='void' and old.status<>'void') then
  if exists(select 1 from public.fin_document_allocations where settlement_id=old.source_id or target_id=old.source_id) or (exists(select 1 from public.fin_document_import_refs where document_id=old.source_id) and (tg_op='DELETE' or exists(select 1 from public.fin_documents where id=old.source_id and status<>'void'))) then raise exception 'Retain linked financial history; document and settlement corrections cannot be made by voiding/deleting its journal alone';end if;
 end if;
 if tg_op='DELETE' then return old;end if;return new;
end $$;
drop trigger if exists migrated_journal_guard on public.fin_journal_entries;
create trigger migrated_journal_guard before update of status or delete on public.fin_journal_entries for each row execute function public.guard_fin_migrated_journal();

revoke all on function public.fin_migration_money(text,boolean),public.fin_migration_account(text,text[]),public.fin_migration_detail_account(text),public.fin_migration_line(text,numeric,boolean,text,text,text),public.fin_migration_target(text,text,jsonb),public.fin_prepare_document_migration(uuid,text,date,jsonb),public.fin_execute_document_plan(jsonb,jsonb) from public,anon,authenticated;
revoke all on function public.preview_fin_document_migration(uuid,text,date,jsonb),public.commit_fin_document_migration(uuid,text,date,jsonb) from public,anon;
grant execute on function public.preview_fin_document_migration(uuid,text,date,jsonb),public.commit_fin_document_migration(uuid,text,date,jsonb) to authenticated;
