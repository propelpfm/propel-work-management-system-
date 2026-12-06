import { differenceInCalendarDays, format, isValid, parseISO } from 'date-fns';
import type { PPMSchedule, User } from '../types';
import { getUserSiteIds } from '../utils/helpers';

export const PPM_TIME_ZONE = 'Africa/Lagos';
const nigeriaDate = new Intl.DateTimeFormat('en-CA', { timeZone: PPM_TIME_ZONE, year: 'numeric', month: '2-digit', day: '2-digit' });

export function ppmToday(now = new Date()) {
  const parts = nigeriaDate.formatToParts(now);
  return ['year', 'month', 'day'].map(type => parts.find(part => part.type === type)!.value).join('-');
}

export function formatPPMDate(date: string) {
  const parsed = parseISO(date);
  if (!isValid(parsed)) return '—';
  return format(date.includes('T') ? parseISO(ppmToday(parsed)) : parsed, 'dd MMM yyyy');
}

export function daysUntil(date: string, now = new Date()) {
  return differenceInCalendarDays(parseISO(date), parseISO(ppmToday(now)));
}

export function dueState(date: string, now = new Date()) {
  const days = daysUntil(date, now);
  if (!Number.isFinite(days)) return 'unscheduled';
  if (days < 0) return 'overdue';
  return days <= 30 ? 'due' : 'scheduled';
}

export function countdown(date: string, now = new Date()) {
  const days = daysUntil(date, now);
  if (!Number.isFinite(days)) return 'Due date not set';
  if (days < 0) return `${Math.abs(days)} day${days === -1 ? '' : 's'} overdue`;
  if (days === 0) return 'due today';
  if (days === 1) return 'due tomorrow';
  return `in ${days} days`;
}

export const STATE = {
  overdue: { spine: 'border-red-500', chip: 'bg-red-100 text-red-700', pip: 'bg-red-500', label: 'Overdue' },
  due: { spine: 'border-amber-500', chip: 'bg-amber-100 text-amber-700', pip: 'bg-amber-500', label: 'Due soon' },
  scheduled: { spine: 'border-emerald-500', chip: 'bg-emerald-100 text-emerald-700', pip: 'bg-emerald-500', label: 'Scheduled' },
  completed: { spine: 'border-emerald-500', chip: 'bg-emerald-100 text-emerald-700', pip: 'bg-emerald-500', label: 'Completed' },
  deferred: { spine: 'border-amber-500', chip: 'bg-amber-100 text-amber-700', pip: 'bg-amber-500', label: 'Deferred' },
  unscheduled: { spine: 'border-slate-300', chip: 'bg-slate-100 text-slate-700', pip: 'bg-slate-400', label: 'Needs due date' },
};

export function scheduleState(schedule: PPMSchedule, now = new Date()) {
  return schedule.status === 'completed' || schedule.status === 'deferred' ? schedule.status : dueState(schedule.nextDueDate, now);
}

export function supervisedPPMSchedules(schedules: PPMSchedule[], user: User | null, users: User[] = [], now = new Date()) {
  if (!user || user.active === false || !['supervisor', 'admin'].includes(user.role)) return [];
  const siteIds = getUserSiteIds(user, users, ppmToday(now));
  return user.role === 'admin' || siteIds.length === 0 ? schedules : schedules.filter(schedule => siteIds.includes(schedule.siteId) || schedule.assignedTo === user.id);
}
