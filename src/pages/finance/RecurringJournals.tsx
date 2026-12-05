import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { fetchRecurringJournalWorkspace, saveRecurringJournal, generateRecurringJournals } from '../../lib/db';
import { importMoney } from '../../lib/financeImportValidation';
import { ppmToday } from '../../lib/ppmMonitoring';
import type { RecurringJournalWorkspace, RecurringManualJournal } from '../../types';
import { SearchableSelect } from '../../components/shared/SearchableSelect';

type Form = Omit<RecurringManualJournal,'lines'> & { lines: {accountId:string;dr:string;cr:string;memo:string;siteId:string;contactId:string}[] };
const blankLine=()=>({accountId:'',dr:'',cr:'',memo:'',siteId:'',contactId:''});
const toForm=(t:RecurringManualJournal):Form=>({...t,lines:t.lines.map(l=>({accountId:l.accountId,dr:String(l.dr||''),cr:String(l.cr||''),memo:l.memo??'',siteId:l.siteId??'',contactId:l.contactId??''}))});

export default function RecurringJournals(){
  const [data,setData]=useState<RecurringJournalWorkspace|null>(null);
  const [form,setForm]=useState<Form|null>(null);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  const [message,setMessage]=useState('');
  useEffect(()=>{let alive=true;void fetchRecurringJournalWorkspace().then(d=>{if(alive)setData(d);}).catch(e=>{if(alive)setError(e.message);});return()=>{alive=false;};},[]);
  const refresh=async()=>setData(await fetchRecurringJournalWorkspace());
  const act=async(work:()=>Promise<void>)=>{setBusy(true);setError('');setMessage('');try{await work();await refresh();}catch(e){setError((e as Error).message);}finally{setBusy(false);}};
  const editLine=(index:number,key:keyof Form['lines'][number],value:string)=>setForm(f=>f?{...f,lines:f.lines.map((l,i)=>i===index?{...l,[key]:value}:l)}:f);
  const save=()=>void act(async()=>{
    if(!form)return;
    const lines=form.lines.map(l=>({accountId:l.accountId,dr:importMoney(l.dr),cr:importMoney(l.cr),memo:l.memo||undefined,siteId:l.siteId||undefined,contactId:l.contactId||undefined}));
    if(lines.some(l=>!Number.isFinite(l.dr)||!Number.isFinite(l.cr)))throw new Error('Enter non-negative amounts with at most two decimals.');
    await saveRecurringJournal({...form,lines});setForm(null);setMessage('Schedule saved. Existing generated journals have not been changed.');
  });
  return <div className="space-y-4">
    <div className="card p-5 space-y-3"><h2 className="font-black text-xl">Recurring manual journals</h2><p className="text-sm text-slate-500">Advanced accounting · Nigeria calendar · NGN. Generate balanced journals weekly, monthly, quarterly or yearly. Draft is the default; choose automatic publication only after accountant approval.</p><p className="text-xs text-amber-700">One overdue occurrence per schedule per run (up to 200 schedules). Repeated runs catch up using original dates. Locked periods stay blocked, never silently redated. Month-end schedules retain their original day, including leap years. The server job must be verified at deployment.</p>
      <div className="flex flex-wrap gap-2"><button className="btn-primary" disabled={busy||!data} onClick={()=>setForm({id:crypto.randomUUID(),version:0,name:'',frequency:'monthly',nextRun:ppmToday(),endDate:'',postingMode:'draft',active:true,lines:[blankLine(),blankLine()]})}>New recurring journal</button><button className="btn-secondary" disabled={busy||!data} onClick={()=>void act(async()=>{const count=await generateRecurringJournals();setMessage(`${count} occurrence(s) generated. Review blocked schedules below.`);})}>Generate due journals</button><button className="btn-secondary" disabled={busy} onClick={()=>void act(async()=>{})}>Refresh</button><Link className="btn-secondary" to="/finance/ledger/journals">Manual journals / publish drafts</Link></div>
    </div>
    {error&&<div role="alert" className="card p-4 text-sm text-red-700 break-words">{error}</div>}
    {message&&<div role="status" className="card p-4 text-sm text-emerald-700">{message}</div>}
    {form&&<fieldset disabled={busy} className="card p-4 space-y-4 min-w-0"><h3 className="font-bold">{form.version?'Edit schedule':'New schedule'}</h3>
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
        <label className="label">Name<input className="input" maxLength={200} value={form.name} onChange={e=>setForm({...form,name:e.target.value})}/></label>
        <label className="label">Frequency<SearchableSelect className="select" value={form.frequency} onChange={e=>setForm({...form,frequency:e.target.value as Form['frequency']})}>{['weekly','monthly','quarterly','yearly'].map(f=><option key={f}>{f}</option>)}</SearchableSelect></label>
        <label className="label">Next occurrence<input className="input" type="date" value={form.nextRun} onChange={e=>setForm({...form,nextRun:e.target.value})}/></label>
        <label className="label">End date (optional)<input className="input" type="date" value={form.endDate??''} onChange={e=>setForm({...form,endDate:e.target.value})}/></label>
        <label className="label">Generated journal status<SearchableSelect className="select" value={form.postingMode} onChange={e=>setForm({...form,postingMode:e.target.value as Form['postingMode']})}><option value="draft">Draft — review before publishing</option><option value="published">Automatically published when due</option></SearchableSelect></label>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={form.active} onChange={e=>setForm({...form,active:e.target.checked})}/>Active schedule</label>
      </div>
      <p className="text-xs text-slate-500">Changes affect future occurrences only. A stale schedule version is rejected; refresh and reopen it before applying your changes. A facility/contact is line-specific and never inferred.</p>
      <div className="overflow-x-auto"><table className="w-full text-xs min-w-[680px]"><thead><tr>{['Account','Debit','Credit','Description','Facility','Contact',''].map((h,i)=><th className="p-2 text-left" key={i}>{h}</th>)}</tr></thead><tbody>{form.lines.map((l,i)=><tr key={i}>
        <td className="p-1 min-w-48"><SearchableSelect className="select" aria-label={`Account line ${i+1}`} value={l.accountId} onChange={e=>editLine(i,'accountId',e.target.value)}><option value="">Choose account…</option>{data?.accounts.map(a=><option key={a.id} value={a.id}>{a.code} · {a.name}</option>)}</SearchableSelect></td>
        <td className="p-1 min-w-28"><input className="input" aria-label={`Debit line ${i+1}`} inputMode="decimal" value={l.dr} onChange={e=>editLine(i,'dr',e.target.value)}/></td><td className="p-1 min-w-28"><input className="input" aria-label={`Credit line ${i+1}`} inputMode="decimal" value={l.cr} onChange={e=>editLine(i,'cr',e.target.value)}/></td>
        <td className="p-1 min-w-40"><input className="input" aria-label={`Description line ${i+1}`} value={l.memo} onChange={e=>editLine(i,'memo',e.target.value)}/></td>
        <td className="p-1 min-w-40"><SearchableSelect className="select" aria-label={`Facility line ${i+1}`} value={l.siteId} onChange={e=>editLine(i,'siteId',e.target.value)}><option value="">Untagged / all facilities only</option>{data?.sites.map(s=><option key={s.id} value={s.id}>{s.name}</option>)}</SearchableSelect></td>
        <td className="p-1 min-w-40"><SearchableSelect className="select" aria-label={`Contact line ${i+1}`} value={l.contactId} onChange={e=>editLine(i,'contactId',e.target.value)}><option value="">No contact</option>{data?.contacts.map(c=><option key={c.id} value={c.id}>{c.name}</option>)}</SearchableSelect></td><td className="p-1"><button className="btn-secondary" onClick={()=>setForm({...form,lines:form.lines.filter((_,n)=>n!==i)})}>Remove</button></td>
      </tr>)}</tbody></table></div>
      <div className="flex flex-wrap gap-2"><button className="btn-secondary" onClick={()=>setForm({...form,lines:[...form.lines,blankLine()]})}>Add line</button><button className="btn-primary" onClick={save}>{busy?'Saving…':'Save schedule'}</button><button className="btn-secondary" onClick={()=>setForm(null)}>Cancel</button></div>
    </fieldset>}
    <div className="card p-4 space-y-3"><h3 className="font-bold">Schedules</h3>{data&&!data.templates.length&&<p className="text-sm text-slate-500">No recurring journals yet.</p>}{data?.templates.map(t=><div key={t.id} className="p-3 rounded-xl border space-y-2"><div className="flex flex-wrap items-center justify-between gap-2"><div><p className="font-bold break-words">{t.name}</p><p className="text-xs text-slate-500">{t.frequency} · next {t.nextRun} · {t.postingMode} · {t.active?'active':'paused / ended'}{t.endDate?` · ends ${t.endDate}`:''}</p></div><div className="flex gap-2"><button disabled={busy} className="btn-secondary" onClick={()=>setForm(toForm(t))}>Edit</button><button disabled={busy} className="btn-secondary" onClick={()=>void act(async()=>{await saveRecurringJournal({...t,active:!t.active});})}>{t.active?'Pause':'Resume'}</button></div></div>{t.lastError&&<p className="text-xs text-red-700 break-words">Blocked: {t.lastError}</p>}</div>)}</div>
    <div className="card p-4 space-y-2"><h3 className="font-bold">Recent occurrences (latest 100)</h3><p className="text-xs text-slate-500">Journal history is retained when schedules change or pause. View and export the complete ledger in Reports.</p><div className="overflow-x-auto"><table className="w-full text-xs min-w-[460px]"><thead><tr><th className="p-2 text-left">Schedule</th><th className="p-2 text-left">Original date</th><th className="p-2 text-left">Journal ID</th></tr></thead><tbody>{data?.runs.map(r=><tr key={r.id}><td className="p-2">{data.templates.find(t=>t.id===r.templateId)?.name??r.templateId}</td><td className="p-2 whitespace-nowrap">{r.dueDate}</td><td className="p-2 break-all">{r.entryId}</td></tr>)}</tbody></table></div></div>
  </div>;
}
