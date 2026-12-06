import type { FinAccount, FinContact, FinItem, FinJournalEntry, Site } from '../types';
import { exactImportAccount, importAccountType, importMoney, validImportDate } from './financeImportValidation';

export type FinanceImportType = 'accounts'|'contacts'|'items'|'journals';
export interface ImportOptions { dateFormat: 'iso'|'dmy'|'mdy'|'named'; decimal: 'dot'|'comma'; contactType: ''|'customer'|'vendor'|'both'; fillDown: boolean }
export interface ImportContext { accounts: FinAccount[]; contacts: FinContact[]; items: FinItem[]; entries: FinJournalEntry[]; sites: Site[]; lockedUntil?: string }
export interface ImportIssue { row: number; level: 'error'|'warning'; message: string }
export interface ImportPreflight { rows: string[][]; issues: ImportIssue[]; records: number }
export type ColumnActions = Record<number,'ignore'|'description'>;
export const importHeader = (header:string) => header.trim().replace(/([A-Z]+)([A-Z][a-z])/g,'$1 $2').replace(/([a-z0-9])([A-Z])/g,'$1 $2').toLowerCase().replace(/[_-]+/g,' ').replace(/#/g,' #').replace(/\s+/g,' ').trim();

export function normalizeImportDate(raw:string, format:ImportOptions['dateFormat']) {
  if(validImportDate(raw))return raw;
  let year='',month='',day='';
  if(format==='dmy'||format==='mdy') {
    const match=raw.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/);
    if(match){year=match[3];month=match[format==='dmy'?2:1];day=match[format==='dmy'?1:2];}
  } else if(format==='named') {
    const match=raw.match(/^(\d{1,2})[ -]([a-z]{3})[ -](\d{4})$/i);
    if(match){day=match[1];year=match[3];month=String(['jan','feb','mar','apr','may','jun','jul','aug','sep','oct','nov','dec'].indexOf(match[2].toLowerCase())+1);}
  }
  const result=`${year}-${month.padStart(2,'0')}-${day.padStart(2,'0')}`;
  return validImportDate(result)?result:'';
}
export function normalizeImportMoney(raw:string, decimal:ImportOptions['decimal']) {
  if(decimal==='dot')return importMoney(raw);
  if(!raw.trim())return 0;
  if(!/^(?:\d+|\d{1,3}(?:\.\d{3})+)(?:,\d{1,2})?$/.test(raw.trim()))return NaN;
  return importMoney(raw.replace(/\./g,'').replace(',','.'));
}
// Exchange rates allow more decimals than money fields (Zoho exports e.g. 1.000000).
export function normalizeImportRate(raw:string, decimal:ImportOptions['decimal']) {
  const t=raw.trim().replace(/\s/g,'');
  if(decimal==='comma')return /^\d+(?:\.\d{3})*(?:,\d+)?$/.test(t)?Number(t.replace(/\./g,'').replace(',','.')):NaN;
  return /^[\d,]+(?:\.\d+)?$/.test(t)?Number(t.replace(/,/g,'')):NaN;
}

