import { useMemo, useState } from 'react';
import { CalendarDays, ChevronDown, ChevronLeft, ChevronRight } from 'lucide-react';
import type { PPMSchedule, Site } from '../../types';
import { ppmCalendarEntries, calendarEntryState } from '../../lib/ppmCalendar';
import { formatPPMDate, ppmToday, STATE } from '../../lib/ppmMonitoring';
import { usePPMClock } from '../../lib/usePPMClock';

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

export default function PPMYearOverview({ schedules, sites }: { schedules: PPMSchedule[]; sites: Site[] }) {
  const now = usePPMClock();
  const today = ppmToday(now);
  const [open, setOpen] = useState(false);
  const [year, setYear] = useState(Number(today.slice(0, 4)));
  const [month, setMonth] = useState<number | null>(null);
  const entries = useMemo(() => ppmCalendarEntries(schedules, year), [schedules, year]);
  const selected = month === null ? [] : entries.filter(entry => Number(entry.date.slice(5, 7)) === month + 1);
  return <section className="card p-4 space-y-4" aria-label="PPM year overview">
    <button type="button" className="flex items-center justify-between gap-3 w-full text-left min-h-11" aria-expanded={open} onClick={() => setOpen(value => !value)}><span className="flex items-center gap-2 font-bold"><CalendarDays size={18} />Year overview</span>{open ? <ChevronDown size={18} /> : <ChevronRight size={18} />}</button>
    {open && <>
      <div className="flex flex-wrap items-center justify-between gap-3"><h2 className="text-2xl font-black" data-ppm-calendar-year>{year}</h2><div className="flex flex-wrap gap-2"><button type="button" className="btn-ghost" aria-label="Previous year" disabled={year <= 1900} onClick={() => setYear(value => value - 1)}><ChevronLeft size={16} /></button><button type="button" className="btn-secondary" onClick={() => { setYear(Number(today.slice(0, 4))); setMonth(Number(today.slice(5, 7)) - 1); }}>Today</button><button type="button" className="btn-ghost" aria-label="Next year" disabled={year >= 2200} onClick={() => setYear(value => value + 1)}><ChevronRight size={16} /></button></div></div>
      <p className="text-xs text-slate-500">Nigeria time (WAT, UTC+1). Recorded plan dates, next due dates and completion history only; frequency does not invent future visits. Select a month for details.</p>
      <div className="flex flex-wrap gap-2 text-xs">{(['scheduled', 'due', 'overdue', 'completed', 'deferred'] as const).map(state => <span key={state} className={`badge ${STATE[state].chip}`}>{STATE[state].label}</span>)}</div>
      <div className="grid grid-cols-2 min-[380px]:grid-cols-3 xl:grid-cols-4 gap-2 sm:gap-4">
        {MONTHS.map((label, index) => {
          const monthKey = `${year}-${String(index + 1).padStart(2, '0')}`;
          const monthEntries = entries.filter(entry => entry.date.startsWith(monthKey));
          const offset = (new Date(year, index, 1).getDay() + 6) % 7;
          const count = new Date(year, index + 1, 0).getDate();
          return <button key={label} type="button" aria-label={`${label} ${year}: ${monthEntries.length} recorded visits. Show details`} aria-expanded={month === index} onClick={() => setMonth(value => value === index ? null : index)} className={`min-w-0 rounded-xl border p-2 sm:p-3 text-left ${month === index ? 'border-brand-500 bg-brand-50' : 'border-slate-200'}`}>
            <span className={`block font-bold text-sm mb-2 ${today.startsWith(monthKey) ? 'text-brand-600' : ''}`}>{label.slice(0, 3)}</span>
            <span className="grid grid-cols-7 text-center text-[10px] gap-y-1" aria-hidden="true">
              {['M', 'T', 'W', 'T', 'F', 'S', 'S'].map((day, i) => <span key={`weekday-${i}`} className="text-slate-400">{day}</span>)}
              {Array.from({ length: offset }, (_, i) => <span key={`blank-${i}`} />)}
              {Array.from({ length: count }, (_, i) => {
                const date = `${monthKey}-${String(i + 1).padStart(2, '0')}`;
                const events = monthEntries.filter(entry => entry.date === date);
                const states = events.map(entry => calendarEntryState(entry, now));
                const state = (['overdue', 'due', 'deferred', 'scheduled', 'completed'] as const).find(value => states.includes(value));
                return <span key={date} className={`rounded py-0.5 ${state ? STATE[state].chip : ''} ${date === today ? 'ring-1 ring-brand-600 font-black' : ''}`}>{i + 1}</span>;
              })}
            </span>
            <span className="block mt-2 text-xs text-slate-500">{monthEntries.length} visit{monthEntries.length === 1 ? '' : 's'}</span>
          </button>;
        })}
      </div>
      {month !== null && <section className="space-y-3" aria-label={`${MONTHS[month]} PPM details`}><h3 className="font-bold">{MONTHS[month]} {year}</h3>{selected.length ? selected.map(entry => { const state = calendarEntryState(entry, now); return <article key={`${entry.schedule.id}:${entry.date}`} className={`rounded-lg border-l-4 ${STATE[state].spine} bg-slate-50 p-3`}><div className="flex flex-wrap justify-between gap-2"><strong className="text-sm">{entry.schedule.title}</strong><span className={`badge ${STATE[state].chip}`}>{STATE[state].label}</span></div><p className="text-xs text-slate-600 mt-1">{formatPPMDate(entry.date)} · {sites.find(site => site.id === entry.schedule.siteId)?.name ?? 'Facility'}{entry.schedule.approx && entry.kind !== 'completed' ? ' · Approximate' : ''}</p>{entry.schedule.description && <p className="text-sm mt-1 whitespace-pre-wrap">{entry.schedule.description}</p>}</article>; }) : <p className="text-sm text-slate-500">No recorded visits for this month.</p>}</section>}
      {!entries.length && <p className="text-sm text-slate-500">No recorded PPM dates in {year}. Your existing schedules remain available below.</p>}
    </>}
  </section>;
}
