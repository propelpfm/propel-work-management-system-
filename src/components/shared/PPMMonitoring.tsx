import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Calendar, Clock } from 'lucide-react';
import { useStore } from '../../store/useStore';
import { countdown, daysUntil, formatPPMDate as formatDate, scheduleState, STATE, supervisedPPMSchedules } from '../../lib/ppmMonitoring';
import { usePPMClock } from '../../lib/usePPMClock';
import { SearchableSelect } from './SearchableSelect';

type Filter = 'all' | keyof typeof STATE | 'today';
const FILTERS: { key: Filter; label: string }[] = [
  { key: 'all', label: 'All' }, { key: 'scheduled', label: 'Scheduled' },
  { key: 'due', label: 'Due soon' }, { key: 'today', label: 'Due today' },
  { key: 'overdue', label: 'Overdue' }, { key: 'completed', label: 'Completed' },
  { key: 'deferred', label: 'Deferred' }, { key: 'unscheduled', label: 'Needs due date' },
];

export default function PPMMonitoring() {
  const { currentUser, ppmSchedules, sites, users, vendors, activeSiteId } = useStore();
  const now = usePPMClock();
  const [facility, setFacility] = useState('all');
  const [filter, setFilter] = useState<Filter>('all');
  const isFM = currentUser?.role === 'facility_manager';
  const isSupervisor = currentUser?.role === 'supervisor';
  if ((!isFM && !isSupervisor) || currentUser?.active === false) return null;
  const schedules = isFM
    ? ppmSchedules.filter(schedule => schedule.siteId === (activeSiteId ?? currentUser?.siteId))
    : supervisedPPMSchedules(ppmSchedules, currentUser, users, now);
  const facilityIds = [...new Set(schedules.map(schedule => schedule.siteId))];
  const selectedFacility = facilityIds.includes(facility) ? facility : 'all';
  const scoped = schedules.filter(schedule => selectedFacility === 'all' || schedule.siteId === selectedFacility);
  const matches = (schedule: typeof schedules[number], key: Filter) => key === 'all' || (key === 'today'
    ? scheduleState(schedule, now) === 'due' && daysUntil(schedule.nextDueDate, now) === 0
    : scheduleState(schedule, now) === key);
  const visible = scoped.filter(schedule => matches(schedule, filter))
    .sort((a, b) => (a.nextDueDate || '9999').localeCompare(b.nextDueDate || '9999'));

  return <section aria-label="PPM schedule monitoring" className="card p-4 sm:p-5 space-y-4 min-w-0">
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div><h2 className="section-title flex gap-2 items-center"><Calendar size={18} />PPM schedule monitoring</h2><p className="text-xs text-slate-500 mt-1">Nigeria time (WAT, UTC+1) · Same schedules as the FM portal · Updates every minute and on tab return</p></div>
      <Link className="btn-secondary text-xs" to={isFM ? '/fm/ppm' : '/supervisor/ppm'}>Open PPM schedules</Link>
    </div>
    {!isFM && <label className="block text-xs font-semibold text-slate-600">PPM facility<SearchableSelect aria-label="PPM facility" className="input mt-1 sm:max-w-xs" value={selectedFacility} onChange={event => setFacility(event.target.value)}><option value="all">All overseen facilities</option>{facilityIds.map(id => <option key={id} value={id}>{sites.find(site => site.id === id)?.name ?? id}</option>)}</SearchableSelect></label>}
    <div className="flex flex-wrap gap-2" role="group" aria-label="PPM status filters">{FILTERS.map(({ key, label }) => <button type="button" key={key} aria-pressed={filter === key} className={`chip ${filter === key ? 'active' : ''}`} onClick={() => setFilter(key)}>{label} · {scoped.filter(schedule => matches(schedule, key)).length}</button>)}</div>
    <p className="text-xs text-slate-500">Green: on track · Amber: due within 30 days or deferred · Red: overdue. Completed schedules retain their completion status.</p>
    <div className="space-y-3">{visible.map(schedule => {
      const state = scheduleState(schedule, now), indicator = STATE[state];
      return <article key={schedule.id} data-ppm-id={schedule.id} data-ppm-state={state} className={`border border-slate-100 rounded-xl border-l-[5px] ${indicator.spine} p-3 sm:p-4 min-w-0 break-words`}>
        <div className="flex flex-wrap justify-between items-start gap-2"><div className="min-w-0"><h3 className="font-bold text-sm text-slate-900">{schedule.title}</h3><p className="text-xs text-slate-500">{sites.find(site => site.id === schedule.siteId)?.name ?? schedule.siteId}</p></div><span className={`badge ${indicator.chip}`}>{indicator.label}</span></div>
        {schedule.description && <p className="text-xs text-slate-600 mt-2 whitespace-pre-wrap">{schedule.description}</p>}
        <div className="flex flex-wrap gap-x-6 gap-y-2 mt-3 text-xs">
          <div><p className="text-slate-400">Last done</p><p className="font-semibold">{formatDate(schedule.lastCompletedDate ?? '')}</p></div>
          <div><p className="text-slate-400">Next due</p><p className="font-semibold">{formatDate(schedule.nextDueDate)}{schedule.approx ? ' (approx)' : ''}</p></div>
          <div><p className="text-slate-400">Countdown</p><p className={`font-semibold flex gap-1 items-center ${state === 'overdue' ? 'text-red-600' : state === 'due' || state === 'deferred' ? 'text-amber-600' : state === 'scheduled' || state === 'completed' ? 'text-emerald-700' : 'text-slate-600'}`}><Clock size={12} />{state === 'completed' ? 'completed' : state === 'deferred' ? `deferred · ${countdown(schedule.nextDueDate, now)}` : countdown(schedule.nextDueDate, now)}</p></div>
        </div>
        <p className="mt-2 text-xs text-slate-500">{schedule.frequencyMonths > 0 ? `Every ${schedule.frequencyMonths} month${schedule.frequencyMonths === 1 ? '' : 's'}` : 'Per contract schedule'} · {users.find(user => user.id === schedule.assignedTo)?.name ?? schedule.assignedRole ?? 'Unassigned'}{schedule.vendorId ? ` · ${vendors.find(vendor => vendor.id === schedule.vendorId)?.name ?? 'Vendor'}` : ''}</p>
        {schedule.deferralReason && state === 'deferred' && <p className="text-xs text-amber-700 mt-1">{schedule.deferralReason}</p>}
      </article>;
    })}</div>
    {visible.length === 0 && <p className="text-sm text-slate-500 py-4">{schedules.length === 0 ? 'No PPM schedules in your oversight scope.' : 'No PPM schedules match these filters.'}</p>}
  </section>;
}
