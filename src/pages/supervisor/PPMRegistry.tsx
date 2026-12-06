import { useState, type FormEvent } from 'react';
import { Calendar, CheckCircle, ChevronDown, ChevronRight, Clock, Loader2, Plus, Wrench, XCircle } from 'lucide-react';
import { useStore, reportSaveError } from '../../store/useStore';
import { vendorLabel, getUserSiteIds } from '../../utils/helpers';
import type { PPMSchedule } from '../../types';
import DeletePPMScheduleButton from '../../components/shared/DeletePPMScheduleButton';
import PPMYearOverview from '../../components/shared/PPMYearOverview';
import { countdown, scheduleState, STATE, supervisedPPMSchedules, ppmToday, formatPPMDate as formatDate } from '../../lib/ppmMonitoring';
import { usePPMClock } from '../../lib/usePPMClock';
import { SearchableSelect } from '../../components/shared/SearchableSelect';

export default function PPMRegistry() {
  const { currentUser, sites: allSites, assets, vendors, users, ppmSchedules: allSchedules, createPPMSchedule, updatePPMSchedule } = useStore();
  const now = usePPMClock();
  const ppmSchedules = supervisedPPMSchedules(allSchedules, currentUser, users, now);
  const oversightIds = getUserSiteIds(currentUser, users, ppmToday(now));
  const sites = currentUser?.role === 'supervisor' && oversightIds.length > 0
    ? allSites.filter(site => oversightIds.includes(site.id) || ppmSchedules.some(schedule => schedule.siteId === site.id))
    : allSites;
  const [showForm, setShowForm] = useState(false);
  const [collapsed, setCollapsed] = useState<Set<string> | null>(null);
  const [saving, setSaving] = useState(false);
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [siteId, setSiteId] = useState('');
  const [assetId, setAssetId] = useState('');
  const [vendorId, setVendorId] = useState('');
  const [frequency, setFrequency] = useState('3');
  const [dueDate, setDueDate] = useState('');
  const [assignedTo, setAssignedTo] = useState('');

  const canManage = currentUser?.role === 'supervisor' || currentUser?.role === 'admin';
  const siteAssets = assets.filter(a => a.siteId === siteId);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!title.trim() || !siteId || !dueDate) return;
    setSaving(true);
    try {
      await createPPMSchedule({
        title, description, siteId, assetId: assetId || undefined, vendorId: vendorId || undefined,
        frequencyMonths: Number(frequency), nextDueDate: dueDate, assignedTo: assignedTo || undefined,
      });
      setTitle(''); setDescription(''); setSiteId(''); setAssetId(''); setVendorId(''); setFrequency('3'); setDueDate(''); setAssignedTo('');
      setShowForm(false);
    } catch (error) {
      reportSaveError(error);
    } finally {
      setSaving(false);
    }
  };

  const complete = (schedule: PPMSchedule) => {
    const next = new Date(schedule.nextDueDate);
    next.setMonth(next.getMonth() + schedule.frequencyMonths);
    void updatePPMSchedule(schedule.id, {
      status: 'completed', lastCompletedDate: ppmToday(), nextDueDate: next.toISOString().slice(0, 10),
    }).catch(reportSaveError);
  };

  const defer = (schedule: PPMSchedule) => {
    const next = new Date(schedule.nextDueDate);
    next.setDate(next.getDate() + 7);
    void updatePPMSchedule(schedule.id, { status: 'deferred', deferralReason: 'Rescheduled by supervisor', nextDueDate: next.toISOString().slice(0, 10) }).catch(reportSaveError);
  };

  const actionable = (siteId: string) =>
    ppmSchedules.some(s => s.siteId === siteId && (scheduleState(s, now) === 'due' || scheduleState(s, now) === 'overdue'));
  const isCollapsed = (siteId: string) =>
    collapsed === null ? !actionable(siteId) : collapsed.has(siteId);
  const toggleSite = (siteId: string) =>
    setCollapsed(prev => {
      const base = prev ?? new Set(sites.filter(s => !actionable(s.id)).map(s => s.id));
      const next = new Set(base);
      if (next.has(siteId)) next.delete(siteId); else next.add(siteId);
      return next;
    });

  return (
    <div className="space-y-6">
      <div className="dash-header">
        <div className="relative z-10 flex items-start justify-between gap-4">
          <div>
            <p className="text-white/50 text-xs font-bold uppercase tracking-widest mb-1">Planned Maintenance</p>
            <h1 className="text-2xl font-black text-white tracking-tight">PPM registry</h1>
            <p className="text-white/60 text-sm mt-1 font-medium">Preventive schedules, assignments, and completions.</p>
          </div>
          {canManage && <button onClick={() => setShowForm(true)} className="btn-white-glass"><Plus size={14} />Add schedule</button>}
        </div>
      </div>

      <p className="text-xs text-slate-500">Nigeria time (WAT, UTC+1) · Green: scheduled/on track · Amber: due within 30 days or deferred · Red: overdue. Countdown colours update automatically.</p>

      <PPMYearOverview schedules={ppmSchedules} sites={sites} />

      {showForm && (
        <form onSubmit={submit} className="card p-5 space-y-4">
          <div className="flex items-center justify-between"><h2 className="font-black text-slate-900">Add PPM schedule</h2><button type="button" onClick={() => setShowForm(false)}><XCircle size={18} className="text-slate-400" /></button></div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="form-group"><label className="label">Title</label><input className="input" value={title} onChange={e => setTitle(e.target.value)} required /></div>
            <div className="form-group"><label className="label">Site</label><SearchableSelect className="select" value={siteId} onChange={e => { setSiteId(e.target.value); setAssetId(''); }} required><option value="">Select site</option>{sites.map(site => <option key={site.id} value={site.id}>{site.name}</option>)}</SearchableSelect></div>
            <div className="form-group"><label className="label">Asset</label><SearchableSelect className="select" value={assetId} onChange={e => setAssetId(e.target.value)}><option value="">Optional asset</option>{siteAssets.map(asset => <option key={asset.id} value={asset.id}>{asset.name}</option>)}</SearchableSelect></div>
            <div className="form-group"><label className="label">Vendor / Service provider</label><SearchableSelect className="select" value={vendorId} onChange={e => setVendorId(e.target.value)}><option value="">Optional vendor</option>{vendors.map(v => <option key={v.id} value={v.id}>{vendorLabel(v)}</option>)}</SearchableSelect></div>
            <div className="form-group"><label className="label">Frequency (months)</label><input className="input" type="number" min={1} value={frequency} onChange={e => setFrequency(e.target.value)} required /></div>
            <div className="form-group"><label className="label">Next due date</label><input className="input" type="date" value={dueDate} onChange={e => setDueDate(e.target.value)} required /></div>
            <div className="form-group"><label className="label">Assign technician</label><SearchableSelect className="select" value={assignedTo} onChange={e => setAssignedTo(e.target.value)}><option value="">Unassigned</option>{users.filter(u => u.role === 'technician').map(u => <option key={u.id} value={u.id}>{u.name}</option>)}</SearchableSelect></div>
            <div className="form-group md:col-span-2"><label className="label">Description / scope</label><textarea className="input" rows={2} value={description} onChange={e => setDescription(e.target.value)} /></div>
          </div>
          <button className="btn-primary" disabled={saving}>{saving ? <Loader2 size={15} className="animate-spin" /> : <Plus size={15} />}Save schedule</button>
        </form>
      )}

      {ppmSchedules.length === 0 ? (
        <div className="card p-10 text-center text-slate-500">No PPM schedules yet.</div>
      ) : (
        sites
          .map(site => ({ site, schedules: ppmSchedules.filter(s => s.siteId === site.id) }))
          .filter(group => group.schedules.length > 0)
          .map(({ site, schedules: siteSchedules }) => (
            <div key={site.id} className="card overflow-hidden">
              <button
                type="button"
                onClick={() => toggleSite(site.id)}
                className="w-full p-5 border-b border-slate-100 flex flex-wrap gap-3 items-center justify-between hover:bg-slate-50 transition-colors"
              >
                <div className="flex flex-wrap items-center gap-2 min-w-0">
                  {isCollapsed(site.id) ? <ChevronRight size={15} className="text-slate-400" /> : <ChevronDown size={15} className="text-slate-400" />}
                  <Calendar size={18} className="text-brand-600" /><h2 className="font-black text-slate-900">{site.name}</h2>
                </div>
                <div className="flex flex-wrap items-center gap-2 min-w-0">
                  {siteSchedules.filter(s => scheduleState(s, now) === 'overdue').length > 0 && (
                    <span className="badge bg-red-100 text-red-700">{siteSchedules.filter(s => scheduleState(s, now) === 'overdue').length} overdue</span>
                  )}
                  {siteSchedules.filter(s => scheduleState(s, now) === 'due').length > 0 && (
                    <span className={`badge ${STATE.due.chip}`}>{siteSchedules.filter(s => scheduleState(s, now) === 'due').length} due soon</span>
                  )}
                  <span className="badge bg-slate-100 text-slate-600">{siteSchedules.length} schedule{siteSchedules.length === 1 ? '' : 's'}</span>
                </div>
              </button>
              {!isCollapsed(site.id) && <div className="space-y-3 p-3 sm:p-4">{siteSchedules.map(schedule => {
                const state = scheduleState(schedule, now), indicator = STATE[state];
                const countdownColour = state === 'overdue' ? 'text-red-600' : state === 'due' || state === 'deferred' ? 'text-amber-600' : state === 'scheduled' || state === 'completed' ? 'text-emerald-700' : 'text-slate-600';
                return <article key={schedule.id} data-ppm-registry-id={schedule.id} data-ppm-state={state} className={`card border-l-[5px] ${indicator.spine} p-4 min-w-0`}>
                  <div className="flex flex-wrap items-start justify-between gap-4">
                    <div className="flex-1 min-w-0 basis-56 break-words">
                      <h3 className="font-bold text-slate-900">{schedule.title}</h3>
                      <p className="text-xs text-slate-500 mt-1">{schedule.assetId ? assets.find(asset => asset.id === schedule.assetId)?.name : 'Site-wide'}</p>
                      {schedule.description && <p className="text-xs text-slate-500 mt-1 whitespace-pre-wrap">{schedule.description}</p>}
                      <div className="flex flex-wrap gap-2 mt-2"><span className={`badge ${indicator.chip}`}>{indicator.label}</span>{schedule.vendorId && <span className="badge bg-slate-100 text-slate-600">{vendors.find(vendor => vendor.id === schedule.vendorId)?.name ?? 'Vendor'}</span>}</div>
                      <div className="flex flex-wrap gap-x-6 gap-y-2 mt-3 text-xs">
                        <div><p className="text-slate-400">Last done</p><p className="font-semibold text-slate-700">{formatDate(schedule.lastCompletedDate ?? '')}</p></div>
                        <div><p className="text-slate-400">Next due</p><p className="font-semibold text-slate-700">{formatDate(schedule.nextDueDate)}{schedule.approx ? ' (approx)' : ''}</p></div>
                        <div><p className="text-slate-400">Countdown</p><p data-ppm-countdown className={`font-semibold flex items-center gap-1 ${countdownColour}`}><Clock size={11} />{state === 'completed' ? 'completed' : state === 'deferred' ? 'deferred' : countdown(schedule.nextDueDate, now)}</p></div>
                      </div>
                    </div>
                    <div className="space-y-2 sm:text-right">
                      <p className="text-xs text-slate-500">{schedule.frequencyMonths > 0 ? `${schedule.frequencyMonths} month${schedule.frequencyMonths === 1 ? '' : 's'}` : 'Per contract schedule'}</p>
                      {schedule.assignedTo && <p className="text-xs text-brand-600 flex items-center sm:justify-end gap-1"><Wrench size={10} />{users.find(user => user.id === schedule.assignedTo)?.name}</p>}
                      {(canManage || currentUser?.id === schedule.assignedTo) && schedule.status !== 'completed' && <div className="flex flex-wrap gap-2"><button onClick={() => complete(schedule)} className="btn-success text-xs py-1"><CheckCircle size={12} />Complete</button><button onClick={() => defer(schedule)} className="btn-secondary text-xs py-1">Defer</button></div>}
                      <DeletePPMScheduleButton schedule={schedule} />
                    </div>
                  </div>
                </article>;
              })}</div>}
            </div>
          ))
      )}
    </div>
  );
}
