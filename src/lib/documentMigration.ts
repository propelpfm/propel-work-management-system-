import type { FinAccount, FinContact, Site } from '../types';
import { exactImportAccount } from './financeImportValidation';
import { importHeader, normalizeImportDate, normalizeImportMoney, type ImportOptions } from './financeImportPreflight';

export type MigrationKind='invoice'|'bill'|'receipt'|'payment'|'credit_note'|'vendor_credit';
export interface MigrationDataset { id:string; name:string; kind:MigrationKind; action:'new'|'check'; headers:string[]; rows:string[][]; map:Record<string,number>; fillDown:boolean; paymentMeaning:'gross'|'cash'|''; allocationMeaning:'gross'|'cash'|''; paidMeaning:'gross'|'cash'|'' }
export interface MigrationContext { accounts:FinAccount[];contacts:FinContact[];sites:Site[] }
export interface DocumentMigrationWorkspace extends MigrationContext { batches:{id:string;sourceBook:string;cutoff:string;createdAt:string;result:{documents:number;checked:number}}[];postedJournalCount:number }
export interface DocumentMigrationResult {batchId:string;documents:number;checked:number}
export interface MigrationDefaults { ar:string;ap:string;vatIn:string;vatOut:string;bank:string;whtIn:string;whtOut:string;discount:string;adjustment:string }
export const emptyMigrationDefaults:MigrationDefaults={ar:'',ap:'',vatIn:'',vatOut:'',bank:'',whtIn:'',whtOut:'',discount:'',adjustment:''};
export interface MigrationRecord {
 kind:MigrationKind; action:'new'|'check'; no:string;sourceKey?:string;date:string;dueDate?:string;contactId:string;siteId?:string;currency:'NGN';total:number;
 controlAccountId?:string;taxAccountId?:string;bankAccountId?:string;whtAccountId?:string;discountAccountId?:string;adjustmentAccountId?:string;
 vat:number;discount:number;adjustment:number;wht:number;netCash?:number;memo?:string;lines:{accountId:string;amount:number;memo?:string;quantity?:string;rate?:string}[];
 allocations:{targetNo:string;amount:number;wht:number;date?:string}[];expectedPaid?:number;expectedCredits?:number;expectedBalance?:number;expectedApplied?:number;
 sourceData:{file:string;headers:string[];rows:{row:number;values:string[]}[]};
}
export interface MigrationIssue {file:string;row:number;message:string;level:'error'|'warning'}
export interface MigrationPlan {
 documents:{document:{id:string;kind:MigrationKind;no:string;date:string;total:number};source:MigrationRecord;lines:{accountId:string;dr:number;cr:number;siteId?:string;contactId?:string;memo?:string}[];links:{targetId:string;amount:number;wht:number;kind:string;date:string}[];applied:number}[];
 states:Record<string,{id:string;kind:string;no:string;total:number;paid:number;credits:number}>;
 checks:{id:string;no:string;paid:number;credits:number;balance:number}[];batchId:string;sourceBook:string;cutoff:string;
}
export interface MigrationField {key:string;label:string;aliases:string[];required?:boolean}
export function documentMigrationFields(kind:MigrationKind,action:'new'|'check'='new'):MigrationField[]{
 const sale=['invoice','receipt','credit_note'].includes(kind),cash=['receipt','payment'].includes(kind),credit=['credit_note','vendor_credit'].includes(kind);
 const module=kind==='credit_note'?'credit note':kind==='vendor_credit'?'vendor credit':kind==='receipt'?'payment':kind;
 const f=(key:string,label:string,aliases:string[],required=false)=>({key,label,aliases,required});
 return [f('no','Original document/payment number',[`${module} number`,`${module} #`,'document number','number'],true),f('sourceKey','Zoho document/payment ID',[`${module} id`,'source id']),f('date','Document/payment date',[`${module} date`,'date'],true),f('contact','Customer/vendor',[sale?'customer name':'vendor name','contact name','display name'],true),f('total',cash?'Repeated payment total (see amount meaning)':'Repeated document gross total',[`${module} total`,'total','document total','payment total','payment amount'],true),f('site','Facility',['location name','branch name','facility','site id']),f('currency','Currency code',['currency code','currency']),f('exchange','Exchange rate (1 only)',['exchange rate']),f('basis','Reporting method',['reporting method','report basis']),f('status','Source status',[`${module} status`,'status']),f('dueDate','Due date',['due date']),f('memo','Document notes',['notes','memo']),
 ...(!cash&&action==='new'?[f('account','Net line account',['account code','account name','account','income account','expense account'],true),f('amount','Net line amount before whole-document VAT/discount',['net line amount','item total','line amount','line total'],true),f('description','Line description',['item description','description','item name']),f('quantity','Source quantity (retained)',['quantity']),f('rate','Source rate (retained)',['rate']),f('vat','Repeated document VAT amount',['tax total','total tax','vat amount','tax amount']),f('lineVat','Per-line VAT amount',['item tax amount','line tax amount']),f('discount','Repeated document discount amount',['discount amount','document discount']),f('adjustment','Repeated adjustment amount (+/-)',['adjustment','adjustment amount']),f('control','AR/AP control account override',['control account code','control account']),f('taxAccount','VAT account override',['tax account code','vat account code']),f('discountAccount','Discount account override',['discount account code']),f('adjustmentAccount','Adjustment account override',['adjustment account code'])]:[]),
 ...(kind==='invoice'||kind==='bill'?[f('paid','Repeated source amount paid / settled',['amount paid','paid amount','paid'],true),f('balance','Repeated source outstanding balance',['balance','balance due','outstanding balance'],true),f('credits','Repeated source credits applied',['credits applied','credit applied']),f('wht','Repeated WHT (needed for cash-only paid figures)',['withholding tax','withholding tax amount','wht amount','tax withheld','withheld amount','tax deducted'])]:[]),
 ...(credit?[f('applied','Repeated source credit amount applied',['credits applied','amount applied','credit applied']),f('balance','Repeated unapplied credit balance',['balance','credit balance','unapplied balance'])]:[]),
 ...(cash||credit?[f('target','Linked invoice/bill number',[sale?'invoice number':'bill number','linked document number','target number']),f('allocated','Amount applied to this invoice/bill',['amount allocated','allocation amount','amount applied']),f('appliedDate','Allocation date (if different)',['applied date','allocation date'])]:[]),
 ...(cash?[f('netCash','Repeated source net cash (optional cross-check)',['net cash','net cash amount','net amount','cash amount','amount received','amount paid']),f('wht','Repeated payment WHT total',['withholding tax','withholding tax amount','wht amount','tax withheld','withheld amount','tax deducted']),f('allocationWht','WHT on this allocation',['allocation wht','wht applied']),f('bank','Bank/cash account override',['deposit to','paid through','bank account code']),f('whtAccount','WHT account override',['wht account code'])]:[]),
 ];
}
export function autoMapDocument(kind:MigrationKind,headers:string[]):Record<string,number>{
 const map:Record<string,number>={};
 for(const f of documentMigrationFields(kind))for(const alias of f.aliases){const matches=headers.flatMap((h,i)=>importHeader(h)===alias?[i]:[]);if(matches.length===1){map[f.key]=matches[0];break;}}
 return map;
}
export function buildDocumentMigration(files:MigrationDataset[],context:MigrationContext,defaults:MigrationDefaults,options:Pick<ImportOptions,'dateFormat'|'decimal'>){
 const issues:MigrationIssue[]=[];const records:MigrationRecord[]=[];
 for(const file of files){
  const issue=(row:number,message:string,level:MigrationIssue['level']='error')=>issues.push({file:file.name,row,message,level});
  const fields=documentMigrationFields(file.kind,file.action),idx=(key:string)=>Number.isInteger(file.map[key])&&file.map[key]>=0&&file.map[key]<file.headers.length?file.map[key]:undefined;
  const val=(r:string[],key:string)=>idx(key)===undefined?'':(r[idx(key)!]??'').trim();
  const put=(r:string[],key:string,v:string)=>{if(idx(key)!==undefined)r[idx(key)!]=v;};
  const mapped=fields.filter(f=>idx(f.key)!==undefined).map(f=>idx(f.key)!);
  fields.filter(f=>f.required&&idx(f.key)===undefined).forEach(f=>issue(0,`Map ${f.label}.`));
  if(new Set(mapped).size!==mapped.length)issue(0,'One source column cannot serve two different fields.');
  const cash=['receipt','payment'].includes(file.kind),credit=['credit_note','vendor_credit'].includes(file.kind),sale=['invoice','receipt','credit_note'].includes(file.kind);
  if(cash&&(!file.paymentMeaning||!file.allocationMeaning))issue(0,'Choose whether payment and allocation amounts are gross settlement or net cash; the importer will not guess.');
  if(['invoice','bill'].includes(file.kind)&&!file.paidMeaning)issue(0,'Choose whether source amount paid includes WHT or is cash-only.');
  if(credit&&idx('applied')===undefined&&idx('balance')===undefined)issue(0,'Map the source applied-credit total or unapplied balance; applications will not be guessed.');
  if(file.action==='check'&&!['invoice','bill'].includes(file.kind))issue(0,'Only invoices/bills support verify-existing mode.');
  file.headers.forEach((h,i)=>{
   if(!file.rows.some(r=>(r[i]??'').trim()))return;
   const norm=importHeader(h),critical:Record<string,string>={'currency':'currency','currency code':'currency','exchange rate':'exchange','reporting method':'basis','report basis':'basis'};
   if(Object.hasOwn(critical,norm)&&idx(critical[norm])!==i)issue(0,`${h} must use its dedicated mapping, not source-only metadata.`);
   if(cash&&/^(withholding tax|withholding tax amount|wht amount|tax withheld|withheld amount|tax deducted)$/.test(norm)&&idx('wht')!==i)issue(0,`${h} must be mapped to WHT, not retained as metadata only.`);
   if(/^(refund amount|amount refunded|write off amount|writeoff amount|tds amount)$/.test(norm)&&file.rows.some(r=>(r[i]??'').trim()&&!/^0([.,]0+)?$/.test((r[i]??'').trim())))issue(0,`${h} requires a separately reviewed refund/write-off or tax adapter; it is not silently omitted.`);
   if((cash&&/^(bank charges|bank charges amount|bank fee|transaction fee|discount amount|adjustment amount)$/.test(norm)||credit&&/^(withholding tax|withholding tax amount|wht amount|tax withheld|withheld amount|tax deducted)$/.test(norm))&&file.rows.some(r=>(r[i]??'').trim()&&!/^0([.,]0+)?$/.test((r[i]??'').trim())))issue(0,`${h} needs a reviewed fee/discount or credit-WHT adapter; it cannot be retained as metadata instead of posted.`);
   if(/^(debit|credit|running balance|journal number)$/.test(norm))issue(0,'This looks like a ledger/journal report, not an invoice/bill/payment module export.');
   if(!mapped.includes(i))issue(0,`${h||`Column ${i+1}`} is retained in source metadata, not created as an operational/custom field.`,'warning');
  });
  if(idx('currency')===undefined)issue(0,'No currency code mapped: confirm source values are NGN.','warning');
  if(idx('vat')===undefined&&idx('lineVat')===undefined&&file.headers.some((h,i)=>/^(tax|vat|gst) (name|rate|percentage|id)$/.test(importHeader(h))&&file.rows.some(r=>(r[i]??'').trim()))&&!cash&&file.action==='new')issue(0,'Tax metadata found: export/map the actual VAT amount, even if zero. Rates/names are not converted to money.');
  const groups=new Map<string,{r:string[];original:string[];row:number}[]>();let carry:Record<string,string>={},lastNo='';
  file.rows.forEach((original,i)=>{
   const r=[...original],row=i+2;
   if(r.length>file.headers.length)issue(row,'More cells than headers; check the CSV delimiter/quoting.');
   if(file.fillDown){const no=val(r,'no');if(no&&no!==lastNo){carry={};lastNo=no;}
    for(const key of ['no','sourceKey','date','contact','site','total','currency','exchange','basis','status','dueDate','paid','balance','credits','applied','wht','netCash','vat','discount','adjustment','control','taxAccount','bank','whtAccount','discountAccount','adjustmentAccount']){const v=val(r,key);if(v)carry[key]=v;else if(carry[key])put(r,key,carry[key]);}
   }
   const no=val(r,'no');if(!no)issue(row,'Original document/payment number required.');
   groups.set(no,[...(groups.get(no)??[]),{r,original,row}]);
  });
  for(const [no,rows] of groups){
   const first=rows[0],f=first.r,at=first.row;
   const money=(raw:string,row=at,required=false,signed=false)=>{if(required&&!raw){issue(row,'A required source amount is blank.');return NaN;}const negative=signed&&raw.startsWith('-');const n=normalizeImportMoney(negative?raw.slice(1):raw,options.decimal)*(negative?-1:1);if(!Number.isFinite(n)||Math.abs(n)>1e12)issue(row,`Invalid amount: ${raw||'(blank)'}.`);return n;};
   const date=(raw:string,row=at,required=false)=>{if(!raw&&!required)return undefined;const d=normalizeImportDate(raw,options.dateFormat);if(!d)issue(row,`Invalid date ${raw||'(blank)'}; choose the source date format.`);return d;};
   const account=(key:string,fallback:string,row=f)=>{const raw=val(row,key);if(!raw)return fallback||undefined;const id=exactImportAccount(raw,context.accounts);if(!id)issue(at,`No exact, unique account match for ${raw}.`);return id;};
   const contacts=context.contacts.filter(c=>['both',sale?'customer':'vendor'].includes(c.type)&&(c.id===val(f,'contact')||c.name.toLowerCase()===val(f,'contact').toLowerCase()));
   if(contacts.length!==1)issue(at,`Customer/vendor ${val(f,'contact')} has no unique exact match. Import contacts first.`);
   const rawSite=val(f,'site'),sites=rawSite?context.sites.filter(s=>s.id===rawSite||s.name.toLowerCase()===rawSite.toLowerCase()):[];
   if(rawSite&&sites.length!==1)issue(at,`Facility ${rawSite} has no unique exact match.`);
   for(const {r,row} of rows){
    if(['sourceKey','date','contact','site','total','currency','exchange','basis','status','dueDate','paid','balance','credits','applied','wht','netCash','vat','discount','adjustment','control','taxAccount','bank','whtAccount','discountAccount','adjustmentAccount'].some(key=>idx(key)!==undefined&&val(r,key)!==val(f,key)))issue(row,`${no}: repeated document/payment header values differ. Use explicit fill-down for grouped exports.`);
    if(val(r,'currency')&&!['NGN','₦'].includes(val(r,'currency').toUpperCase()))issue(row,'Foreign currency is not converted.');
    if(val(r,'exchange')&&!(options.decimal==='dot'?/^1(?:\.0+)?$/:/^1(?:,0+)?$/).test(val(r,'exchange')))issue(row,'Exchange rate must be 1.');
    if(val(r,'basis')&&!['accrual','accrual only','accrual and cash'].includes(val(r,'basis').toLowerCase()))issue(row,'Cash-only report presentation cannot be imported as accrual records.');
    if(val(r,'status')&&!['open','issued','sent','overdue','unpaid','paid','partially paid','part_paid','partially_paid','closed','success','successful','completed'].includes(val(r,'status').toLowerCase()))issue(row,`Unsupported source status ${val(r,'status')}; drafts/voids/cancellations are not posted by this migration.`);
   }
   const wht=money(val(f,'wht')),sourceTotal=money(val(f,'total'),at,true),total=cash&&file.paymentMeaning==='cash'?sourceTotal+wht:sourceTotal;
   let vat=money(val(f,'vat'));if(idx('lineVat')!==undefined){const lineVat=rows.reduce((sum,{r,row})=>sum+money(val(r,'lineVat'),row),0);if(idx('vat')!==undefined&&Math.round(vat*100)!==Math.round(lineVat*100))issue(at,'Line VAT sum differs from document VAT total.');vat=lineVat;}
   const record:MigrationRecord={kind:file.kind,action:file.action,no,sourceKey:val(f,'sourceKey')||undefined,date:date(val(f,'date'),at,true)??'',dueDate:date(val(f,'dueDate')),contactId:contacts[0]?.id??'',siteId:sites[0]?.id,currency:'NGN',total:Number(total.toFixed(2)),vat:Number(vat.toFixed(2)),discount:money(val(f,'discount')),adjustment:money(val(f,'adjustment'),at,false,true),wht,lines:[],allocations:[],memo:val(f,'memo')||undefined,sourceData:{file:file.name,headers:file.headers,rows:rows.map(r=>({row:r.row,values:r.original}))}};
   if(!cash){record.controlAccountId=account('control',sale?defaults.ar:defaults.ap);record.taxAccountId=account('taxAccount',sale?defaults.vatOut:defaults.vatIn);record.discountAccountId=account('discountAccount',defaults.discount);record.adjustmentAccountId=account('adjustmentAccount',defaults.adjustment);}
   else{record.bankAccountId=account('bank',defaults.bank);record.whtAccountId=account('whtAccount',sale?defaults.whtIn:defaults.whtOut);record.netCash=idx('netCash')!==undefined?money(val(f,'netCash'),at,true):file.paymentMeaning==='cash'?sourceTotal:undefined;if(record.netCash!==undefined&&Math.round((total-wht)*100)!==Math.round(record.netCash*100))issue(at,'Source net cash plus WHT does not equal gross settlement. Bank fees/discounts need separate reviewed postings.');}
   for(const {r,row} of rows){
    if(!cash&&file.action==='new'&&(val(r,'account')||val(r,'amount'))){const accountId=account('account','',r);const amount=money(val(r,'amount'),row,true);if(!accountId)issue(row,'Net line account required.');record.lines.push({accountId:accountId??'',amount,memo:val(r,'description')||undefined,quantity:val(r,'quantity')||undefined,rate:val(r,'rate')||undefined});}
    if((cash||credit)&&(val(r,'target')||val(r,'allocated'))){
     if(!val(r,'target'))issue(row,'An allocation requires an invoice/bill number.');
     const appliedWht=idx('allocationWht')!==undefined?money(val(r,'allocationWht'),row):cash&&rows.length===1?wht:0;
     if(cash&&wht>0&&rows.length>1&&idx('allocationWht')===undefined)issue(row,'For multiple allocations map the WHT on each allocation explicitly.');
     const applied=money(val(r,'allocated'),row,true)+(cash&&file.allocationMeaning==='cash'?appliedWht:0);
     record.allocations.push({targetNo:val(r,'target'),amount:Number(applied.toFixed(2)),wht:appliedWht,date:date(val(r,'appliedDate'),row)});
    }
   }
   if(file.kind==='invoice'||file.kind==='bill'){
    if(file.paidMeaning==='cash'&&idx('wht')===undefined)issue(at,'Map WHT explicitly when source paid figures are cash-only, even if WHT is zero.');
    record.expectedPaid=Number((money(val(f,'paid'),at,true)+(file.paidMeaning==='cash'?wht:0)).toFixed(2));record.expectedBalance=money(val(f,'balance'),at,true);
    record.expectedCredits=idx('credits')!==undefined?money(val(f,'credits'),at,true):Number((total-record.expectedPaid-record.expectedBalance).toFixed(2));
    if(record.expectedCredits<0)issue(at,'Source paid/balance figures exceed the document total.');
   }
   if(credit){record.expectedApplied=idx('applied')!==undefined?money(val(f,'applied'),at,true):Number((total-money(val(f,'balance'),at,true)).toFixed(2));if(idx('applied')!==undefined&&idx('balance')!==undefined&&Math.round((record.expectedApplied+money(val(f,'balance'),at,true))*100)!==Math.round(total*100))issue(at,'Credit applied plus unapplied balance must equal the source total.');}
   records.push(record);
  }
 }
 if(records.length>500)issues.push({file:'Batch',row:0,message:'Limit each atomic batch to 500 documents. Split only on complete document groups.',level:'error'});
 return {records,issues};
}
