import { format, isValid, parseISO } from 'date-fns';
import type { PPMSchedule } from '../types';
import { dueState } from './ppmMonitoring';

export interface PPMCalendarEntry {
  date: string;
  schedule: PPMSchedule;
  kind: 'completed' | 'planned' | 'deferred';
}

export function ppmCalendarEntries(schedules: PPMSchedule[], year: number): PPMCalendarEntry[] {
  const entries: PPMCalendarEntry[] = [];
  const valid = (date: string) => /^\d{4}-\d{2}-\d{2}$/.test(date) && isValid(parseISO(date)) && format(parseISO(date), 'yyyy-MM-dd') === date && Number(date.slice(0, 4)) === year;
  for (const schedule of schedules) {
    const completed = new Set([...(schedule.serviceHistory ?? []), schedule.lastCompletedDate ?? ''].filter(valid));
    const planned = new Set([...(schedule.planDates ?? []), schedule.nextDueDate].filter(valid));
    for (const date of completed) entries.push({ date, schedule, kind: 'completed' });
    for (const date of planned) if (!completed.has(date)) entries.push({ date, schedule, kind: date === schedule.nextDueDate && schedule.status === 'deferred' ? 'deferred' : 'planned' });
  }
  return entries.sort((a, b) => a.date.localeCompare(b.date) || a.schedule.title.localeCompare(b.schedule.title) || a.schedule.id.localeCompare(b.schedule.id));
}

export function calendarEntryState(entry: PPMCalendarEntry, now: Date) {
  return entry.kind === 'completed' || entry.kind === 'deferred' ? entry.kind : dueState(entry.date, now);
}
