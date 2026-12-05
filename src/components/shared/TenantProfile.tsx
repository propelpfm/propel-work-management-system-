import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { X } from 'lucide-react';
import { useStore } from '../../store/useStore';
import { fetchPropertyUnits, type PropertyUnit } from '../../lib/tenancyRegistry';
import { formatCurrency } from '../../utils/helpers';
import { formatPPMDate } from '../../lib/ppmMonitoring';
import type { Tenant } from '../../types';
import AppOverlay from './AppOverlay';
import TenancyHistory from './TenancyHistory';

export function TenancyDialog({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const label = useId();
  const surface = useRef<HTMLDivElement>(null);
  const close = useRef(onClose);
  useEffect(() => { close.current = onClose; }, [onClose]);
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    const root = surface.current!;
    root.querySelector<HTMLButtonElement>('button')?.focus();
    const key = (event: KeyboardEvent) => {
      if (event.key === 'Escape') { event.preventDefault(); close.current(); }
      if (event.key !== 'Tab') return;
      const controls = [...root.querySelectorAll<HTMLElement>('button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), a[href], summary, [tabindex="0"]')].filter(element => element.getClientRects().length);
      const first = controls[0], last = controls.at(-1);
      if (!first) { event.preventDefault(); root.focus(); }
      else if (!root.contains(document.activeElement) || (event.shiftKey && document.activeElement === first)) { event.preventDefault(); (event.shiftKey ? last : first)?.focus(); }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
    };
    document.addEventListener('keydown', key);
    return () => { document.removeEventListener('keydown', key); if (previous?.isConnected) previous.focus(); };
  }, []);
  return <AppOverlay aria-labelledby={label}><div ref={surface} tabIndex={-1} className="card w-full max-w-4xl p-4 sm:p-6 space-y-5"><div className="sticky top-0 z-10 bg-[var(--gh-surface)] py-2 flex justify-between items-start gap-3"><h2 id={label} className="text-xl font-black break-words min-w-0">{title}</h2><button type="button" className="btn-ghost shrink-0" aria-label="Close profile" onClick={onClose}><X size={18} /></button></div>{children}</div></AppOverlay>;
}

export default function TenantProfile({ tenant, onClose }: { tenant: Tenant; onClose: () => void }) {
  const site = useStore(state => state.sites.find(item => item.id === tenant.siteId));
  const [units, setUnits] = useState<PropertyUnit[]>([]);
  const [error, setError] = useState('');
  useEffect(() => {
    let current = true;
    void fetchPropertyUnits(tenant.siteId).then(rows => { if (current) setUnits(rows.filter(unit => unit.current_tenant_id === tenant.id)); }).catch(err => { if (current) setError(err.message ?? 'Unable to load registered units.'); });
    return () => { current = false; };
  }, [tenant.id, tenant.siteId]);
  const rows = [
    ['Facility', site?.name ?? tenant.siteId], ['Address', site?.address || 'Not recorded'], ['Tenant name', tenant.name], ['Email', tenant.email || 'Not recorded'], ['Additional emails', tenant.emails?.join(', ') || 'Not recorded'], ['Phone', tenant.phone || 'Not recorded'],
    ['Billing unit labels', tenant.units?.length ? tenant.units.map(unit => unit.label).join(', ') : tenant.unit || 'Not recorded'], ['Agreed monthly rent', formatCurrency(tenant.monthlyRent)], ['Service charge', formatCurrency(tenant.serviceCharge ?? 0)], ['Service-charge billing', tenant.serviceChargeBilling ?? 'separate'],
    ['Lease expiry', formatPPMDate(tenant.leaseExpiry ?? '')], ['Next rent due', formatPPMDate(tenant.nextRentDate ?? '')], ['Last payment date', formatPPMDate(tenant.lastPaymentDate ?? '')], ['Next service-charge invoice date', formatPPMDate(tenant.serviceChargeInvoiceDate ?? '')], ['Payment status', tenant.status.replaceAll('_', ' ')],
  ];
  return <TenancyDialog title={`Tenancy profile · ${tenant.name}`} onClose={onClose}>
    <dl className="grid grid-cols-1 sm:grid-cols-2 gap-4">{rows.map(([label, value]) => <div key={label} className="min-w-0 rounded-lg bg-slate-50 p-3"><dt className="text-xs text-slate-500">{label}</dt><dd className="text-sm font-semibold mt-1 break-words">{value}</dd></div>)}</dl>
    <section className="space-y-2"><h3 className="section-title">Current registered units</h3>{units.length ? <ul className="text-sm space-y-2">{units.map(unit => <li key={unit.id}>{unit.label} · {unit.unit_type}{unit.floor ? ` · ${unit.floor}` : ''}</li>)}</ul> : <p className="text-sm text-slate-500">No current unit links recorded in the unit register.</p>}{error && <p role="alert" className="text-sm text-red-600">{error}</p>}<p className="text-xs text-slate-500">Unit occupancy and market rents are separate from agreed billing terms. Existing rent and service-charge invoices are not rewritten by unit assignments.</p></section>
    <TenancyHistory key={tenant.id} type="tenant" id={tenant.id} />
  </TenancyDialog>;
}
