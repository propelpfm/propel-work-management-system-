import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Upload, Loader2, CheckCircle2, AlertCircle, FileUp } from 'lucide-react';
import { useStore } from '../../store/useStore';
import { createFinContact, upsertFinItem, postJournal, upsertFinAccount, fetchFinanceImportContext, type PostLine } from '../../lib/db';
import { preflightFinanceImport, importHeader, type ImportOptions, type ImportPreflight, type ColumnActions } from '../../lib/financeImportPreflight';
import type { FinDocument } from '../../types';
import { Download } from 'lucide-react';
import { readFinanceWorkbook, downloadFinanceWorkbook } from '../../lib/financeWorkbook';
import { exactImportAccount, importMoney, validImportDate, importAccountType } from '../../lib/financeImportValidation';
import { auditCsv } from '../../lib/accountingAudit';
import { useFacilityFinance } from '../../lib/facilityFinance';
import { buildZohoExport, ZOHO_BILL_HEADERS, ZOHO_PAYMENT_HEADERS } from '../../lib/zohoExport';
import { SearchableSelect } from '../../components/shared/SearchableSelect';

/* ---------- CSV parser (handles quoted fields, embedded commas/newlines) ---------- */
function parseCsv(text: string): { headers: string[]; rows: string[][] } {
  const rows: string[][] = [];
  let cur: string[] = [], field = '', inQ = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (inQ) {
      if (c === '"') { if (text[i + 1] === '"') { field += '"'; i++; } else inQ = false; }
      else field += c;
    } else if (c === '"') inQ = true;
    else if (c === ',') { cur.push(field); field = ''; }
    else if (c === '\n' || c === '\r') { if (field !== '' || cur.length) { cur.push(field); field = ''; if (cur.some(v => v !== '')) rows.push(cur); cur = []; } }
    else field += c;
  }
  if (inQ) throw new Error('CSV contains an unterminated quoted field.');
  if (field !== '' || cur.length) { cur.push(field); if (cur.some(v => v !== '')) rows.push(cur); }
  return { headers: rows[0] ?? [], rows: rows.slice(1) };
}

type ImportType = 'accounts' | 'contacts' | 'items' | 'journals' | 'opening';

// Auto-detect common CSV header names (from any export) → our canonical field
const FIELD_ALIASES: Record<string, string[]> = {
  parent: ['parent account code', 'parent code', 'parent account', 'parent account name'],
  currency: ['currency code', 'currency'], rate: ['exchange rate'], basis: ['reporting method', 'report basis'],
  address: ['address', 'billing address'],
  code: ['account code', 'code'], name: ['account name', 'contact name', 'customer name', 'vendor name', 'name', 'item name', 'display name'],
  type: ['account type', 'contact type', 'type'], email: ['email address', 'email', 'emailid'],
  phone: ['phone', 'work phone', 'mobile'], desc: ['description', 'notes'],
  price: ['rate', 'price', 'sales rate', 'selling price'],
  date: ['journal date', 'date', 'transaction date'], no: ['journal number', 'journal#', 'journal #', 'entry number'],
  account: ['account', 'account name and code', 'account code', 'account name', 'income account'], dr: ['debit', 'dr'], cr: ['credit', 'cr'],
  memo: ['memo', 'line description', 'description'],
  ref: ['reference number', 'reference'],
  source: ['source', 'transaction type'], site: ['facility', 'site', 'site id', 'location name', 'branch name'], status: ['status', 'journal status'],
  bankName: ['bank name', 'bank'], bankNo: ['account number', 'bank account', 'bank account number', 'acct no', 'account no'],
  bankCode: ['sort code', 'bank code', 'routing number'],
};

const TYPE_FIELDS: Record<ImportType, { key: string; label: string; required?: boolean }[]> = {
  accounts: [{ key: 'code', label: 'Account code', required: true }, { key: 'name', label: 'Account name', required: true }, { key: 'type', label: 'Account type', required: true }, { key: 'parent', label: 'Parent account code' }],
  contacts: [{ key: 'name', label: 'Contact name', required: true }, { key: 'type', label: 'Type' }, { key: 'email', label: 'Email' }, { key: 'phone', label: 'Phone' }, { key: 'bankName', label: 'Bank name' }, { key: 'bankNo', label: 'Account number' }, { key: 'bankCode', label: 'Bank / sort code' }],
  items: [{ key: 'name', label: 'Item name', required: true }, { key: 'desc', label: 'Description' }, { key: 'price', label: 'Rate (₦)' }, { key: 'account', label: 'Income account' }],
  journals: [{ key: 'date', label: 'Journal date', required: true }, { key: 'no', label: 'Journal number', required: true }, { key: 'account', label: 'Account', required: true }, { key: 'dr', label: 'Debit' }, { key: 'cr', label: 'Credit' }, { key: 'memo', label: 'Description' }, { key: 'ref', label: 'Reference' }, { key: 'source', label: 'Source (manual journals only)' }, { key: 'site', label: 'Facility (optional)' }, { key: 'status', label: 'Source status (optional)' }],
  opening: [{ key: 'account', label: 'Account', required: true }, { key: 'balance', label: 'Balance (₦ +debit / −credit)' }, { key: 'dr', label: 'Debit' }, { key: 'cr', label: 'Credit' }, { key: 'memo', label: 'Description' }],
};