export function preflightFinanceImport(input:{type:FinanceImportType; headers:string[]; rows:string[][]; map:Record<string,number>; actions:ColumnActions; options:ImportOptions; context:ImportContext; fields:{key:string;required?:boolean}[]}):ImportPreflight {
  const {type,map,actions,options,context,fields}=input;
  // .xlsx reads can yield sparse cells (blank parent cells arrive as holes, not '').
  const headers=input.headers.map(h=>h??'');
  const rows=input.rows.map(row=>row.map(v=>v??''));
  const issues:ImportIssue[]=[];
  const issue=(row:number,message:string,level:ImportIssue['level']='error')=>issues.push({row,level,message});
  if([...headers,...rows.flat()].some(value=>value.includes('\u0000')||value.includes('\uFFFD')))issue(0,'Unrecognised encoding or invalid control characters. Re-export as UTF-8 CSV or .xlsx; nothing will be guessed.');
  const idx=(key:string)=>Number.isInteger(map[key])&&map[key]>=0&&map[key]<headers.length?map[key]:undefined;
  const value=(row:string[],key:string)=>idx(key)===undefined?'':(row[idx(key)!]??'').trim();
  const set=(row:string[],key:string,text:string)=>{const index=idx(key);if(index!==undefined)row[index]=text;};
  const active=fields.filter(f=>idx(f.key)!==undefined);
  fields.filter(f=>f.required&&idx(f.key)===undefined).forEach(f=>issue(0,`Map the required ${f.key} column.`));
  const mapped=active.map(f=>idx(f.key)!);
  if(new Set(mapped).size!==mapped.length)issue(0,'A source column is mapped to more than one field. Review mappings explicitly.');
  headers.forEach((header,index)=>{
    if(!input.rows.some(r=>(r[index]??'').trim()))return;
    const norm=importHeader(header);
    if(/^(invoice|bill|credit note|vendor credit|payment|sales order|purchase order) (number|date|id|#)$/.test(norm))issue(0,`This looks like a document export (${header}), not ${type}. Invoice/bill/payment document import is not supported here; do not convert these to manual journals.`);
    const critical:Record<string,string>={'currency':'currency','currency code':'currency','exchange rate':'rate','reporting method':'basis','report basis':'basis','transaction type':'source','source':'source'};
    if(Object.hasOwn(critical,norm)&&fields.some(f=>f.key===critical[norm])&&(critical[norm]!=='source'||type==='journals')&&idx(critical[norm])!==index)issue(0,`Map ${header} to its dedicated field; it cannot be silently ignored.`);
    if(/^(opening balance|closing balance|balance|tax amount|tax percentage|tax rate|vat|withholding tax|tax id|tax name)$/.test(norm)&&input.rows.some(r=>!['','0','0.00','0,00','none','n/a'].includes((r[index]??'').trim().toLowerCase())))issue(0,`${header} contains financial/tax data that this importer cannot migrate. Use a reviewed cutover/opening-balance or document migration instead.`);
    if(!mapped.includes(index)) {
      if(!actions[index])issue(0,`Choose what to do with unmapped column ${index+1}: ${header||'(unnamed)'}.`);
      else if(actions[index]==='description'&&!['journals','items'].includes(type))issue(0,`${header} cannot be preserved as a description for ${type}.`);
      else issue(0,`${header}: ${actions[index]==='description'?'preserved as labelled text, not a structured custom field':'explicitly excluded; retain the original export'}.`,'warning');
    }
  });
  if(type==='journals'&&(idx('dr')===undefined||idx('cr')===undefined))issue(0,'Map separate Debit and Credit columns. Signed-amount-only reports need a reviewed conversion first.');
  if(idx('currency')===undefined)issue(0,'No currency code mapped: confirm all source values are NGN. Foreign-currency amounts are not converted.','warning');
  let carry:Record<string,string>={};
  const seenRows=new Map<string,number>();
  rows.forEach((row,i)=>{
    const n=i+2;
    if(row.length>headers.length)issue(n,'Row contains more values than source headers. Check the CSV delimiter/quoting.');
    if(type==='journals'&&options.fillDown){
      if(value(row,'no'))carry={};
      for(const key of ['no','date','ref','source','status','currency','rate','basis']){
        const current=value(row,key);if(current)carry[key]=current;else if(carry[key])set(row,key,carry[key]);
      }
    }
    const original=JSON.stringify(input.rows[i]);
    if(seenRows.has(original))issue(n,`Exact duplicate of source row ${seenRows.get(original)}. Verify it is intentional before proceeding.`,'warning');
    else seenRows.set(original,n);
    const currency=value(row,'currency').toUpperCase();
    const isNgn=!currency||['NGN','₦'].includes(currency);
    const rateRaw=value(row,'rate');
    const rateNum=rateRaw?normalizeImportRate(rateRaw,options.decimal):NaN;
    if(!isNgn){
      if(!/^[A-Z]{3}$/.test(currency))issue(n,`Unrecognised currency ${currency}.`);
      else if(idx('rate')===undefined)issue(n,`Unsupported currency ${currency}; map the file's Exchange Rate column so amounts convert to NGN.`);
      else if(!Number.isFinite(rateNum)||rateNum<=0)issue(n,`This ${currency} row needs a positive NGN exchange rate — no conversion will be guessed.`);
    }else if(rateRaw&&(!Number.isFinite(rateNum)||Math.abs(rateNum-1)>1e-9))issue(n,'Only NGN with exchange rate 1 is supported.');
    const basis=value(row,'basis').toLowerCase();
    if(basis&&!['accrual','accrual only','accrual and cash','cash and accrual'].includes(basis))issue(n,`Unsupported reporting method ${basis}; this ledger uses accrual accounting.`);
    const extra=headers.flatMap((header,col)=>!mapped.includes(col)&&actions[col]==='description'&&(row[col]??'').trim()?[`${header}: ${row[col]}`]:[]);
    const descriptionKey=type==='journals'?'memo':'desc';
    if(extra.length){
      if(idx(descriptionKey)===undefined)issue(n,'Map a Description column to preserve the selected custom values as text.');
      else set(row,descriptionKey,[value(row,descriptionKey),...extra].filter(Boolean).join('\n'));
    }
  });
  let records=rows.length;
  if(type==='accounts') {
    const byCode=new Map(context.accounts.map(a=>[a.code.toLowerCase(),{code:a.code,name:a.name,type:a.type,parentId:a.parentId,id:a.id,parent:''}]));
    const existingById=new Map(context.accounts.map(a=>[a.id,a]));
    for(const a of byCode.values())a.parent=existingById.get(a.parentId??'')?.code??'';
    const seen=new Set<string>();
    rows.forEach((r,i)=>{
      const code=value(r,'code'),name=value(r,'name'),accountType=importAccountType(value(r,'type'));
      if(!code||!name||!accountType)issue(i+2,`Account code, name and supported account type required (${value(r,'type')||'blank type'}).`);
      if(seen.has(code.toLowerCase()))issue(i+2,`Duplicate account code ${code}.`);seen.add(code.toLowerCase());
      const existing=byCode.get(code.toLowerCase());
      if(existing){set(r,'code',existing.code);issue(i+2,`Existing account ${existing.code} will be updated, not duplicated.`,'warning');if(accountType&&existing.type!==accountType)issue(i+2,'Changing an existing account type requires separate accountant review.');}
      if(accountType){set(r,'type',accountType);byCode.set(code.toLowerCase(),{code:existing?.code??code,name,type:accountType,parentId:existing?.parentId,id:existing?.id??'',parent:idx('parent')===undefined?existing?.parent??'':value(r,'parent')});}
    });
    rows.forEach((r,i)=>{
      const account=byCode.get(value(r,'code').toLowerCase());if(!account)return;
      // Zoho exports mark group headers by naming their own code as the parent —
      // treat a self-parent as a top-level account, not a hierarchy cycle.
      let raw=account.parent;
      if(raw&&raw.toLowerCase()===value(r,'code').toLowerCase()){raw='';account.parent='';set(r,'parent','');issue(i+2,`${account.code} names itself as parent — imported as a top-level account.`,'warning');}
      const candidates=raw?[byCode.get(raw.toLowerCase())].filter(a=>!!a):[];
      const matches=candidates.length?candidates:[...byCode.values()].filter(a=>raw&&a.name.toLowerCase()===raw.toLowerCase());
      if(raw&&matches.length!==1){issue(i+2,`Missing or ambiguous parent ${raw}; use an exact parent account code.`);return;}
      const parent=matches[0];
      if(parent&&parent.type!==account.type)issue(i+2,`Parent ${parent.code} has a different account type.`);
      account.parent=parent?.code??'';set(r,'parent',account.parent);
    });
    for(const [code,account] of byCode){
      const seenPath=new Set<string>([code]);let next=account.parent.toLowerCase();
      while(next){if(seenPath.has(next)){issue(0,`Account hierarchy cycle involving ${account.code}.`);break;}seenPath.add(next);next=byCode.get(next)?.parent.toLowerCase()??'';}
    }
    issue(0,'Chart-of-accounts import creates/updates structure only. Opening balances, account balances and prior-year results are not inferred.','warning');
  } else if(type==='contacts'||type==='items') {
    const seenNames=new Set<string>();const seenEmails=new Set<string>();
    rows.forEach((r,i)=>{
      const name=value(r,'name'),email=value(r,'email').toLowerCase();
      if(!name)issue(i+2,'Name is required.');
      if(seenNames.has(name.toLowerCase()))issue(i+2,`Duplicate name ${name} in this file.`);seenNames.add(name.toLowerCase());
      const existing=type==='contacts'?context.contacts:context.items;
      if(existing.some(a=>a.name.toLowerCase()===name.toLowerCase()))issue(i+2,`${name} already exists. Automatic merge/update is not supported for ${type}.`);
      if(type==='contacts'){
        const contactType=value(r,'type').toLowerCase()||options.contactType;
        if(!['customer','vendor','both'].includes(contactType))issue(i+2,'Select a customer/vendor default or map a valid contact type.');
        set(r,'type',contactType);
        if(idx('type')===undefined&&contactType&&i===0)issue(0,`All contacts use your explicitly selected default: ${contactType}.`,'warning');
        if(email&&(seenEmails.has(email)||context.contacts.some(c=>c.email?.toLowerCase()===email)))issue(i+2,`Email ${email} already exists or is duplicated in the file.`);if(email)seenEmails.add(email);
        if(email&&!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))issue(i+2,'Invalid email address.');
      }else{
        const amount=normalizeImportMoney(value(r,'price'),options.decimal);
        if(!Number.isFinite(amount))issue(i+2,'Invalid item price; negative/formula/currency values cannot be guessed.');else set(r,'price',String(amount));
        if(value(r,'account')&&!exactImportAccount(value(r,'account'),context.accounts))issue(i+2,'Item income account has no exact, unique match.');
      }
    });
  } else {
    const groups=new Map<string,number[]>();
    rows.forEach((r,i)=>{
      const no=value(r,'no'),date=normalizeImportDate(value(r,'date'),options.dateFormat);
      if(!no)issue(i+2,'Journal number required; enable explicit header fill-down only for grouped exports.');
      if(!date)issue(i+2,'Invalid/ambiguous journal date. Select the matching date format.');else set(r,'date',date);
      if(context.lockedUntil&&date&&date<=context.lockedUntil)issue(i+2,`Journal falls in a locked period through ${context.lockedUntil}.`);
      if(context.entries.some(e=>e.no===no))issue(i+2,`Journal number ${no} already exists (including void/automated entries).`);
      if(!exactImportAccount(value(r,'account'),context.accounts))issue(i+2,`Account ${value(r,'account')} has no exact, unique match.`);
      const rawSite=value(r,'site').toLowerCase();
      if(rawSite&&context.sites.filter(s=>s.id.toLowerCase()===rawSite||s.name.toLowerCase()===rawSite).length!==1)issue(i+2,`Facility ${value(r,'site')} has no exact, unique match.`);
      const dr=normalizeImportMoney(value(r,'dr'),options.decimal),cr=normalizeImportMoney(value(r,'cr'),options.decimal);
      if(!Number.isFinite(dr)||!Number.isFinite(cr)||dr>0&&cr>0)issue(i+2,'Use non-negative two-decimal amounts on only one side of each line.');
      else{
        const cur=value(r,'currency').toUpperCase();
        const rt=normalizeImportRate(value(r,'rate'),options.decimal);
        const foreign=cur&&!['NGN','₦'].includes(cur)&&Number.isFinite(rt)&&rt>0;
        set(r,'dr',String(foreign?Math.round(dr*rt*100)/100:dr));
        set(r,'cr',String(foreign?Math.round(cr*rt*100)/100:cr));
        if(foreign&&idx('memo')!==undefined)set(r,'memo',[value(r,'memo'),`${cur} converted @ ${rt}`].filter(Boolean).join(' · '));
      }
      if(value(r,'source')&&!['journal','manual journal'].includes(value(r,'source').toLowerCase()))issue(i+2,'Only manual journals are supported; do not re-import automated document postings as journals.');
      if(value(r,'status')&&!['draft','published'].includes(value(r,'status').toLowerCase()))issue(i+2,'Only draft/published source journals are supported; imports remain drafts.');
      groups.set(no,[...(groups.get(no)??[]),i]);
    });
    records=groups.size;
    for(const [no,indexes] of groups){
      let dr=0,cr=0;const first=rows[indexes[0]];
      for(const i of indexes){dr+=Math.round(importMoney(value(rows[i],'dr'))*100);cr+=Math.round(importMoney(value(rows[i],'cr'))*100);if(['date','ref','currency','basis'].some(key=>value(rows[i],key)!==value(first,key)))issue(i+2,`Journal ${no} has inconsistent header values.`);}
      if(indexes.length<2||!Number.isSafeInteger(dr)||!Number.isSafeInteger(cr)||dr<=0||dr!==cr)issue(indexes[0]+2,`Journal ${no} is not balanced with equal positive debits/credits.`);
    }
    issue(0,'Confirm this is a manual-journal file, not a general ledger/report or a second copy of invoices/bills. All journals will remain drafts; accrual only. Non-NGN rows convert to NGN at the file\u2019s exchange rate.','warning');
  }
  return {rows,issues,records};
}
