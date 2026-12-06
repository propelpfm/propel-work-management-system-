const assert=require('node:assert/strict');const fs=require('node:fs');const path=require('node:path');const {PGlite}=require('@electric-sql/pglite');
(async()=>{const db=new PGlite();let checks=0;const q=async(sql,args=[]) => (await db.query(sql,args)).rows;const check=(v,m)=>{assert.ok(v,m);checks++;};const sql=n=>fs.readFileSync(path.join(__dirname,'../supabase/migrations',n),'utf8');
try{
 await db.exec(`create role anon;create role authenticated;
 create function public.current_role() returns text language sql as $$select coalesce(nullif(current_setting('app.role',true),''),'finance')$$;
 create function public.current_profile_id() returns text language sql as $$select 'finance1'$$;
 create table profiles(id text primary key,name text);insert into profiles values('finance1','Finance');
 create table sites(id text primary key,name text);insert into sites values('OSD','OSD');
 create table fin_contacts(id text primary key,name text,type text);insert into fin_contacts values('v','Vendor','vendor'),('c','Customer','customer'),('v2','Other vendor','vendor');
 create table fin_accounts(id text primary key,code text,name text,type text);insert into fin_accounts values('bank','0010','Bank','Bank'),('expense','6000','Expenses','Expense'),('income','4000','Income','Income'),('ar','1200','AR','Accounts Receivable'),('ap','2000','AP','Accounts Payable'),('wht_r','1320','WHT asset','Other Current Asset'),('wht_p','2110','WHT payable','Other Current Liability'),('vat_r','1330','Input VAT','Other Current Asset'),('vat_p','2100','Output VAT','Other Current Liability');
 create table fin_documents(id text primary key,kind text,no text,date date,status text,contact_id text,site_id text,project_id text,total numeric,paid numeric,due_date date,payload jsonb default '{}',created_by text);
 create table requests(status text,paid_at timestamptz,recon_status text);create table reconciliation_entries(state text);
 create table fin_journal_entries(id text primary key,no text,source text,source_id text,date date,ref text,notes text,status text,created_by text,reversal_of text,publish_on date);
 create table fin_journal_lines(entry_id text references fin_journal_entries(id),account_id text references fin_accounts(id),debit numeric,credit numeric,memo text,contact_id text references fin_contacts(id),site_id text references sites(id));
 create table fin_activity(actor text,action text,ref text);`);
 const integrity=sql('20261113000000_fin_integrity.sql');await db.exec(integrity.slice(integrity.indexOf('create or replace function public.fin_require_role()'),integrity.indexOf('-- ── 7.')));
 await db.exec(sql('20261201000000_sectional_accounting_locks.sql'));
 const migration=sql('20261203000000_linked_document_migration.sql');await db.exec(migration);await db.exec(migration);const periods=sql('20261204000000_settlement_period_controls.sql');await db.exec(periods);await db.exec(periods);
 const base={date:'2000-11-01',siteId:'OSD',currency:'NGN',vat:0,discount:0,adjustment:0};
 const records=[
 {...base,kind:'bill',no:'B-001',sourceKey:'001234',contactId:'v',controlAccountId:'ap',total:100000,lines:[{accountId:'expense',amount:100000,memo:'HVAC contract'}],expectedPaid:60000,expectedCredits:10000,expectedBalance:30000},
 {...base,kind:'invoice',no:'I-001',contactId:'c',controlAccountId:'ar',total:100000,lines:[{accountId:'income',amount:100000}],expectedPaid:40000,expectedCredits:0,expectedBalance:60000},
 {...base,kind:'vendor_credit',no:'VC-001',contactId:'v',controlAccountId:'ap',total:10000,lines:[{accountId:'expense',amount:10000}],expectedApplied:10000,allocations:[{targetNo:'B-001',amount:10000}]},
 {...base,kind:'payment',no:'P-001',contactId:'v',total:60000,wht:3000,bankAccountId:'bank',whtAccountId:'wht_p',allocations:[{targetNo:'B-001',amount:60000,wht:3000}]},
 {...base,kind:'receipt',no:'R-001',contactId:'c',total:40000,wht:2000,bankAccountId:'bank',whtAccountId:'wht_r',allocations:[{targetNo:'I-001',amount:40000,wht:2000}]},
 ];
 const batch='00000000-0000-4000-8000-000000000001',args=[batch,'zoho-company','2000-11-30',JSON.stringify(records)];
 const preview=async(a=args)=>(await q('select preview_fin_document_migration($1,$2,$3,$4) plan',a))[0].plan;
 const commit=async(a=args)=>(await q('select commit_fin_document_migration($1,$2,$3,$4) result',a))[0].result;
 const reject=async(work,re)=>{await assert.rejects(work,re);checks++;};
 const plan=await preview();check(plan.documents.length===5,'All document relationships planned');
 check(Number((await q('select count(*) n from fin_documents'))[0].n)===0,'Preview makes no business writes');
 check(Number((await q('select count(*) n from fin_activity'))[0].n)===0,'Preview makes no audit writes');
 const result=await commit();check(result.documents===5,'Atomic batch committed');
 const bill=(await q("select * from fin_documents where no='B-001'"))[0];check(bill.paid==='60000'&&bill.payload.creditsApplied===10000&&bill.status==='part_paid','Bill retains full amount with linked partial payment/credit');
 check(bill.total==='100000','Original billed amount never reduced');
 const cash=await q("select debit,credit from fin_journal_lines where account_id='bank' order by debit");check(cash.some(l=>l.credit==='57000')&&cash.some(l=>l.debit==='38000'),'Cash uses net amounts, not gross settlement');
 check((await q("select credit from fin_journal_lines where account_id='wht_p'"))[0].credit==='3000','Vendor WHT liability posted');
 check((await q("select debit from fin_journal_lines where account_id='wht_r'"))[0].debit==='2000','Customer WHT receivable posted');
 check(Number((await q('select count(*) n from fin_document_allocations'))[0].n)===3,'Allocation history stored');
 check((await q("select source_key from fin_document_import_refs where kind='bill'"))[0].source_key==='001234','Source ID leading zeroes retained');
 check((await q('select count(*) n from (select entry_id from fin_journal_lines group by entry_id having sum(debit)<>sum(credit)) bad'))[0].n===0,'All journals balance');
 assert.deepEqual(await commit(),result);checks++;check(Number((await q('select count(*) n from fin_documents'))[0].n)===5,'Lost-response retry creates no duplicates');
 await reject(()=>commit([batch,'zoho-company','2000-11-30',JSON.stringify(records.slice(0,1))]),/different data/);
 await reject(()=>preview(['00000000-0000-4000-8000-000000000002','zoho-company','2000-11-30',JSON.stringify(records)]),/already exists/);
 const invalid=structuredClone(records);invalid[0].no='B-BAD';invalid[0].sourceKey='bad-source';invalid[0].expectedBalance=29999;invalid[2].no='VC-BAD';invalid[2].allocations[0].targetNo='B-BAD';invalid[3].no='P-BAD';invalid[3].allocations[0].targetNo='B-BAD';invalid.splice(1,1);invalid.pop();
 await reject(()=>commit(['00000000-0000-4000-8000-000000000003','zoho-company','2000-11-30',JSON.stringify(invalid)]),/do not reconcile/);
 check(Number((await q('select count(*) n from fin_documents'))[0].n)===5,'Invalid batch leaves no documents or payments');
 const mismatched={...records[3],no:'P-MISMATCH',contactId:'v2'};await reject(()=>preview(['00000000-0000-4000-8000-000000000004','zoho-company','2000-11-30',JSON.stringify([mismatched])]),/mismatch/);
 const excess={...records[3],no:'P-OVER',total:40000,wht:0,allocations:[{targetNo:'B-001',amount:40000}]};await reject(()=>preview(['00000000-0000-4000-8000-000000000005','zoho-company','2000-11-30',JSON.stringify([excess])]),/exceeds/);
 await db.exec("select set_fin_section_lock('purchases','2000-11-30',true,'November closed')");await reject(()=>preview(['00000000-0000-4000-8000-000000000006','zoho-company','2000-11-30',JSON.stringify([{...records[3],no:'P-LOCK'}])]),/locked/);await db.exec("select set_fin_section_lock('purchases','2000-11-30',false,'Reviewed reopen')");
 await reject(()=>q("update fin_documents set status='void' where no='P-001'"),/Linked settlement/);
 await reject(()=>q("update fin_documents set payload=payload||'{\"vat\":999}' where no='B-001'"),/immutable/);
 await reject(()=>q("update fin_journal_entries set status='void' where source_id=(select id from fin_documents where no='P-001')"),/Retain linked/);
 await db.exec("select set_fin_section_lock('all','2000-11-30',true,'November closed')");
 const followup={...records[3],no:'P-FINAL',date:'2000-12-15',total:30000,wht:1500,netCash:28500,allocations:[{targetNo:'B-001',amount:30000,wht:1500}]};
 const followId='00000000-0000-4000-8000-000000000020';
 await q('select record_fin_linked_document($1,$2)',[followId,JSON.stringify(followup)]);
 check((await q("select status from fin_documents where no='B-001'"))[0].status==='paid','New-period payment settles a closed-period bill without rewriting original posting');
 check((await q("select date::text from fin_journal_entries where source_id=(select id from fin_documents where no='B-001')"))[0].date==='2000-11-01','Original journal date retained');
 await q('select record_fin_linked_document($1,$2)',[followId,JSON.stringify(followup)]);
 check(Number((await q("select count(*) n from fin_documents where no='P-FINAL'"))[0].n)===1,'Ordinary payment retry is idempotent');
 await reject(()=>q("update fin_documents set total=99999 where no='B-001'"),/locked|immutable/);
 await reject(()=>q("update fin_journal_lines set credit=99999 where entry_id=(select id from fin_journal_entries where source_id=(select id from fin_documents where no='B-001'))"),/locked/);
 await reject(()=>q('select record_fin_linked_document($1,$2)',['00000000-0000-4000-8000-000000000021',JSON.stringify({...followup,no:'P-CLOSED',date:'2000-11-15'})]),/locked/);
 await reject(()=>preview(['00000000-0000-4000-8000-000000000022','zoho-company','2000-11-30',JSON.stringify([{...records[0],action:'check'}])]),/after this as-of date/);
 await preview(['00000000-0000-4000-8000-000000000023','zoho-company','2000-12-31',JSON.stringify([{...records[0],action:'check',expectedPaid:90000,expectedBalance:0}])]);check(true,'Current closing check can read a closed original period');
 await db.exec("select set_fin_section_lock('all','2000-11-30',false,'Historical test fixture review')");
 const split=[{...records[0],no:'B-002',sourceKey:'bill-two',total:50000,lines:[{accountId:'expense',amount:50000},{accountId:'expense',amount:0,memo:'Free inspection'}],vat:2500,taxAccountId:'vat_r',discount:5000,discountAccountId:'expense',adjustment:2500,adjustmentAccountId:'expense',expectedPaid:20000,expectedCredits:5000,expectedBalance:25000},{...records[0],no:'B-003',sourceKey:'bill-three',total:40000,lines:[{accountId:'expense',amount:40000}],expectedPaid:30000,expectedCredits:0,expectedBalance:10000},{...records[2],no:'VC-002',total:10000,expectedApplied:5000,allocations:[{targetNo:'B-002',amount:5000}]},{...records[3],no:'P-002',total:50000,wht:2500,netCash:47500,allocations:[{targetNo:'B-002',amount:20000,wht:1000},{targetNo:'B-003',amount:30000,wht:1500}]}];
 await commit(['00000000-0000-4000-8000-000000000024','zoho-company','2000-11-30',JSON.stringify(split)]);
 check((await q("select payload->>'unapplied' balance from fin_documents where no='VC-002'"))[0].balance==='5000','Unapplied credit retained, not incorrectly consumed');
 check((await q("select paid from fin_documents where no='B-003'"))[0].paid==='30000','One payment allocated across multiple bills');
 check((await q("select count(*) n from fin_document_allocations where settlement_id=(select id from fin_documents where no='P-002')"))[0].n===2,'Split WHT allocations retained');
 check((await q("select jsonb_array_length(payload->'lines') n from fin_documents where no='B-002'"))[0].n===2,'Zero-value evidence line retained without a spurious journal line');
 await reject(()=>preview(['00000000-0000-4000-8000-000000000025','zoho-company','2000-11-30',JSON.stringify([{...records[0],no:'BAD-CONTROL',sourceKey:'bad-control',lines:[{accountId:'ap',amount:100000}]}])]),/incompatible account/);
 const badNet={...records[3],no:'BAD-NET',total:1000,wht:100,netCash:800,allocations:[{targetNo:'B-002',amount:1000,wht:100}]};await reject(()=>preview(['00000000-0000-4000-8000-000000000026','zoho-company','2000-11-30',JSON.stringify([badNet])]),/net cash/);
 await db.exec("set app.role='facility_manager'");await reject(()=>preview(),/Finance access/);await db.exec("set app.role='finance';set role authenticated");await reject(()=>q('select fin_execute_document_plan($1,$2)',[JSON.stringify(plan),JSON.stringify(records)]),/permission denied/);await reject(()=>q("delete from fin_document_allocations"),/permission denied/);await db.exec('reset role');
 console.log(`PASS: ${checks} linked document migration database checks (real migrations, scratch only).`);
}finally{await db.close();}})().catch(e=>{console.error(e);process.exitCode=1;});
