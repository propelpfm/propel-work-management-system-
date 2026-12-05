import { useEffect, useState } from 'react';
import { supabase } from '../../lib/supabase';
import { reportSaveError, useStore } from '../../store/useStore';
import { ppmToday } from '../../lib/ppmMonitoring';
import { SearchableSelect } from '../../components/shared/SearchableSelect';

interface Lock { section: string; locked_until: string; active: boolean; reason: string }
export default function SectionLocks() {
  const { finDocuments }=useStore();
  const [locks,setLocks]=useState<Lock[]>([]);
  const [section,setSection]=useState('sales');
  const [date,setDate]=useState('');
  const [reason,setReason]=useState('');
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  const load=async()=>{ const {data,error}=await supabase.from('fin_period_locks').select('*'); if(error){setError(error.message);return;} setLocks(data??[]);setError(''); };
  useEffect(()=>{void load();},[]);
  const save=async(active:boolean)=>{
    setBusy(true);
    try {const {error}=await supabase.rpc('set_fin_section_lock',{p_section:section,p_date:date||ppmToday(),p_active:active,p_reason:reason});if(error)throw error;await load();setReason('');}catch(e){reportSaveError(e);}finally{setBusy(false);}
  };
  const labels: Record<string,string>={all:'All accounting',sales:'Sales',purchases:'Purchases',banking:'Banking',accounts:'Accounts / manual journals'};
  return <section className="card p-5 space-y-3"><h2 className="font-bold">Sectional transaction locking</h2><p className="text-xs text-slate-500">Lock transactions dated on or before a date. Each section has its own date. All-accounting and legacy global locks still take precedence. This freezes transactions, not the chart of accounts or read-only exports. Unlocking never makes posted journals freely editable.</p>
    {error&&<p role="alert" className="text-red-600">{error}</p>}
    <div className="table-scroll"><table className="w-full text-sm"><thead><tr><th>Section</th><th>Lock date</th><th>Reason</th></tr></thead><tbody>{Object.entries(labels).map(([id,label])=>{const lock=locks.find(l=>l.section===id&&l.active);return <tr key={id}><td>{label}</td><td>{lock?.locked_until??'Not independently locked'}</td><td>{lock?.reason??''}</td></tr>;})}</tbody></table></div>
    {finDocuments.filter(d=>d.kind==='lock'&&d.status!=='void').map(d=><div key={d.id} className="flex flex-wrap items-center gap-3 text-sm">Legacy global lock through {d.date}<button disabled={busy} className="btn-secondary text-xs" onClick={async()=>{const why=window.prompt('Reason for removing the legacy global lock');if(!why?.trim())return;setBusy(true);try{const {error}=await supabase.rpc('unlock_fin_legacy_lock',{p_id:d.id,p_reason:why});if(error)throw error;await load();}catch(e){reportSaveError(e);}finally{setBusy(false);}}}>Unlock legacy lock</button></div>)}
    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3"><label className="label">Section<SearchableSelect className="select" value={section} onChange={e=>setSection(e.target.value)}>{Object.entries(labels).map(([id,label])=><option key={id} value={id}>{label}</option>)}</SearchableSelect></label><label className="label">Through date<input className="input" type="date" value={date} onChange={e=>setDate(e.target.value)} /></label><label className="label">Reason<input className="input" value={reason} onChange={e=>setReason(e.target.value)} /></label><div className="flex gap-2 items-end"><button className="btn-primary" disabled={busy||!date||reason.trim().length<3} onClick={()=>void save(true)}>Set lock</button><button className="btn-secondary" disabled={busy||!!error||!locks.some(l=>l.section===section&&l.active)||reason.trim().length<3} onClick={()=>{if(window.confirm(`Unlock ${labels[section]}? Other locks still apply.`))void save(false);}}>Unlock section</button></div></div>
  </section>;
}
