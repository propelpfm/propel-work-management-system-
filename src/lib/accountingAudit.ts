import type { FinAccount, FinJournalEntry, FinJournalLine, FinDocument, FinActivity, Site } from '../types';
import { balanceSheetRows, profitLossRows, statementExportRows } from './financialStatements';

export type AuditKind = 'accounts' | 'journals' | 'ledger' | 'trial' | 'pl' | 'bs' | 'documents' | 'activity' | 'evidence';
export type AuditCell = string | number | undefined;
export interface AuditData { accounts: FinAccount[]; entries: FinJournalEntry[]; lines: FinJournalLine[]; documents: FinDocument[]; activity: FinActivity[]; sites: Site[] }
export interface AuditFilter { from: string; to: string; siteId: string; status: 'published' | 'all' }
const income = ['Income', 'Other Income'];
const expense = ['Cost of Goods Sold', 'Expense', 'Other Expense'];
const debitTypes = ['Cash', 'Bank', 'Accounts Receivable', 'Other Current Asset', 'Fixed Asset', ...expense];
const cents = (value: number) => Math.round(value * 100);

export function auditExport(kind: AuditKind, data: AuditData, filter: AuditFilter): { headers: string[]; rows: AuditCell[][] } {
  if (filter.from && filter.to && filter.from > filter.to) throw new Error('Start date must not be after end date.');
  const inPeriod = (value: string) => {
    const date=value.length>10 ? new Intl.DateTimeFormat('en-CA',{timeZone:'Africa/Lagos',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date(value)) : value;
    return (!filter.from || date >= filter.from) && (!filter.to || date <= filter.to);
  };
  const byAccount = new Map(data.accounts.map(a => [a.id, a]));
  const docs = new Map(data.documents.map(d => [d.id, d]));
  const byEntry = new Map(data.entries.map(e => [e.id, e]));
  const site = (id?: string) => data.sites.find(s => s.id === id)?.name ?? id ?? '';
  const lineSite = (l: FinJournalLine) => l.siteId ?? docs.get(byEntry.get(l.entryId)?.sourceId ?? '')?.siteId;
  const eligible = data.lines.filter(l => {
    const entry = byEntry.get(l.entryId);
    return entry && (!filter.siteId || lineSite(l) === filter.siteId);
  });
  const posted = eligible.filter(l => byEntry.get(l.entryId)?.status === 'published');
  const journalLines = eligible.filter(l => {
    const e = byEntry.get(l.entryId)!;
    return inPeriod(e.date) && (filter.status === 'all' || e.status === 'published');
  }).sort((a, b) => {
    const x = byEntry.get(a.entryId)!; const y = byEntry.get(b.entryId)!;
    return x.date.localeCompare(y.date) || x.no.localeCompare(y.no) || a.id.localeCompare(b.id);
  });
  const balances = (before = false) => {
    const result = new Map<string, number>();
    posted.forEach(l => {
      const date = byEntry.get(l.entryId)!.date;
      if (before ? !!filter.from && date < filter.from : (!filter.to || date <= filter.to)) result.set(l.accountId, (result.get(l.accountId) ?? 0) + cents(l.debit) - cents(l.credit));
    });
    return result;
  };
  const closing = balances();
  const opening = balances(true);
  if (kind === 'accounts') return { headers: ['Account Code', 'Account Name', 'Account Type', 'Parent Account Code', 'Locked'], rows: data.accounts.map(a => [a.code, a.name, a.type, byAccount.get(a.parentId ?? '')?.code ?? '', String(a.locked)]) };
  if (kind === 'journals') return { headers: ['Journal Date', 'Journal Number', 'Account Code', 'Account Name', 'Debit', 'Credit', 'Description', 'Reference', 'Status', 'Source', 'Facility', 'Created By', 'Created At', 'Reversal Of', 'Publish On', 'Evidence Count', 'Journal ID', 'Line ID'], rows: journalLines.map(l => {
    const e = byEntry.get(l.entryId)!; const a = byAccount.get(l.accountId);
    return [e.date,e.no,a?.code,a?.name,l.debit,l.credit,l.memo ?? e.notes,e.ref,e.status,e.source,site(lineSite(l)),e.createdBy,e.createdAt,byEntry.get(e.reversalOf ?? '')?.no,e.publishOn,e.attachments?.length ?? 0,e.id,l.id];
  }) };
  if (kind === 'ledger') {
    const rows: AuditCell[][] = [];
    data.accounts.forEach(a => {
      const lines = journalLines.filter(l => l.accountId === a.id && byEntry.get(l.entryId)?.status === 'published');
      let balance = opening.get(a.id) ?? 0;
      if (!lines.length && !balance) return;
      rows.push([a.code,a.name,filter.from,'Opening balance','','',0,0,balance/100,'']);
      lines.forEach(l => { const e = byEntry.get(l.entryId)!; balance += cents(l.debit)-cents(l.credit); rows.push([a.code,a.name,e.date,e.no,e.ref,l.memo,l.debit,l.credit,balance/100,site(lineSite(l))]); });
      rows.push([a.code,a.name,filter.to,'Closing balance','','',0,0,balance/100,'']);
    });
    return { headers: ['Account Code','Account Name','Date','Journal / Row','Reference','Description','Debit','Credit','Running Balance (DR positive)','Facility'], rows };
  }
  if (kind === 'trial') {
    const rows: AuditCell[][] = data.accounts.map(a => { const v=closing.get(a.id) ?? 0; return [a.code,a.name,a.type,Math.max(v,0)/100,Math.max(-v,0)/100]; });
    rows.push(['','TOTAL','',rows.reduce((s,r)=>s+cents(Number(r[3])),0)/100,rows.reduce((s,r)=>s+cents(Number(r[4])),0)/100]);
    return { headers: ['Account Code','Account Name','Type','Debit','Credit'], rows };
  }
  if (kind === 'pl') {
    if (!filter.from || !filter.to) throw new Error('Choose both start and end dates for a monthly profit & loss report.');
    const periods: string[] = [];
    const from = filter.from;
    const to = filter.to;
    for (let y=Number(from.slice(0,4)),m=Number(from.slice(5,7)); `${y}-${String(m).padStart(2,'0')}` <= to.slice(0,7); m===12 ? (y++,m=1) : m++) {
      if (periods.length>=120) throw new Error('Limit monthly P&L to 10 years.');
      periods.push(`${y}-${String(m).padStart(2,'0')}`);
    }
    const accounts=data.accounts.filter(a=>income.includes(a.type)||expense.includes(a.type));
    const monthly=new Map<string,number>();
    posted.forEach(l=>{
      const date=byEntry.get(l.entryId)!.date;
      const type=byAccount.get(l.accountId)?.type??'';
      if(date<from||date>to||!income.includes(type)&&!expense.includes(type))return;
      const key=`${l.accountId}:${date.slice(0,7)}`;
      const value=income.includes(type)?cents(l.credit)-cents(l.debit):cents(l.debit)-cents(l.credit);
      monthly.set(key,(monthly.get(key)??0)+value);
    });
    const amountOf=(a:FinAccount)=>{ const values=periods.map(p=>(monthly.get(`${a.id}:${p}`)??0)/100); return [...values,values.reduce((s,v)=>s+cents(v),0)/100]; };
    const statement=profitLossRows(accounts,amountOf,periods.length+1);
    return { headers:['Account Code','Account',...periods,'Total'],rows:statementExportRows(statement.rows) };
  }
  if (kind === 'bs') {
    const retained=data.accounts.filter(a=>income.includes(a.type)||expense.includes(a.type)).reduce((s,a)=>s-(closing.get(a.id) ?? 0),0)/100;
    const statement=balanceSheetRows(data.accounts.filter(a=>!income.includes(a.type)&&!expense.includes(a.type)),a=>[(closing.get(a.id) ?? 0)*(debitTypes.includes(a.type)?1:-1)/100],[retained]);
    const rows: AuditCell[][]=statementExportRows(statement.rows);
    rows.push(['','Balance check: assets less liabilities and equity',statement.difference[0]]);
    return {headers:['Account Code','Account','Balance as of end date'],rows};
  }
  if (kind === 'documents') return { headers:['Date','Number','Type','Status','Facility','Total','Paid','Due Date','Document ID'],rows:data.documents.filter(d=>d.kind!=='lock'&&inPeriod(d.date)&&(!filter.siteId||d.siteId===filter.siteId)).map(d=>[d.date,d.no,d.kind,d.status,site(d.siteId),d.total,d.paid,d.dueDate,d.id]) };
  if (kind === 'evidence') {
    const ids=new Set(journalLines.map(l=>l.entryId));
    return {headers:['Journal','Date','File Name','Private Object Path','Journal ID'],rows:data.entries.filter(e=>ids.has(e.id)).flatMap(e=>(e.attachments??[]).map(a=>[e.no,e.date,a.name,a.path,e.id]))};
  }
  if (filter.siteId) throw new Error('Activity records are organisation-wide. Select All facilities to export activity.');
  return {headers:['Timestamp','Actor','Action','Reference'],rows:data.activity.filter(a=>inPeriod(a.at)).map(a=>[a.at,a.actor,a.action,a.ref])};
}

export function auditCsv(headers: string[], rows: AuditCell[][]) {
  const escape=(value: AuditCell)=>{ const text=String(value ?? ''); return `"${(typeof value==='string' && /^[\s]*[=+\-@]/.test(text) ? "'"+text : text).replace(/"/g,'""')}"`; };
  return '\uFEFF'+[headers,...rows].map(row=>row.map(escape).join(',')).join('\r\n');
}
