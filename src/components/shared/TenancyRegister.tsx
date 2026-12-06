import { useCallback, useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { Building2, Plus } from 'lucide-react';
import { useStore } from '../../store/useStore';
import { fetchPropertyUnits, savePropertyUnit, type PropertyUnit, type UnitInput } from '../../lib/tenancyRegistry';
import { formatCurrency, getUserSiteIds } from '../../utils/helpers';
import TenantProfile, { TenancyDialog } from './TenantProfile';
import TenancyHistory from './TenancyHistory';
import { SearchableSelect } from './SearchableSelect';

interface UnitForm extends Omit<UnitInput, 'market_rent' | 'area_sqm'> { rent: string; area: string; expectedRevision: number | null; }
const floorOrder = (floor: string) => { const text = floor.trim().toLowerCase(); if (!text) return 0; if (/^(ground|gf)/.test(text)) return 0; if (/^(b|basement)/.test(text)) return -Math.abs(parseInt(text.replace(/[^0-9-]/g, ''), 10) || 1); const match = text.match(/\d+/); return match ? parseInt(match[0], 10) : 1000; };
const occupied = (unit: PropertyUnit) => Boolean(unit.current_tenant_id || unit.occupant_label);
const TYPES = ['Studio', '1 bedroom', '2 bedroom', '3 bedroom', 'Penthouse', 'Office', 'Shop', 'Storage', 'Warehouse', 'Other'];

export default function TenancyRegister({ siteId }: { siteId?: string }) {
  const { currentUser, sites, tenants, users } = useStore();
  const canStack = currentUser?.role === 'facility_manager';
  const canManage = (currentUser?.role === 'admin' || (canStack && Boolean(siteId))) && currentUser.active !== false;
  const scope = `${currentUser?.id ?? ''}:${currentUser?.role ?? ''}:${siteId ?? 'all'}`;
  const [data, setData] = useState<{ scope: string; rows: PropertyUnit[] }>({ scope: '', rows: [] });
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [search, setSearch] = useState('');
  const [facility, setFacility] = useState('all');
  const [unitType, setUnitType] = useState('all');
  const [occupancy, setOccupancy] = useState('all');
  const [form, setForm] = useState<UnitForm | null>(null);
  const [view, setView] = useState<'register' | 'stacking'>('register');
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState('');
  const [profile, setProfile] = useState<string | null>(null);
  const [tenantProfile, setTenantProfile] = useState<string | null>(null);
  const request = useRef(0);
  const typeList = useId();
  const assigned = getUserSiteIds(currentUser, users);
  const visibleSites = sites.filter(site => (!siteId || site.id === siteId) && (['admin', 'supervisor', 'finance'].includes(currentUser?.role ?? '') || assigned.includes(site.id)));
  const units = data.scope === scope ? data.rows.filter(unit => (!siteId || unit.site_id === siteId) && visibleSites.some(site => site.id === unit.site_id)) : [];
  const effectiveFacility = visibleSites.some(site => site.id === facility) ? facility : 'all';
  const load = useCallback(async (quiet = false) => {
    const sequence = ++request.current;
    if (!quiet) setLoading(true);
    setError('');
    try { const rows = await fetchPropertyUnits(siteId); if (sequence === request.current) setData({ scope, rows }); }
    catch (err) { if (sequence === request.current) setError((err as Error)?.message || 'Unable to load the unit register.'); }
    finally { if (sequence === request.current) setLoading(false); }
  }, [siteId, scope]);
  const invalidate = useCallback(() => { request.current++; }, []);
  useEffect(() => {
    void load();
    const refresh = () => { if (document.visibilityState === 'visible') void load(true); };
    window.addEventListener('focus', refresh);
    const timer = window.setInterval(refresh, 30000);
    return () => { invalidate(); clearInterval(timer); window.removeEventListener('focus', refresh); };
  }, [load, invalidate]);
  useEffect(() => { setForm(null); setProfile(null); setTenantProfile(null); setFormError(''); }, [scope]);
  const filtered = units.filter(unit => {
    const site = sites.find(item => item.id === unit.site_id), tenant = tenants.find(item => item.id === unit.current_tenant_id);
    const text = [unit.label, unit.unit_type, unit.floor, site?.name, site?.address, tenant?.name].join(' ').toLowerCase();
    return (effectiveFacility === 'all' || unit.site_id === effectiveFacility) && (unitType === 'all' || unit.unit_type === unitType)
      && (occupancy === 'all' || (occupancy === 'occupied') === occupied(unit)) && text.includes(search.trim().toLowerCase());
  });
  const edit = (unit?: PropertyUnit) => {
    setFormError(''); setNotice('');
    setForm(unit ? { id: unit.id, site_id: unit.site_id, label: unit.label, unit_type: unit.unit_type, floor: unit.floor, wing: unit.wing, occupant_label: unit.occupant_label, area: String(unit.area_sqm || ''), rent: String(unit.market_rent), current_tenant_id: unit.current_tenant_id, change_note: '', expectedRevision: unit.revision }
      : { id: crypto.randomUUID(), site_id: siteId ?? (visibleSites.length === 1 ? visibleSites[0].id : ''), label: '', unit_type: '', floor: '', wing: '', occupant_label: '', area: '', rent: '', current_tenant_id: null, change_note: '', expectedRevision: null });
  };
  const save = async (event: FormEvent) => {
    event.preventDefault();
    if (!form || !canManage || saving) return;
    setSaving(true); setFormError('');
    try {
      if (form.expectedRevision !== null && !form.change_note.trim()) throw new Error('Enter the reason for this change.');
      const saved = await savePropertyUnit({ id: form.id, site_id: form.site_id, label: form.label, unit_type: form.unit_type, floor: form.floor, wing: form.wing, occupant_label: form.occupant_label, area_sqm: Number(form.area || 0), market_rent: Number(form.rent), current_tenant_id: form.current_tenant_id, change_note: form.change_note }, form.expectedRevision);
      setData(previous => ({ scope, rows: [...(previous.scope === scope ? previous.rows.filter(row => row.id !== saved.id) : []), saved] }));
      setForm(null); setNotice('Unit saved. Occupancy and the change history were recorded. Billing records were not changed.');
    } catch (err) { setFormError((err as Error)?.message || 'Unable to save the unit. Your inputs are retained for retry.'); }
    finally { setSaving(false); }
  };
  const selected = units.find(unit => unit.id === profile);
  const selectedTenant = tenants.find(tenant => tenant.id === tenantProfile);
  const tenantName = (unit: PropertyUnit) => unit.current_tenant_id ? tenants.find(tenant => tenant.id === unit.current_tenant_id)?.name ?? 'Tenant record not loaded' : unit.occupant_label || '—';
  const badge = (unit: PropertyUnit) => <span className={`badge ${occupied(unit) ? 'bg-emerald-100 text-emerald-700' : 'bg-amber-100 text-amber-700'}`}>{occupied(unit) ? 'Occupied' : 'Vacant'}</span>;
  const actions = (unit: PropertyUnit) => <div className="flex flex-wrap gap-2"><button type="button" className="btn-ghost" onClick={() => setProfile(unit.id)}>View unit</button>{canManage && <button type="button" className="btn-secondary" onClick={() => edit(unit)}>Edit unit</button>}</div>;
  const tenantButton = (unit: PropertyUnit) => unit.current_tenant_id ? <button type="button" className="text-brand-700 font-semibold text-left min-h-11 max-w-full [overflow-wrap:anywhere]" disabled={!tenants.some(tenant => tenant.id === unit.current_tenant_id)} onClick={() => setTenantProfile(unit.current_tenant_id)}>{tenantName(unit)}</button> : unit.occupant_label ? <span className="break-words">{unit.occupant_label}</span> : <span className="text-slate-400">—</span>;
  return <section className="card p-4 sm:p-5 space-y-4" aria-label="Unit and tenancy register">
    <div className="flex flex-wrap items-center justify-between gap-3"><div><h2 className="section-title">Units & tenancy</h2><p className="text-sm text-slate-500 mt-1">{units.length} registered · {units.filter(occupied).length} occupied · {units.filter(unit => !occupied(unit)).length} vacant</p></div><div className="flex flex-wrap gap-2"><button type="button" className="btn-ghost" disabled={loading} onClick={() => void load()}>Refresh units</button>{canManage && <button type="button" className="btn-primary" onClick={() => edit()}><Plus size={14} />Register unit</button>}</div></div>
    <p className="text-xs text-slate-500">Occupancy is not payment status. Monthly market rents are planning figures, not agreed rents or invoices. Existing tenants and billing labels are not automatically treated as confirmed unit assignments.</p>
    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
      <label className="label">Search units<input className="input mt-1" placeholder="Facility, unit or tenant" value={search} onChange={event => setSearch(event.target.value)} /></label>
      {!siteId && <label className="label">Property / facility<SearchableSelect className="select mt-1" value={effectiveFacility} onChange={event => setFacility(event.target.value)}><option value="all">All authorised facilities</option>{visibleSites.map(site => <option key={site.id} value={site.id}>{site.name}</option>)}</SearchableSelect></label>}
      <label className="label">Unit type<SearchableSelect className="select mt-1" value={unitType} onChange={event => setUnitType(event.target.value)}><option value="all">All types</option>{[...new Set(units.map(unit => unit.unit_type))].sort().map(type => <option key={type}>{type}</option>)}</SearchableSelect></label>
      <label className="label">Occupancy<SearchableSelect className="select mt-1" value={occupancy} onChange={event => setOccupancy(event.target.value)}><option value="all">All units</option><option value="occupied">Occupied</option><option value="vacant">Vacant</option></SearchableSelect></label>
    </div>
    {canStack && <div className="flex flex-wrap gap-2" role="group" aria-label="Register view"><button type="button" className={view === 'register' ? 'btn-primary' : 'btn-secondary'} onClick={() => setView('register')}>Unit register</button><button type="button" className={view === 'stacking' ? 'btn-primary' : 'btn-secondary'} onClick={() => setView('stacking')}>Stacking plan</button></div>}
    {view === 'stacking' && canStack && <div className="space-y-6">{[...new Set(filtered.map(unit => unit.site_id))].map(id => {
      const site = sites.find(item => item.id === id);
      const siteUnits = filtered.filter(unit => unit.site_id === id);
      const floors = [...new Set(siteUnits.map(unit => unit.floor.trim()).filter(Boolean))].sort((a, b) => floorOrder(b) - floorOrder(a) || a.localeCompare(b));
      const wings = [...new Set(siteUnits.map(unit => unit.wing.trim()).filter(Boolean))].sort((a, b) => a.localeCompare(b));
      const other = siteUnits.filter(unit => !unit.floor.trim() || !unit.wing.trim());
      const lettable = siteUnits.reduce((sum, unit) => sum + unit.area_sqm, 0);
      const vacantArea = siteUnits.filter(unit => !occupied(unit)).reduce((sum, unit) => sum + unit.area_sqm, 0);
      const cell = (floor: string, wing: string) => siteUnits.filter(unit => unit.floor.trim() === floor && unit.wing.trim() === wing);
      return <article key={id} className="space-y-3"><div><h3 className="font-bold text-lg">{site?.name ?? id} — stacking plan</h3><p className="text-xs text-slate-500">{site?.address}</p></div>
        {floors.length === 0 ? <p className="text-sm text-slate-500">No floors recorded for this building. Add floor and wing details to each unit to build the stacking plan.</p> : <div className="tbl-wrap" role="region" aria-label={`${site?.name ?? id} stacking plan`} tabIndex={0}><table className="w-full min-w-[560px] text-sm">
          <thead><tr><th className="table-header">Floor</th>{wings.map(wing => <th key={wing} className="table-header">{wing}</th>)}<th className="table-header text-right">Floor area (m²)</th></tr></thead>
          <tbody>{floors.map(floor => { const floorUnits = floors === undefined ? [] : siteUnits.filter(unit => unit.floor.trim() === floor && unit.wing.trim()); return <tr key={floor} className="table-row"><td className="table-cell font-semibold whitespace-nowrap">{floor}</td>{wings.map(wing => <td key={wing} className="table-cell align-top">{cell(floor, wing).map(unit => <button key={unit.id} type="button" onClick={() => (canManage ? edit(unit) : setProfile(unit.id))} className={`block w-full text-left rounded-lg px-2 py-1.5 mb-1 last:mb-0 min-h-11 ${occupied(unit) ? 'bg-emerald-50 text-emerald-800' : 'bg-amber-50 text-amber-800'}`} title={canManage ? 'Edit unit' : 'View unit'}><span className="font-semibold block [overflow-wrap:anywhere]">{tenantName(unit)}</span><span className="text-xs text-slate-500">{unit.unit_type}{unit.area_sqm ? ` · ${unit.area_sqm.toLocaleString()} m²` : ''}</span></button>)}</td>)}<td className="table-cell text-right font-semibold">{floorUnits.reduce((sum, unit) => sum + unit.area_sqm, 0).toLocaleString()}</td></tr>; })}</tbody>
          <tfoot><tr className="border-t-2 border-slate-300"><td className="table-cell font-bold">Total (m²)</td>{wings.map(wing => <td key={wing} className="table-cell font-bold">{siteUnits.filter(unit => unit.wing.trim() === wing).reduce((sum, unit) => sum + unit.area_sqm, 0).toLocaleString()}</td>)}<td className="table-cell text-right font-bold">{siteUnits.filter(unit => unit.floor.trim() && unit.wing.trim()).reduce((sum, unit) => sum + unit.area_sqm, 0).toLocaleString()}</td></tr></tfoot>
        </table></div>}
        {other.length > 0 && <div><h4 className="text-sm font-semibold text-slate-600">Other / shared spaces</h4><ul className="text-sm mt-1 space-y-1">{other.map(unit => <li key={unit.id} className="flex flex-wrap gap-2"><span className="font-medium">{unit.label}</span><span className="text-slate-500">{unit.unit_type}{unit.area_sqm ? ` · ${unit.area_sqm.toLocaleString()} m²` : ''}{occupied(unit) ? ` · ${tenantName(unit)}` : ''}</span></li>)}</ul></div>}
        <p className="text-xs text-slate-500">Total lettable {lettable.toLocaleString()} m² · occupied {(lettable - vacantArea).toLocaleString()} m² · vacant {vacantArea.toLocaleString()} m². Click a cell to {canManage ? 'edit the unit' : 'view details'}.</p>
      </article>;
    })}{!filtered.length && <p className="text-sm text-slate-500 py-4">No units match these filters.</p>}</div>}
    {canManage && form && <form onSubmit={save} className="rounded-xl border border-slate-200 p-4 space-y-4" aria-label="Unit registration form"><h3 className="font-bold">{form.expectedRevision === null ? 'Register unit' : `Edit unit · ${form.label}`}</h3><fieldset disabled={saving} className="grid grid-cols-1 md:grid-cols-2 gap-3">
      <label className="label">Facility<SearchableSelect className="select mt-1" required disabled={Boolean(siteId) || form.expectedRevision !== null} value={form.site_id} onChange={event => setForm({ ...form, site_id: event.target.value, current_tenant_id: null })}><option value="">Select facility</option>{visibleSites.map(site => <option key={site.id} value={site.id}>{site.name}</option>)}</SearchableSelect></label>
      <label className="label">Unit label<input className="input mt-1" required maxLength={100} value={form.label} onChange={event => setForm({ ...form, label: event.target.value })} placeholder="e.g. A-101" /></label>
      <label className="label">Unit type<input className="input mt-1" required maxLength={100} list={typeList} value={form.unit_type} onChange={event => setForm({ ...form, unit_type: event.target.value })} /><datalist id={typeList}>{TYPES.map(type => <option key={type}>{type}</option>)}</datalist></label>
      <label className="label">Floor / level<input className="input mt-1" maxLength={100} value={form.floor} onChange={event => setForm({ ...form, floor: event.target.value })} placeholder="e.g. GF, 1st, 2nd" /></label>
      <label className="label">Wing / block<input className="input mt-1" maxLength={100} value={form.wing} onChange={event => setForm({ ...form, wing: event.target.value })} placeholder="e.g. A, B, Rotunda" /></label>
      <label className="label">Lettable area (m²)<input className="input mt-1" type="number" min="0" step="0.01" value={form.area} onChange={event => setForm({ ...form, area: event.target.value })} /></label>
      <label className="label">Monthly market rent (₦)<input className="input mt-1" type="number" required min="0" step="0.01" value={form.rent} onChange={event => setForm({ ...form, rent: event.target.value })} /></label>
      <label className="label">Occupant (if not a registered tenant)<input className="input mt-1" maxLength={200} value={form.occupant_label} onChange={event => setForm({ ...form, occupant_label: event.target.value })} placeholder="Name shown on the stacking plan" /></label>
      <label className="label">Current tenant / occupancy<SearchableSelect className="select mt-1" value={form.current_tenant_id ?? ''} onChange={event => setForm({ ...form, current_tenant_id: event.target.value || null })}><option value="">Vacant — no current tenant</option>{form.current_tenant_id && !tenants.some(tenant => tenant.id === form.current_tenant_id && tenant.siteId === form.site_id) && <option value={form.current_tenant_id}>Current tenant (details not loaded)</option>}{tenants.filter(tenant => tenant.siteId === form.site_id).map(tenant => <option key={tenant.id} value={tenant.id}>{tenant.name}</option>)}</SearchableSelect></label>
      <label className="label md:col-span-2">{form.expectedRevision === null ? 'Registration note' : 'Reason for change'}<textarea className="input mt-1" rows={2} maxLength={2000} required={form.expectedRevision !== null} value={form.change_note} onChange={event => setForm({ ...form, change_note: event.target.value })} /></label>
    </fieldset><p className="text-xs text-slate-500">Assigning or vacating a unit does not rewrite the tenant’s billing labels, agreed rent or existing invoices. Review billing separately when a tenancy changes.</p>{formError && <p role="alert" className="text-sm text-red-600">{formError}</p>}<div className="flex flex-wrap gap-2"><button type="button" disabled={saving} className="btn-secondary" onClick={() => setForm(null)}>Cancel</button><button type="submit" className="btn-primary" disabled={saving}>{saving ? 'Saving…' : 'Save unit'}</button></div></form>}
    {notice && <p role="status" className="text-sm text-emerald-700">{notice}</p>}{error && <p role="alert" className="text-sm text-red-600">{error}</p>}{loading && <p className="text-sm text-slate-500">Loading units…</p>}
    {view === 'register' && <><p className="text-xs text-slate-500">Showing {filtered.length} of {units.length} registered units.</p>
    <div className="hidden md:block"><div className="tbl-wrap" role="region" aria-label="Registered property units" tabIndex={0}><table className="w-full min-w-[780px] text-sm"><thead><tr>{['Property', 'Unit', 'Type', 'Status', 'Tenant name', 'Market rent (₦/month)', 'Actions'].map(label => <th key={label} className="table-header">{label}</th>)}</tr></thead><tbody>{filtered.map(unit => { const site = sites.find(item => item.id === unit.site_id); return <tr key={unit.id} className="table-row"><td className="table-cell"><div className="flex items-start gap-2"><Building2 size={18} className="text-brand-600 shrink-0" /><div><strong>{site?.name ?? unit.site_id}</strong><p className="text-xs text-slate-500">{site?.address}</p></div></div></td><td className="table-cell font-semibold">{unit.label}{unit.floor && <p className="text-xs text-slate-500">{unit.floor}</p>}</td><td className="table-cell">{unit.unit_type}</td><td className="table-cell">{badge(unit)}</td><td className="table-cell">{tenantButton(unit)}</td><td className="table-cell">{formatCurrency(unit.market_rent)}</td><td className="table-cell">{actions(unit)}</td></tr>; })}</tbody></table></div></div>
    <div className="md:hidden space-y-3">{filtered.map(unit => { const site = sites.find(item => item.id === unit.site_id); return <article key={unit.id} className="border border-slate-200 rounded-xl p-3 space-y-3"><div className="flex flex-wrap justify-between gap-2"><strong className="min-w-0 max-w-full [overflow-wrap:anywhere]">{unit.label}</strong>{badge(unit)}</div><div className="text-sm break-words"><p className="font-semibold">{site?.name ?? unit.site_id}</p><p className="text-xs text-slate-500">{site?.address}</p><p className="mt-1">{unit.unit_type}{unit.floor ? ` · ${unit.floor}` : ''}</p></div><div className="text-sm">Tenant: {tenantButton(unit)}</div><p className="text-sm font-semibold">{formatCurrency(unit.market_rent)} / month <span className="font-normal text-slate-500">market rent</span></p>{actions(unit)}</article>; })}</div>
    {!loading && !error && !filtered.length && <p className="text-sm text-slate-500 py-4">{units.length ? 'No units match these filters.' : 'No units registered yet. Existing tenancy billing records remain unchanged.'}</p>}</>}
    {selected && <TenancyDialog title={`Unit profile · ${selected.label}`} onClose={() => setProfile(null)}><dl className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-sm">{[['Facility', sites.find(site => site.id === selected.site_id)?.name ?? selected.site_id], ['Unit', selected.label], ['Type', selected.unit_type], ['Floor', selected.floor || 'Not recorded'], ['Wing / block', selected.wing || 'Not recorded'], ['Lettable area', selected.area_sqm ? `${selected.area_sqm.toLocaleString()} m²` : 'Not recorded'], ['Occupancy', occupied(selected) ? 'Occupied' : 'Vacant'], ['Monthly market rent', formatCurrency(selected.market_rent)], ['Current tenant', tenantName(selected)]].map(([label, value]) => <div key={label} className="rounded-lg bg-slate-50 p-3 min-w-0"><dt className="text-xs text-slate-500">{label}</dt><dd className="font-semibold mt-1 break-words">{value}</dd></div>)}</dl><TenancyHistory key={selected.id} type="unit" id={selected.id} /></TenancyDialog>}
    {selectedTenant && <TenantProfile key={selectedTenant.id} tenant={selectedTenant} onClose={() => setTenantProfile(null)} />}
  </section>;
}
