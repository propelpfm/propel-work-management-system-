import { useState } from 'react';
import { useStore, reportSaveError } from '../../store/useStore';
import { auditExport, auditCsv, type AuditKind } from '../../lib/accountingAudit';
import { downloadFinanceWorkbook } from '../../lib/financeWorkbook';
import { fetchAccountingAuditData } from '../../lib/db';
import { ppmToday } from '../../lib/ppmMonitoring';
import { SearchableSelect } from '../../components/shared/SearchableSelect';

export default function AccountingAuditExport({initialKind='journals'}: {initialKind?: AuditKind}) {
  const { sites } = useStore();
  const [kind,setKind]=useState<AuditKind>(initialKind);
  const [from,setFrom]=useState(()=>`${ppmToday().slice(0,4)}-01-01`);
  const [to,setTo]=useState(()=>ppmToday());
  const [siteId,setSiteId]=useState('');
  const [status,setStatus]=useState<'published'|'all'>('published');
  const [format,setFormat]=useState<'xlsx'|'csv'>('xlsx');
  const [busy,setBusy]=useState(false);
  const [preview,setPreview]=useState<{ key:string; headers:string[]; rows:(string|number|undefined)[][] }|null>(null);
  const filterKey=JSON.stringify([kind,from,to,siteId,status]);
  const labels: Record<AuditKind,string>={accounts:'Chart of accounts',journals:'Journal detail',ledger:'General ledger with opening/closing balances',trial:'Trial balance (as of end date)',pl:'Profit & loss — monthly',bs:'Balance sheet (as of end date)',documents:'Sales/purchase document register',activity:'Finance activity log',evidence:'Journal evidence index'};
  const prepare=async(download:boolean)=>{
    setBusy(true);
    try {
      const data=await fetchAccountingAuditData();
      const output=auditExport(kind,data,{from,to,siteId,status});
      setPreview({key:filterKey,...output});
      if(!download)return;
      const name=`propel-${kind}-${siteId||'all-facilities'}-${from||'start'}-${to||'latest'}`;
      if(format==='xlsx') await downloadFinanceWorkbook(name,output.headers,output.rows,{Report:labels[kind],From:from||'Beginning',To:to||'Latest',Facility:sites.find(s=>s.id===siteId)?.name||'All facilities',Status:kind==='journals'||kind==='evidence'?status:'Financial reports: published only; registers: all statuses',Currency:'NGN',Generated:new Date().toLocaleString('en-GB',{timeZone:'Africa/Lagos'})+' Africa/Lagos',Rows:String(output.rows.length)});
      else { const url=URL.createObjectURL(new Blob([auditCsv(output.headers,output.rows)],{type:'text/csv;charset=utf-8'})); const a=document.createElement('a'); a.href=url;a.download=name+'.csv';a.click();URL.revokeObjectURL(url); }
    } catch(e){reportSaveError(e);} finally{setBusy(false);}
  };
  return <section className="card p-4 space-y-3" aria-label="Accounting audit export"><h2 className="font-bold">Auditor downloads · Excel / CSV</h2><p className="text-xs text-slate-500">Downloads fetch all accessible records, not just the dashboard cache. Financial reports use published entries only. Trial balance and balance sheet are cumulative through the end date; P&amp;L uses the selected period. Close the relevant period before final audit downloads. Chart of accounts is organisation-wide; activity requires All facilities. Untagged postings appear only in All facilities. Evidence index lists private file paths, not public download links.</p><div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
    <label className="label">Download<SearchableSelect className="select" value={kind} onChange={e=>setKind(e.target.value as AuditKind)}>{Object.entries(labels).map(([id,label])=><option key={id} value={id}>{label}</option>)}</SearchableSelect></label>
    <label className="label">From<input className="input" type="date" value={from} onChange={e=>setFrom(e.target.value)} /></label><label className="label">To / as of<input className="input" type="date" value={to} onChange={e=>setTo(e.target.value)} /></label>
    <label className="label">Facility<SearchableSelect className="select" value={siteId} onChange={e=>setSiteId(e.target.value)}><option value="">All facilities</option>{sites.map(s=><option key={s.id} value={s.id}>{s.name}</option>)}</SearchableSelect></label>
    <label className="label">Journal status<SearchableSelect className="select" value={status} onChange={e=>setStatus(e.target.value as 'published'|'all')}><option value="published">Published only</option><option value="all">All statuses (journal detail / evidence)</option></SearchableSelect></label>
    <label className="label">Format<SearchableSelect className="select" value={format} onChange={e=>setFormat(e.target.value as 'xlsx'|'csv')}><option value="xlsx">Excel (.xlsx)</option><option value="csv">CSV</option></SearchableSelect></label>
    <div className="flex gap-2 items-end"><button disabled={busy||!!(from&&to&&from>to)} className="btn-secondary" onClick={()=>void prepare(false)}>Run report</button><button disabled={busy||!!(from&&to&&from>to)} className="btn-primary" onClick={()=>void prepare(true)}>{busy?'Preparing…':'Download'}</button></div>
  </div>{preview?.key===filterKey&&<div><p className="text-xs text-slate-500 mb-2">{preview.rows.length} rows · Preview shows the first 100 rows; downloads contain all rows. Account balances are direct postings, not double-counted parent rollups.</p><div className="tbl-wrap" tabIndex={0} role="region" aria-label="Audit report preview"><table className="w-full text-sm"><thead><tr>{preview.headers.map((h,i)=><th className="text-left whitespace-nowrap p-2" key={i}>{h}</th>)}</tr></thead><tbody>{preview.rows.slice(0,100).map((row,i)=><tr key={i}>{row.map((cell,j)=><td className="whitespace-nowrap p-2" key={j}>{typeof cell==='number'?cell.toLocaleString('en-NG',{maximumFractionDigits:2}):cell}</td>)}</tr>)}</tbody></table></div></div>}</section>;
}
