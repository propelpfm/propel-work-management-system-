import { differenceInCalendarDays, isValid, parseISO } from 'date-fns';
import type { FacilityVendorSLA, Vendor } from '../types';

export interface SLAReportRow {
  id: string;
  vendorName: string;
  category: string;
  startDate: string;
  expiryDate: string;
}

export function snapshotSLAs(slas: FacilityVendorSLA[], vendors: Vendor[], siteId: string): SLAReportRow[] {
  return slas.filter(sla => sla.siteId === siteId).map(sla => ({
    id: sla.id, vendorName: vendors.find(vendor => vendor.id === sla.vendorId)?.name ?? 'Vendor not recorded',
    category: sla.category, startDate: sla.startDate ?? '', expiryDate: sla.expiryDate ?? '',
  })).sort((a, b) => (a.expiryDate || '9999').localeCompare(b.expiryDate || '9999') || a.vendorName.localeCompare(b.vendorName));
}

export function slaExpiry(expiryDate: string, asOf: string) {
  const valid = (value: string) => /^\d{4}-\d{2}-\d{2}$/.test(value) && isValid(parseISO(value));
  if (!valid(expiryDate) || !valid(asOf)) return { days: null, label: 'Not recorded', colour: '#64748b', className: 'text-slate-500' };
  const days = differenceInCalendarDays(parseISO(expiryDate), parseISO(asOf));
  return {
    days,
    label: days < 0 ? `${days} days (expired)` : days === 0 ? '0 days — expires today' : `${days} day${days === 1 ? '' : 's'} left`,
    colour: days < 0 ? '#b91c1c' : days <= 60 ? '#a16207' : '#15803d',
    className: days < 0 ? 'text-red-700' : days <= 60 ? 'text-amber-700' : 'text-emerald-700',
  };
}
