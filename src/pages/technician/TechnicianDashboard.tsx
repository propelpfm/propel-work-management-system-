import { Link } from 'react-router-dom';
import { ArrowRight, AlertTriangle, ClipboardCheck, ClipboardList, Package, Wrench } from 'lucide-react';
import { instanceId, isDueToday } from '../../lib/checklists';
import { countdown, formatPPMDate, scheduleState, STATE } from '../../lib/ppmMonitoring';
import { usePPMClock } from '../../lib/usePPMClock';
import FMDailyWalk from '../fm/FMDailyWalk';
import { useStore } from '../../store/useStore';

// The technician's dashboard is just their checklist — the tech-scoped items
// the FM's templates assign to them on today's site walk.
export default function TechnicianDashboard() {
  const { currentUser, activeSiteId, sites, requests, ppmSchedules, checklists, checklistTemplates } = useStore();
  const now = usePPMClock();
  const siteId = activeSiteId ?? currentUser?.siteId;
  const site = sites.find(item => item.id === siteId);
  const work = requests.filter(item => !!currentUser && item.assignedTo === currentUser.id && item.siteId === siteId && !['PAID', 'CLOSED', 'REJECTED'].includes(item.status))
    .sort((a, b) => Number(b.slaBreached) - Number(a.slaBreached) || b.createdAt.localeCompare(a.createdAt));
  const maintenance = ppmSchedules.filter(item => !!currentUser && item.assignedTo === currentUser.id && item.siteId === siteId && item.status !== 'completed')
    .sort((a, b) => a.nextDueDate.localeCompare(b.nextDueDate));
  const overdue = maintenance.filter(item => scheduleState(item, now) === 'overdue');
  const due = maintenance.filter(item => scheduleState(item, now) === 'due');
  const dueIds = new Set(checklistTemplates.filter(item => item.siteId === siteId && isDueToday(item)).map(instanceId));
  const checks = checklists.filter(item => item.siteId === siteId && dueIds.has(item.id)).flatMap(item => item.items.filter(check => check.role === 'tech' || check.role === 'both'));
  const recorded = checks.filter(item => item.checked && (!item.flagged || !!item.comment?.trim())).length;
  const progress = checks.length ? Math.round(recorded / checks.length * 100) : 0;
  return (
    <div className="space-y-5">
      <div className="dash-header">
        <div>
          <p className="text-white/50 text-xs font-bold uppercase tracking-widest mb-1">Technician</p>
          <h1 className="text-2xl font-black text-white tracking-tight flex items-center gap-2"><Wrench size={20} />Technician workspace</h1>
          <p className="text-white/60 text-sm mt-1">{currentUser?.name} · {site?.name ?? 'Select a facility'} — your checks, assigned jobs and maintenance priorities.</p>
        </div>
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        {[
          { label: 'Open work orders', value: work.length, detail: 'Assigned to you at this facility', to: '/technician/tasks', icon: ClipboardList },
          { label: 'Overdue maintenance', value: overdue.length, detail: 'Needs your attention', to: '/technician/ppm', icon: AlertTriangle },
          { label: 'Maintenance due soon', value: due.length, detail: 'Due within 30 days', to: '/technician/ppm', icon: Wrench },
          { label: 'Technical checks', value: `${recorded}/${checks.length}`, detail: 'Recorded today, with required notes', to: '/technician/checklists', icon: ClipboardCheck },
        ].map(({ label, value, detail, to, icon: Icon }) => <Link key={label} to={to} className="card p-5 min-w-0 hover:border-brand-300 transition-colors"><div className="flex items-center justify-between gap-2"><span className="text-sm font-semibold text-slate-500">{label}</span><Icon size={18} className="text-brand-600 shrink-0" /></div><p className="text-3xl font-black text-slate-900 mt-3">{value}</p><p className="text-xs text-slate-500 mt-2">{detail}</p></Link>)}
      </div>
      <div className="card p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3"><div><h2 className="font-black text-slate-900">Your next steps</h2><p className="text-sm text-slate-500 mt-1">Record checks first, then attend to assigned jobs.</p></div><Link to="/technician/jobs" className="btn-primary"><ClipboardCheck size={16} />Record job completion</Link></div>
        <div className="flex justify-between gap-3 text-sm"><span>Today's technical checks</span><span className="font-bold">{checks.length ? `${progress}% recorded` : 'No checks due'}</span></div>
        <progress className="w-full h-3 accent-lime-600" value={recorded} max={checks.length || 1} aria-label="Today's technical checks recorded" />
        <div className="flex flex-wrap gap-3"><Link to="/technician/tasks" className="btn-secondary"><Wrench size={15} />My tasks</Link><Link to="/technician/assets" className="btn-secondary"><Package size={15} />Asset register</Link><Link to="/support" className="btn-secondary">Get support<ArrowRight size={15} /></Link></div>
      </div>
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-5">
        <section className="card p-5 min-w-0"><div className="flex flex-wrap justify-between gap-3 mb-4"><h2 className="font-black text-slate-900">Assigned work orders</h2><Link to="/technician/tasks" className="text-sm font-bold text-brand-600">View all →</Link></div>{!work.length ? <p className="text-sm text-slate-500 py-4">No open work orders assigned to you at this facility.</p> : <div className="divide-y divide-slate-100">{work.slice(0, 5).map(item => <Link key={item.id} to={`/request/${item.id}`} className="block py-4 space-y-2"><div className="flex flex-wrap justify-between gap-2"><span className="text-xs font-mono font-bold text-brand-600">{item.requestNumber}</span><span className={`badge ${item.slaBreached ? 'bg-red-100 text-red-700' : 'bg-slate-100 text-slate-600'}`}>{item.slaBreached ? 'Overdue' : item.status.replaceAll('_', ' ')}</span></div><p className="text-sm font-semibold text-slate-800 break-words">{item.description}</p></Link>)}</div>}</section>
        <section className="card p-5 min-w-0"><div className="flex flex-wrap justify-between gap-3 mb-4"><h2 className="font-black text-slate-900">Maintenance outlook</h2><Link to="/technician/ppm" className="text-sm font-bold text-brand-600">View all →</Link></div>{!maintenance.length ? <p className="text-sm text-slate-500 py-4">No outstanding maintenance assigned to you at this facility.</p> : <div className="space-y-3">{maintenance.slice(0, 5).map(item => { const state = scheduleState(item, now); return <Link key={item.id} to="/technician/ppm" className={`block rounded-xl border border-slate-100 border-l-4 p-4 ${STATE[state].spine}`}><div className="flex flex-wrap justify-between gap-2"><p className="text-sm font-bold text-slate-800 break-words">{item.title}</p><span className={`badge ${STATE[state].chip}`}>{STATE[state].label}</span></div><p className="text-xs text-slate-500 mt-2">{formatPPMDate(item.nextDueDate)} · {state === 'deferred' ? 'Deferred' : countdown(item.nextDueDate, now)}</p></Link>; })}</div>}</section>
      </div>
      <section aria-label="Record technical checks"><FMDailyWalk embedded /></section>
    </div>
  );
}