const fieldsFor = (type: ImportType): {key:string;label:string;required?:boolean}[] => [...TYPE_FIELDS[type], ...(type === 'contacts' ? [{key:'address',label:'Address'}] : []), {key:'currency',label:'Currency code'}, {key:'rate',label:'Exchange rate (₦ per 1 unit)'}, {key:'basis',label:'Reporting method (accrual)'}];

const guessType = (t: string): ImportType => {
  const s = t.toLowerCase();
  if (s.includes('journal') || s.includes('entries')) return 'journals';
  if (s.includes('opening') || s.includes('balance')) return 'opening';
  if (s.includes('account')) return 'accounts';
  if (s.includes('item')) return 'items';
  return 'contacts';
};

function downloadCsv(name: string, headers: string[], rows: (string | number | undefined)[][]) {
  const csv = auditCsv(headers, rows);
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }));
  a.download = /\.csv$/i.test(name) ? name : `${name}.csv`; a.click(); URL.revokeObjectURL(a.href);
}

export default function FinImport({ initialType }: { initialType?: ImportType }) {
  const { finAccounts, finJournalEntries, finJournalLines, finDocuments, finContacts, finItems, currentUser, requests, vendors, sites } = useStore();
  const facilityFinance = useFacilityFinance();
  const [zohoFrom, setZohoFrom] = useState('');
  const [zohoTo, setZohoTo] = useState('');
  const zoho = useMemo(() => buildZohoExport({ requests, payments: facilityFinance.payments, categories: facilityFinance.categories, vendors, sites, accounts: finAccounts, from: zohoFrom || undefined, to: zohoTo || undefined }), [requests, facilityFinance.payments, facilityFinance.categories, vendors, sites, finAccounts, zohoFrom, zohoTo]);
  const zohoSuffix = `${zohoFrom || 'start'}-to-${zohoTo || new Date().toISOString().slice(0, 10)}`;
  const [bankMatch, setBankMatch] = useState<{ amt: number; date: string; ref: string; matched: boolean }[] | null>(null);
  const me = currentUser?.name ?? 'Finance';
  const [type, setType] = useState<ImportType>(initialType ?? 'contacts');
  const [headers, setHeaders] = useState<string[]>([]);
  const [rows, setRows] = useState<string[][]>([]);
  const [map, setMap] = useState<Record<string, number>>({});
  const [fileName, setFileName] = useState('');
  const [exportFormat, setExportFormat] = useState<'xlsx' | 'csv'>('xlsx');
  const download = (name: string, headers: string[], rows: (string | number | undefined)[][]) => {
    if (exportFormat === 'xlsx') void downloadFinanceWorkbook(name, headers, rows).catch(e => alert((e as Error).message));
    else downloadCsv(name, headers, rows);
  };
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<{ ok: number; skipped: number; errors: string[] } | null>(null);
  const [actions,setActions]=useState<ColumnActions>({});
  const [options,setOptions]=useState<ImportOptions>({dateFormat:'iso',decimal:'dot',contactType:'',fillDown:false});
  const [review,setReview]=useState<(ImportPreflight & {key:string})|null>(null);
  const [confirmed,setConfirmed]=useState(false);
  const [openDate, setOpenDate] = useState('');
  const settingsKey=useMemo(()=>JSON.stringify({type,headers,rows,map,actions,options,openDate}),[type,headers,rows,map,actions,options,openDate]);
  const makePlan=(context:Parameters<typeof preflightFinanceImport>[0]['context'])=>preflightFinanceImport({type:type as 'accounts'|'contacts'|'items'|'journals',headers,rows,map,actions,options,context,fields:fieldsFor(type)});
  const openingAmt = (r: string[]) => {
    const bal = val(r, 'balance').trim();
    if (fieldIdx('balance') !== undefined && bal) {
      const n = Number(bal.replace(/,/g, ''));
      return /^-?[\d,]+(\.\d{1,2})?$/.test(bal) && Number.isSafeInteger(Math.round(n * 100)) ? n : NaN;
    }
    const d = importMoney(val(r, 'dr')), c = importMoney(val(r, 'cr'));
    if (!Number.isFinite(d) || !Number.isFinite(c) || d < 0 || c < 0 || (d > 0 && c > 0)) return NaN;
    return d - c;
  };
  const openingAccount = (r: string[]) => exactImportAccount(val(r, 'account'), finAccounts);
  const openingPlan=(context:Parameters<typeof preflightFinanceImport>[0]['context'])=>{
    const issues: {row:number;level:'error'|'warning';message:string}[]=[];
    if (!validImportDate(openDate)) issues.push({row:0,level:'error',message:'Set a valid opening-balance date (YYYY-MM-DD) — the cutover date this journal posts on.'});
    if (fieldIdx('balance')===undefined && (fieldIdx('dr')===undefined || fieldIdx('cr')===undefined)) issues.push({row:0,level:'error',message:'Map either a signed Balance column or both Debit and Credit columns.'});
    const offset = context.accounts.find(a => a.code === '2140' || /opening balance/i.test(a.name));
    if (!offset) issues.push({row:0,level:'error',message:'No "Opening balance adjustments" account (2140) exists — create it in Chart of accounts first.'});
    let net = 0, usable = 0;
    rows.forEach((r,i)=>{
      const raw = val(r,'account');
      if (!raw) { issues.push({row:i+2,level:'error',message:'Blank account.'}); return; }
      if (!openingAccount(r)) { issues.push({row:i+2,level:'error',message:`Account "${raw}" has no exact, unique match in the chart of accounts.`}); return; }
      const amt = openingAmt(r);
      if (!Number.isFinite(amt)) { issues.push({row:i+2,level:'error',message:'Unparseable amount — map a signed Balance or separate Debit/Credit columns.'}); return; }
      if (amt === 0) { issues.push({row:i+2,level:'warning',message:'Zero balance row will be skipped.'}); return; }
      net += amt; usable++;
    });
    issues.push({row:0,level:'warning',message:`${usable} account balance(s) → ONE draft journal dated ${openDate||'—'}; net ${net.toLocaleString('en-NG',{minimumFractionDigits:2})} posts to ${offset?`${offset.code} ${offset.name}`:'opening balance adjustments'} as the offset. Compare with the Zoho closing trial balance before publishing.`});
    return {records:rows.length,issues,rows};
  };
  const validateFile=async()=>{
    setBusy(true);setConfirmed(false);setReview(null);setDone(null);
    try {const context=await fetchFinanceImportContext();setReview({...(type==='opening'?openingPlan(context):makePlan(context)),key:settingsKey});}
    catch(e){setDone({ok:0,skipped:rows.length,errors:[`Validation failed; nothing imported: ${(e as Error).message}`]});}
    finally{setBusy(false);}
  };

  const fieldIdx = (key: string) => map[key] >= 0 ? map[key] : undefined;

  const loadFile = async (file: File) => {
    setRows([]); setHeaders([]); setFileName(''); setDone(null);setReview(null);setConfirmed(false);setActions({});
    let parsed: { headers: string[]; rows: string[][] };
    try {
      if (!/\.(xlsx|csv)$/i.test(file.name) || file.size > 10 * 1024 * 1024) throw new Error('Upload an .xlsx or CSV file smaller than 10 MB. Save legacy .xls files as .xlsx first.');
      parsed = /\.xlsx$/i.test(file.name) ? await readFinanceWorkbook(file) : parseCsv((await file.text()).replace(/^\uFEFF/, ''));
      if (parsed.rows.length > 20000 || parsed.headers.length > 100) throw new Error('Limit imports to 20,000 rows and 100 columns.');
    } catch (e) { alert(e instanceof Error ? e.message : 'Could not read the file.'); return; }
    const { headers, rows } = parsed;
    if (!headers.length || !rows.length) return alert('No data rows found. Upload an Excel (.xlsx) or CSV file.');
    setHeaders(headers); setRows(rows); setFileName(file.name); setDone(null);
    setType(guessType(file.name));
    // auto-map headers to canonical fields via aliases
    const m: Record<string, number> = {};
    headers.forEach((h, i) => {
      const norm = importHeader(h);
      for (const [field, aliases] of Object.entries(FIELD_ALIASES)) if (aliases.includes(norm) && !(field in m)) m[field] = i;
    });
    setMap(m);
  };

  const val = (row: string[], key: string) => { const index = fieldIdx(key); return index !== undefined ? (row[index] ?? '').trim() : ''; };

  const matchAccount = (raw: string) => exactImportAccount(raw, finAccounts);

  const run = async () => {
    if(!review||review.key!==settingsKey||!confirmed||review.issues.some(i=>i.level==='error'))return;
    setBusy(true);
    let context:Awaited<ReturnType<typeof fetchFinanceImportContext>>;
    let latest:ImportPreflight;
    try {
      context=await fetchFinanceImportContext();latest=makePlan(context);
      if(latest.issues.some(i=>i.level==='error')||JSON.stringify(latest)!==JSON.stringify({rows:review.rows,issues:review.issues,records:review.records})) {
        setReview({...latest,key:settingsKey});setConfirmed(false);setBusy(false);return;
      }
    } catch(e){setDone({ok:0,skipped:review.records,errors:[`Revalidation failed; nothing imported: ${(e as Error).message}`]});setBusy(false);return;}
    const rows=latest.rows;
    const finAccounts=context.accounts,finJournalEntries=context.entries,sites=context.sites;
    const matchAccount=(raw:string)=>exactImportAccount(raw,finAccounts);
    setReview(null);setConfirmed(false);
    const missing = fieldsFor(type).filter(f => f.required && fieldIdx(f.key) === undefined);
    if (missing.length) return alert(`Map required columns first: ${missing.map(f => f.label).join(', ')}`);
    setBusy(true); setDone(null);
    let ok = 0, skipped = 0; const errors: string[] = [];
    try {
      if (type === 'accounts') {
        const codes = rows.map(r => val(r, 'code'));
        if (codes.some(code => !code) || new Set(codes).size !== codes.length || rows.some(r => !val(r, 'name') || !val(r, 'type'))) { setDone({ ok: 0, skipped: rows.length, errors: ['No accounts imported: provide unique, nonblank codes, names and account types.'] }); return; }
        const known = new Map(finAccounts.map(a => [a.code, a.id]));
        // A header row naming itself as parent is a top-level account (Zoho convention) — clear it.
        const parentIdx = fieldIdx('parent');
        if (parentIdx !== undefined) rows.forEach(r => { if ((r[parentIdx] ?? '').trim() && (r[parentIdx] ?? '').trim() === val(r, 'code')) r[parentIdx] = ''; });
        let pending = [...rows];
        while (pending.length) {
          const ready = pending.filter(r => !val(r, 'parent') || known.has(val(r, 'parent')));
          if (!ready.length) {
            pending.forEach(r => { skipped++; errors.push(`${val(r, 'code')}: parent account missing or circular hierarchy`); });
            break;
          }
          pending = pending.filter(r => !ready.includes(r));
          for (const r of ready) {
            try {
              const accountType = importAccountType(val(r, 'type'));
              if (!accountType) throw new Error(`Unsupported account type: ${val(r, 'type')}. Use the account types in the template or chart-of-accounts screen.`);
              const id = await upsertFinAccount({ code: val(r, 'code'), name: val(r, 'name'), type: accountType, ...(fieldIdx('parent') !== undefined ? { parentId: known.get(val(r, 'parent')) ?? null } : {}) });
              known.set(val(r, 'code'), id); ok++;
            } catch (e) { skipped++; errors.push(`${val(r, 'name')}: ${(e as Error).message}`); throw e; }
          }
        }
      } else if (type === 'contacts') {
        for (const r of rows) {
          try { await createFinContact({ name: val(r, 'name'), type: (['vendor', 'both'].includes(val(r, 'type').toLowerCase() || options.contactType) ? val(r, 'type').toLowerCase() || options.contactType : 'customer') as 'customer' | 'vendor' | 'both', email: val(r, 'email') || undefined, phone: val(r, 'phone') || undefined, address: val(r,'address') || undefined, bankName: val(r, 'bankName') || undefined, bankAccountNo: val(r, 'bankNo') || undefined, bankCode: val(r, 'bankCode') || undefined }); ok++; }
          catch (e) { skipped++; errors.push(`${val(r, 'name')}: ${(e as Error).message}`); throw e; }
        }
      } else if (type === 'items') {
        for (const r of rows) {
          try { await upsertFinItem({ name: val(r, 'name'), description: val(r, 'desc') || undefined, price: Number(val(r, 'price').replace(/[^\d.]/g, '')) || 0, accountId: matchAccount(val(r, 'account')) }); ok++; }
          catch (e) { skipped++; errors.push(`${val(r, 'name')}: ${(e as Error).message}`); throw e; }
        }
      } else if (type === 'opening') {
        const offset = finAccounts.find(a => a.code === '2140' || /opening balance/i.test(a.name));
        if (!offset) { setDone({ ok: 0, skipped: rows.length, errors: ['Create an "Opening balance adjustments" account (code 2140) in the Chart of accounts first.'] }); return; }
        if (!validImportDate(openDate)) { setDone({ ok: 0, skipped: rows.length, errors: ['Set a valid opening-balance date (YYYY-MM-DD) first.'] }); return; }
        const lines: PostLine[] = [];
        for (const r of rows) {
          const aId = openingAccount(r), amt = openingAmt(r);
          if (!aId || !Number.isFinite(amt) || amt === 0) continue;
          lines.push({ accountId: aId, dr: amt > 0 ? amt : 0, cr: amt < 0 ? -amt : 0, memo: val(r, 'memo') || 'Opening balance' });
        }
        const net = lines.reduce((s, l) => s + (l.dr ?? 0) - (l.cr ?? 0), 0);
        lines.push({ accountId: offset.id, dr: net < 0 ? -net : 0, cr: net > 0 ? net : 0, memo: 'Opening balance offset' });
        try { await postJournal({ no: `OPEN-${openDate}`, source: 'journal', date: openDate, status: 'draft', ref: 'Opening balances — reconcile against Zoho closing trial balance before publishing', createdBy: me }, lines); ok = lines.length - 1; }
        catch (e) { skipped = rows.length; errors.push((e as Error).message); throw e; }
      } else {
        // group rows by journal number → one balanced entry per number
        const groups = new Map<string, string[][]>();
        rows.forEach(r => { const k = val(r, 'no') || `${val(r, 'date')}_${r.join('|')}`; groups.set(k, [...(groups.get(k) ?? []), r]); });
        for (const [no, gRows] of groups) {
          if (gRows.some(r => val(r, 'source') && !['journal','manual journal'].includes(val(r, 'source').toLowerCase()) || val(r, 'status') && !['draft','published'].includes(val(r, 'status').toLowerCase()))) { skipped++; errors.push(`${no}: only non-void manual journals may be imported; import sales/purchases through their own workflows`); continue; }
          const lines: PostLine[] = []; let unmapped = 0;
          for (const r of gRows) {
            const aId = matchAccount(val(r, 'account'));
            const rawSite = val(r, 'site').toLowerCase();
            const matches = sites.filter(s => s.id.toLowerCase() === rawSite || s.name.toLowerCase() === rawSite);
            if (rawSite && matches.length !== 1) { unmapped++; continue; }
            const dr = importMoney(val(r, 'dr')), cr = importMoney(val(r, 'cr'));
            if (!Number.isFinite(dr) || !Number.isFinite(cr) || dr < 0 || cr < 0 || dr > 0 && cr > 0) { unmapped++; continue; }
            if (!aId) { unmapped++; continue; }
            lines.push({ accountId: aId, dr, cr, memo: val(r, 'memo') || undefined, siteId: matches[0]?.id });
          }
          if (unmapped || !lines.length) { skipped++; errors.push(`${no}: entire journal skipped — invalid amount or account without an exact match`); continue; }
          const debitTotal = lines.reduce((s,l) => s + Math.round((l.dr ?? 0) * 100), 0);
          const creditTotal = lines.reduce((s,l) => s + Math.round((l.cr ?? 0) * 100), 0);
          if (lines.length < 2 || debitTotal <= 0 || debitTotal !== creditTotal) { skipped++; errors.push(`${no}: journal must contain at least two lines with equal positive debit/credit totals`); continue; }
          const date = val(gRows[0], 'date');
          if (!validImportDate(date) || gRows.some(r => !val(r, 'no') || val(r, 'date') !== date || val(r, 'ref') !== val(gRows[0], 'ref')) || finJournalEntries.some(e => e.source === 'journal' && e.status !== 'void' && e.no === no)) { skipped++; errors.push(`${no}: duplicate journal number, blank number or inconsistent/invalid date/reference (date must be YYYY-MM-DD)`); continue; }
          try {
            await postJournal({ no, source: 'journal', date, status: 'draft', ref: val(gRows[0], 'ref') || undefined, createdBy: me }, lines);
            ok++;
            if (unmapped) errors.push(`${no}: ${unmapped} line(s) skipped — account not in chart`);
          } catch (e) { skipped++; errors.push(`${no}: ${(e as Error).message}`); throw e; }
        }
      }
      setDone({ ok, skipped, errors });
    } catch(e) {
      setDone({ok,skipped:Math.max(0,latest.records-ok),errors:[...errors,`Stopped: ${(e as Error).message}. Earlier successful records remain saved; review the result before retrying. A file is not one atomic transaction.`]});
    } finally { setBusy(false); }
  };

  const requiredDone = fieldsFor(type).every(f => !f.required || fieldIdx(f.key) !== undefined);

  const accLabel = (id: string) => { const a = finAccounts.find(x => x.id === id); return a ? `${a.code} ${a.name}` : id; };
  const exportJournals = () => {
    const pub = finJournalEntries.filter(e => e.status !== 'void');
    const rows: (string | number | undefined)[][] = [];
    pub.forEach(e => finJournalLines.filter(l => l.entryId === e.id).forEach(l =>
      rows.push([e.date, e.no, accLabel(l.accountId), l.debit || '', l.credit || '', l.memo ?? e.notes ?? '', e.ref ?? '', e.source])));
    download(`journals-${new Date().toISOString().slice(0, 10)}.csv`, ['Journal Date', 'Journal Number', 'Account', 'Debit', 'Credit', 'Description', 'Reference Number', 'Source'], rows);
  };
  const exportDocs = () => {
    download(`documents-${new Date().toISOString().slice(0, 10)}.csv`, ['Date', 'Number', 'Type', 'Contact', 'Status', 'Total', 'Paid', 'Due Date'],
      finDocuments.map((d: FinDocument) => [d.date, d.no, d.kind, d.contactId ?? '', d.status, d.total, d.paid, d.dueDate ?? '']));
  };
  const exportTrialBalance = () => {
    const net = new Map<string, number>();
    finJournalEntries.filter(e => e.status === 'published').forEach(e =>
      finJournalLines.filter(l => l.entryId === e.id).forEach(l => net.set(l.accountId, (net.get(l.accountId) ?? 0) + l.debit - l.credit)));
    download(`trial-balance-${new Date().toISOString().slice(0, 10)}.csv`, ['Account Code', 'Account Name', 'Type', 'Debit', 'Credit'],
      finAccounts.filter(a => net.get(a.id)).map(a => [a.code, a.name, a.type, net.get(a.id)! > 0 ? net.get(a.id) : '', net.get(a.id)! < 0 ? -net.get(a.id)! : '']));
  };

  return (
    <div className="space-y-4">
      <fieldset disabled={busy} className="card p-5 space-y-4 min-w-0">
        <div>
          <h2 className="font-black text-slate-900">Reviewed Zoho / spreadsheet import</h2>
          <p className="text-xs text-slate-500 mt-1">Use an Excel (.xlsx) workbook with one populated worksheet, or comma-delimited UTF-8 CSV. Save .xls as .xlsx and formulas as values first. Map fields, resolve every extra column, then validate the entire file before any import writes. Other encodings, delimiters and report-style layouts require conversion first.</p>
          <p className="text-xs text-amber-700 mt-2">This screen imports accounts, contacts, items, manual journals and opening balances (one draft journal offset to Opening balance adjustments — reconcile against the Zoho closing trial balance before publishing). Use Linked document migration for invoices, bills, credits and allocated payments/receipts. Attachments and refunds need separate reviewed handling. Foreign-currency journals (e.g. USD) are supported: map Currency code and Exchange rate and each line converts to ₦ at its own rate. Do not import both a full ledger and its underlying documents or duplicate opening balances.</p>
          <Link className="btn-secondary mt-2 whitespace-normal" to="/finance/ledger/import/documents">Linked invoice / bill / payment migration →</Link>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-5 gap-2 items-end">
          <div><label className="label">Import type</label>
            <SearchableSelect className="select" value={type} onChange={e => setType(e.target.value as ImportType)}>
              <option value="journals">Manual journals (draft review)</option>
              <option value="opening">Opening balances (one draft journal)</option>
              <option value="accounts">Chart of accounts</option>
              <option value="contacts">Contacts</option>
              <option value="items">Items / services</option>
            </SearchableSelect>
          </div>
          <div className={type === 'opening' ? 'sm:col-span-2' : 'sm:col-span-2 md:col-span-3'}>
            <label className="label">Excel (.xlsx) or CSV file</label>
            <label className="btn-secondary w-full justify-center cursor-pointer">
              <FileUp size={14} className="flex-shrink-0" /><span className="min-w-0 break-all">{fileName || 'Choose Excel / CSV…'}</span>
              <input type="file" accept=".xlsx,.csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,text/csv" className="hidden" onChange={e => e.target.files?.[0] && void loadFile(e.target.files[0])} />
            </label>
          </div>
          {type === 'opening' && (
            <div><label className="label">Balances as of</label><input className="input" type="date" value={openDate} onChange={e => setOpenDate(e.target.value)} required /></div>
          )}
        </div>

        <button className="btn-secondary text-xs" onClick={() => void downloadFinanceWorkbook(`${type}-import-template`, fieldsFor(type).map(f => FIELD_ALIASES[f.key]?.[0] ?? f.label), []).catch(e => alert((e as Error).message))}>Download Excel import template</button>
        {rows.length > 0 && (
          <>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label className="label">Source date format<SearchableSelect className="select" value={options.dateFormat} onChange={e=>setOptions(o=>({...o,dateFormat:e.target.value as ImportOptions['dateFormat']}))}><option value="iso">YYYY-MM-DD</option><option value="dmy">Day / month / year</option><option value="mdy">Month / day / year</option><option value="named">Day Mon Year (20 Nov 2026)</option></SearchableSelect></label>
              <label className="label">Number format<SearchableSelect className="select" value={options.decimal} onChange={e=>setOptions(o=>({...o,decimal:e.target.value as ImportOptions['decimal']}))}><option value="dot">1,234.56 (decimal dot)</option><option value="comma">1.234,56 (decimal comma)</option></SearchableSelect></label>
              {type==='contacts'&&<label className="label">Default contact type if absent<SearchableSelect className="select" value={options.contactType} onChange={e=>setOptions(o=>({...o,contactType:e.target.value as ImportOptions['contactType']}))}><option value="">Choose explicitly…</option><option value="customer">Customer</option><option value="vendor">Vendor</option><option value="both">Both</option></SearchableSelect></label>}
              {type==='journals'&&<label className="flex items-center gap-2 text-xs"><input type="checkbox" checked={options.fillDown} onChange={e=>setOptions(o=>({...o,fillDown:e.target.checked}))} />Fill down journal header fields within a grouped entry (never account, amounts or facility)</label>}
            </div>
            <div className="p-3 bg-slate-50 rounded-xl space-y-2">
              <p className="text-[11px] font-bold uppercase text-slate-400">Column mapping — {rows.length} rows in <span className="break-all">{fileName}</span></p>
              <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-2">
                {fieldsFor(type).map(f => (
                  <div key={f.key}>
                    <label className="label">{f.label}{f.required ? ' *' : ''}</label>
                    <SearchableSelect className="select" value={fieldIdx(f.key) ?? ''} onChange={e => setMap(m => ({ ...m, [f.key]: e.target.value === '' ? -1 : Number(e.target.value) }))}>
                      <option value="">— skip —</option>
                      {headers.map((h, i) => <option key={i} value={i}>{h}</option>)}
                    </SearchableSelect>
                  </div>
                ))}
              </div>
              <div className="space-y-2">{headers.map((header,index)=>rows.some(r=>(r[index]??'').trim())&&!fieldsFor(type).some(f=>fieldIdx(f.key)===index)?<label key={index} className="label">Unmapped #{index+1}: {header||'(unnamed)'}<SearchableSelect className="select" value={actions[index]??''} onChange={e=>setActions(a=>({...a,[index]:e.target.value as ColumnActions[number]}))}><option value="">Needs review — blocks import</option><option value="ignore">Explicitly exclude (retain original file)</option>{['journals','items'].includes(type)&&<option value="description">Preserve as labelled description text</option>}</SearchableSelect></label>:null)}</div>
              {type === 'journals' && <p className="text-[11px] text-slate-500 bg-brand-50 rounded-lg px-3 py-2"><b>Foreign currency (USD, EUR…):</b> map <b>Currency code</b> and <b>Exchange rate</b> — each line converts to ₦ at its own rate and keeps a conversion note for audit. NGN rows use rate 1.</p>}
              {type === 'journals' && <p className="text-[11px] text-slate-400">Rows sharing a journal number are saved together as a draft for review before publishing. Use exact account codes (recommended) or unique account names and YYYY-MM-DD dates. Any invalid amount, facility or account rejects the entire journal, never just that line. Audit exports are not restore backups: automated sales/purchase journals and void journals cannot be imported here.</p>}
            </div>

            <div className="card overflow-hidden">
              <p className="px-4 py-2 text-[11px] font-bold uppercase text-slate-400 border-b border-slate-100">Preview (first 8 rows)</p>
              <div className="overflow-x-auto"><table className="w-full text-xs min-w-[560px]"><tbody>
                {(review?.key===settingsKey?review.rows:rows).slice(0, 8).map((r, i) => (
                  <tr key={i} className="border-b border-slate-50">{fieldsFor(type).map(f => <td key={f.key} className="px-3 py-1.5 text-slate-600 whitespace-nowrap max-w-52 truncate">{val(r, f.key)}</td>)}{type === 'journals' && <td className="px-3 py-1.5">{matchAccount(val(r, 'account')) ? <CheckCircle2 size={12} className="text-emerald-500" /> : <AlertCircle size={12} className="text-amber-500" />}</td>}</tr>
                ))}
              </tbody></table></div>
            </div>

            <button className="btn-secondary" disabled={busy||!requiredDone} onClick={()=>void validateFile()}>{busy?'Working…':'Validate entire file (no writes)'}</button>
            {review?.key===settingsKey&&<div className="p-3 bg-slate-50 rounded-xl space-y-2"><p className="font-bold text-sm">{review.records} records · {review.issues.filter(i=>i.level==='error').length} errors · {review.issues.filter(i=>i.level==='warning').length} review warnings</p><ul className="text-xs max-h-48 overflow-y-auto">{review.issues.slice(0,100).map((i,n)=><li key={n} className={i.level==='error'?'text-red-700':'text-amber-700'}>{i.row?`Row ${i.row}`:'File'}: {i.message}</li>)}</ul><button className="btn-secondary text-xs" onClick={()=>void downloadFinanceWorkbook('import-validation-report',['Row','Severity','Message'],review.issues.map(i=>[i.row||'File',i.level,i.message])).catch(e=>alert((e as Error).message))}>Download full validation report</button><label className="flex gap-2 items-start text-xs"><input type="checkbox" checked={confirmed} disabled={review.issues.some(i=>i.level==='error')} onChange={e=>setConfirmed(e.target.checked)} />I have retained the original export, reviewed the normalized preview, mappings and every warning/excluded field, and confirmed the accountant's cutover strategy. Custom description text is not a structured custom-field migration. Records save individually; a runtime failure may leave earlier successes saved.</label></div>}
            <div className="flex flex-wrap items-center gap-3">
              <button onClick={() => void run()} disabled={busy || !requiredDone || review?.key!==settingsKey || !confirmed || !!review?.issues.some(i=>i.level==='error')} className="btn-primary">
                {busy ? <Loader2 size={14} className="animate-spin" /> : <Upload size={14} />}
                Import {type === 'journals' ? 'journal entries' : type === 'opening' ? 'opening balances' : type}
              </button>
              {!requiredDone && <span className="text-xs text-amber-600">Map all * required columns to continue.</span>}
            </div>
          </>
        )}

        {done && (
          <div className={`p-4 rounded-xl border ${done.errors.length ? 'bg-amber-50 border-amber-200' : 'bg-emerald-50 border-emerald-200'}`}>
            <p className="font-bold text-sm">{done.ok} imported · {done.skipped} skipped</p>
            {done.errors.length > 0 && <ul className="text-xs mt-1 space-y-0.5 text-slate-600 max-h-40 overflow-y-auto">{done.errors.slice(0, 30).map((e, i) => <li key={i}>• {e}</li>)}</ul>}
          </div>
        )}
      </fieldset>

      <div className="card p-4 text-xs text-slate-500 space-y-1">
        <p className="font-bold text-slate-700">Import tips</p>
        <p>• <b>Manual journals only</b>: date, journal number, account and separate debit/credit columns. Full ledger reports, subtotals and automated invoice/bill/payment postings are not a document migration. Valid entries import as drafts for review.</p>
        <p>• Import the <b>chart of accounts first</b> so journal rows match accounts by name or code.</p>
        <p>• <b>Contacts and items</b>: duplicates and unsupported data block preflight rather than being merged or guessed. Columns can be mapped explicitly. Extra fields must be resolved; description preservation is plain labelled text, not new application fields. Review reports can be downloaded before import.</p>
      </div>

      {/* ---------- BANK STATEMENT MATCHING ---------- */}
      <div className="card p-5 space-y-3">
        <h2 className="font-black text-slate-900">Match a bank statement</h2>
        <p className="text-xs text-slate-500">Upload the bank's Excel (.xlsx) or CSV export — each row is matched against entries posted to your bank/cash accounts by amount and date.</p>
        <input type="file" accept=".xlsx,.csv,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" className="input" onChange={async e => {
          const file = e.target.files?.[0]; if (!file) return;
          let parsed: { headers: string[]; rows: string[][] };
          try { parsed = /\.xlsx$/i.test(file.name) ? await readFinanceWorkbook(file) : parseCsv(await file.text()); }
          catch (err) { alert(err instanceof Error ? err.message : 'Could not read bank statement.'); return; }
          const { headers, rows } = parsed;
          const hLower = headers.map(h => h.toLowerCase());
          const ai = hLower.findIndex(h => /amount|credit|debit|value/.test(h));
          const di = hLower.findIndex(h => /date/.test(h));
          const ni = hLower.findIndex(h => /descr|narrat|particular|ref/.test(h));
          const bankIds = new Set(finAccounts.filter(a => ['Cash', 'Bank'].includes(a.type)).map(a => a.id));
          const ledger = finJournalLines.filter(l => bankIds.has(l.accountId));
          const res = rows.map(r => {
            const amt = Number((r[ai] ?? '0').replace(/[^0-9.-]/g, ''));
            const date = r[di] ?? '';
            const ref = r[ni] ?? '';
            const hit = ledger.find(l => {
              const e = finJournalEntries.find(x => x.id === l.entryId);
              return e && Math.abs((l.debit || l.credit) - Math.abs(amt)) < 0.01 && (!date || e.date === date);
            });
            return { amt, date, ref, matched: !!hit };
          });
          setBankMatch(res);
        }} />
        {bankMatch && (
          <div>
            <p className="text-xs font-bold text-slate-600 mb-1">{bankMatch.filter(r => r.matched).length} matched · {bankMatch.filter(r => !r.matched).length} unmatched</p>
            <div className="max-h-64 overflow-y-auto divide-y divide-slate-50 border border-slate-100 rounded-lg">
              {bankMatch.map((r, i) => (
                <div key={i} className="px-3 py-1.5 flex items-center gap-3 text-xs">
                  <span className={r.matched ? 'text-emerald-600 font-bold' : 'text-amber-600 font-bold'}>{r.matched ? '✓ matched' : '⚠ unmatched'}</span>
                  <span className="text-slate-400">{r.date}</span>
                  <span className="flex-1 text-slate-600 truncate">{r.ref}</span>
                  <span className="font-bold tabular-nums">₦{r.amt.toLocaleString('en-NG')}</span>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* ---------- ZOHO BOOKS EXPORT ---------- */}
      <div className="card p-5 space-y-3" aria-label="Zoho Books export">
        <h2 className="font-black text-slate-900">Export for Zoho Books</h2>
        <p className="text-xs text-slate-500">Import <b>Bills</b> first, then <b>Payments Made</b>. Each approved PO is one bill for its full amount. Every instalment, including part payments, is a payment applied to that bill — never a new bill. Use the date range to export only new entries and avoid duplicates in Zoho.</p>
        {facilityFinance.error && <p role="alert" className="text-xs text-red-600">Could not load payments: {facilityFinance.error}</p>}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-w-md">
          <div><label className="label" htmlFor="zoho-from">From</label><input id="zoho-from" className="input" type="date" value={zohoFrom} onChange={e => setZohoFrom(e.target.value)} /></div>
          <div><label className="label" htmlFor="zoho-to">To</label><input id="zoho-to" className="input" type="date" value={zohoTo} min={zohoFrom || undefined} onChange={e => setZohoTo(e.target.value)} /></div>
        </div>
        <div className="flex gap-2 flex-wrap">
          <button className="btn-secondary text-xs" disabled={facilityFinance.loading} onClick={() => downloadCsv(`zoho-bills-${zohoSuffix}.csv`, ZOHO_BILL_HEADERS, zoho.bills)}><Download size={13} />1. Bills ({zoho.bills.length})</button>
          <button className="btn-secondary text-xs" disabled={facilityFinance.loading || !!facilityFinance.error} onClick={() => downloadCsv(`zoho-payments-made-${zohoSuffix}.csv`, ZOHO_PAYMENT_HEADERS, zoho.payments)}><Download size={13} />2. Payments made ({zoho.payments.length})</button>
        </div>
        <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900 space-y-1.5" aria-label="Before importing into Zoho">
          <p className="font-bold">Before importing into Zoho</p>
          <ol className="list-decimal pl-4 space-y-1">
            <li><b>Import order:</b> import the Bills file first, then Payments Made, so each payment can find its bill by Bill Number (the PO number).</li>
            <li><b>Withholding tax:</b> each payment row has Amount (cash paid), Withholding Tax, and Amount Applied to Bill (the gross total). Map the Withholding Tax column to your Zoho tax setup once during import and confirm the bill’s Balance Due is reduced by the gross amount.</li>
            <li><b>Location:</b> Propel facility names (Facility column) differ from Zoho locations such as “Space and Array Ltd - OSD Operation”. Choose the correct Zoho location on the import screen.</li>
            <li><b>Existing Zoho records are not changed.</b> Any part payment previously entered as a separate bill must be corrected manually in Zoho. Export with a date range starting after your last import to avoid duplicates.</li>
          </ol>
          <p className="text-amber-800">Bill dates use the PO issue date (Nigeria time). In Propel’s own ledger the bill is dated with its first payment, so closed periods are never changed.</p>
        </div>
      </div>

      {/* ---------- EXPORT ---------- */}
      <div className="card p-5 space-y-3">
        <h2 className="font-black text-slate-900">Export Excel / CSV</h2>
        <label className="label">File format<SearchableSelect className="select" value={exportFormat} onChange={e => setExportFormat(e.target.value as 'xlsx' | 'csv')}><option value="xlsx">Excel (.xlsx)</option><option value="csv">CSV</option></SearchableSelect></label>
        <button className="btn-secondary text-xs" onClick={() => download('chart-of-accounts', ['Account Code', 'Account Name', 'Account Type', 'Parent Account Code'], finAccounts.map(a => [a.code, a.name, a.type, finAccounts.find(p => p.id === a.parentId)?.code ?? '']))}>Export chart of accounts</button>
        <button className="btn-secondary text-xs" onClick={() => download('contacts', ['Contact Name', 'Type', 'Email', 'Phone', 'Bank Name', 'Account Number', 'Bank Code'], finContacts.map(c => [c.name, c.type, c.email, c.phone, c.bankName, c.bankAccountNo, c.bankCode]))}>Export contacts</button>
        <button className="btn-secondary text-xs" onClick={() => download('items', ['Item Name', 'Description', 'Rate', 'Account Code'], finItems.map(i => [i.name, i.description, i.price, finAccounts.find(a => a.id === i.accountId)?.code ?? '']))}>Export items / services</button>
        <p className="text-xs text-slate-500">Download Excel workbooks or CSV files using the selected format.</p>
        <div className="flex gap-2 flex-wrap">
          <button className="btn-secondary text-xs" onClick={() => exportJournals()}><Download size={13} />Journal entries ({finJournalEntries.length})</button>
          <button className="btn-secondary text-xs" onClick={() => exportDocs()}><Download size={13} />Documents ({finDocuments.length})</button>
          <button className="btn-secondary text-xs" onClick={() => exportTrialBalance()}><Download size={13} />Trial balance</button>
        </div>
      </div>
    </div>
  );
}
