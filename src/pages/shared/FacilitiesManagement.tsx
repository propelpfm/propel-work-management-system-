import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Building2, FileText, MapPin, Pencil, Plus, Save, Trash2, Users, Wallet, X } from 'lucide-react';
import { useStore } from '../../store/useStore';
import { formatCurrency, titleCase } from '../../utils/helpers';
import type { Site, Tenant, TenantUnit } from '../../types';
import { FACILITY_TYPES } from '../../types';
import TenantProfile from '../../components/shared/TenantProfile';
import { SearchableSelect } from '../../components/shared/SearchableSelect';
import { fetchTenantDocuments, tenantDocumentDownload, uploadTenantDocument, type TenantDocument } from '../../lib/tenantDocuments';
import { queueTenantBillingEmail } from '../../lib/db';

const STATUS_COLORS: Record<Site['status'], string> = {
  healthy: 'bg-emerald-100 text-emerald-700',
  watch: 'bg-amber-100 text-amber-700',
  overspent: 'bg-red-100 text-red-700',
  inactive: 'bg-slate-100 text-slate-500',
};

export default function FacilitiesManagement() {
  const { currentUser, sites, users, tenants, updateSite, saveSite, createTenant, updateTenant, deleteTenant } = useStore();
  const [selected, setSelected] = useState<string | null>(null);
  const [showTenant, setShowTenant] = useState(false);
  const [editingSite, setEditingSite] = useState(false);
  const [creating, setCreating] = useState(false);
  const [newUnits, setNewUnits] = useState<{ label: string; rent: string }[]>([{ label: '', rent: '' }]);
  const [tenantDocs, setTenantDocs] = useState<TenantDocument[]>([]);
  const canEdit = currentUser?.role === 'admin' || currentUser?.role === 'ict_admin' || currentUser?.role === 'supervisor';
  const canManageTenants = currentUser?.role === 'admin';
  const canCreateSite = currentUser?.role === 'admin';

  const site = sites.find(s => s.id === selected);
  const siteTenants = tenants.filter(t => t.siteId === selected);
  useEffect(() => {
    let alive = true;
    const finish = (rows: TenantDocument[]) => { if (alive) setTenantDocs(rows); };
    if (site) void fetchTenantDocuments(site.id).then(finish).catch(() => finish([])); else finish([]);
    return () => { alive = false; };
  }, [site]);

  const save = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!site) return;
    const form = event.currentTarget.elements as unknown as Record<string, HTMLInputElement | HTMLSelectElement>;
    await updateSite(site.id, {
      address: form.address.value, size: form.size.value, scope: form.scope.value,
      siteType: form.siteType.value as Site['siteType'],
      floors: form.floors.value, units: form.units.value,
      electricityBilling: form.electricityBilling.value as Site['electricityBilling'],
      meterAccountNo: form.meterAccountNo.value, emergencyContact: form.emergencyContact.value,
      securityDesk: form.securityDesk.value, status: form.status.value as Site['status'],
    });
  };

  const createSite = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const f = event.currentTarget.elements as unknown as Record<string, HTMLInputElement | HTMLSelectElement>;
    await saveSite({
      id: crypto.randomUUID(), name: titleCase(f.name.value), address: titleCase(f.address.value),
      siteType: f.siteType.value as Site['siteType'], size: f.size.value, floors: titleCase(f.floors.value), units: f.units.value, scope: f.scope.value,
      contactName: titleCase(f.contactName.value), contactPhone: f.contactPhone.value, contactEmail: f.contactEmail.value.trim(),
      monthlyBudget: Number(f.monthlyBudget.value) || 0, floatLimit: Number(f.floatLimit.value) || 0, currentMonthSpend: 0,
      pettyCashEnabled: (f.pettyCash as HTMLInputElement).checked, slaExpiryDate: f.slaExpiryDate.value,
      electricityBilling: f.electricityBilling.value as Site['electricityBilling'], meterAccountNo: f.meterAccountNo.value,
      emergencyContact: f.emergencyContact.value, securityDesk: f.securityDesk.value,
      status: f.status.value as Site['status'], createdAt: new Date().toISOString(),
    });
    setCreating(false);
  };

  const addTenant = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!site) return;
    const form = event.currentTarget.elements as unknown as Record<string, HTMLInputElement>;
    const units: TenantUnit[] = newUnits.filter(u => u.label.trim()).map(u => ({ label: u.label.trim(), rent: Number(u.rent) || undefined }));
    const rentTotal = units.reduce((s, u) => s + (u.rent ?? 0), 0);
    const monthlyRent = rentTotal > 0 ? rentTotal : Number(form.monthlyRent.value);
    await createTenant({
      siteId: site.id, name: form.tenantName.value, unit: units[0]?.label ?? '', units: units.length ? units : undefined, email: form.email.value,
      emails: (form.emails.value || '').split(',').map(e => e.trim()).filter(Boolean),
      phone: form.phone.value, monthlyRent, serviceCharge: Number(form.serviceCharge.value) || 0, leaseExpiry: form.leaseExpiry.value,
      nextRentDate: form.nextRentDate.value || undefined,
      serviceChargeBilling: form.serviceChargeBilling.value as 'included' | 'separate',
      serviceChargeInvoiceDate: form.serviceChargeInvoiceDate.value || undefined,
      status: 'paid',
    });
    setShowTenant(false); setNewUnits([{ label: '', rent: '' }]);
  };

  return (
    <div className="space-y-6">
      <div className="dash-header">
        <div className="flex items-start justify-between gap-4">
          <div>
            <p className="text-white/50 text-xs font-bold uppercase tracking-widest mb-1">Configuration</p>
            <h1 className="text-2xl font-black text-white tracking-tight">Facility settings</h1>
            <p className="text-white/60 text-sm mt-1 font-medium">Configure scope, utilities, people and petty cash per facility.</p>
          </div>
          <div className="text-center px-4 py-2 rounded-2xl border border-white/20 bg-white/10"><p className="text-2xl font-black text-white">{sites.length}</p><p className="text-white/60 text-[11px]">Facilities</p></div>
        </div>
      </div>

      {canCreateSite && <div className="flex justify-end"><button type="button" className="btn-primary" onClick={() => setCreating(v => !v)}><Plus size={14} />New facility</button></div>}
      {creating && canCreateSite && <form onSubmit={createSite} className="card p-5 space-y-4"><div className="flex items-center justify-between"><h2 className="font-black text-slate-900">New facility</h2><button type="button" onClick={() => setCreating(false)}><X size={18} className="text-slate-400" /></button></div>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div className="form-group"><label className="label">Facility name</label><input name="name" className="input" required /></div>
          <div className="form-group"><label className="label">Address</label><input name="address" className="input" required /></div>
          <div className="form-group"><label className="label">Facility type</label><SearchableSelect name="siteType" className="select">{FACILITY_TYPES.map(t => <option key={t} value={t}>{t}</option>)}</SearchableSelect></div>
          <div className="form-group"><label className="label">Size</label><input name="size" className="input" placeholder="e.g. 12 floors · 48 units" /></div>
          <div className="form-group"><label className="label">Floors / levels</label><input name="floors" className="input" placeholder="e.g. Basement, Ground Floor, First Floor" /></div>
          <div className="form-group"><label className="label">Units</label><input name="units" className="input" /></div>
          <div className="form-group md:col-span-3"><label className="label">Scope of services</label><input name="scope" className="input" placeholder="e.g. Cleaning, security, MEP maintenance" /></div>
          <div className="form-group"><label className="label">Contact person</label><input name="contactName" className="input" /></div>
          <div className="form-group"><label className="label">Contact phone</label><input name="contactPhone" className="input" /></div>
          <div className="form-group"><label className="label">Contact email</label><input name="contactEmail" type="email" className="input" /></div>
          <div className="form-group"><label className="label">Annual budget (₦)</label><input name="monthlyBudget" type="number" min="0" className="input" /></div>
          <div className="form-group"><label className="label">Petty cash float limit (₦)</label><input name="floatLimit" type="number" min="0" className="input" /></div>
          <div className="form-group"><label className="label">Service level agreement expiry date</label><input name="slaExpiryDate" type="date" className="input" /></div>
          <div className="form-group"><label className="label">Electricity billing</label><SearchableSelect name="electricityBilling" className="select" defaultValue="postpaid"><option value="postpaid">Postpaid</option><option value="prepaid">Prepaid</option><option value="none">None</option></SearchableSelect></div>
          <div className="form-group"><label className="label">Meter / account no.</label><input name="meterAccountNo" className="input" /></div>
          <div className="form-group"><label className="label">Emergency contact</label><input name="emergencyContact" className="input" /></div>
          <div className="form-group"><label className="label">Security desk</label><input name="securityDesk" className="input" /></div>
          <div className="form-group"><label className="label">Status</label><SearchableSelect name="status" className="select" defaultValue="healthy"><option value="healthy">Healthy</option><option value="watch">Watch</option><option value="overspent">Overspent</option><option value="inactive">Inactive</option></SearchableSelect></div>
          <div className="form-group flex items-end pb-1"><label className="flex items-center gap-2 text-sm font-semibold text-slate-700"><input name="pettyCash" type="checkbox" className="w-4 h-4" />Petty cash enabled</label></div>
        </div>
        <button className="btn-primary">Save facility</button>
      </form>}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        <div className="space-y-3">
          {sites.map(s => (
            <button key={s.id} onClick={() => { setSelected(s.id); setEditingSite(false); }} className={`card w-full text-left p-4 ${selected === s.id ? 'ring-2 ring-brand-500' : ''}`}>
              <div className="flex items-center justify-between"><div className="flex items-center gap-2"><Building2 size={16} className="text-brand-600" /><span className="font-bold text-slate-800">{s.name}</span></div><span className={`badge ${STATUS_COLORS[s.status]}`}>{s.status}</span></div>
              <div className="text-xs text-slate-500 mt-1 flex items-center gap-1"><MapPin size={10} />{s.address}</div>
            </button>
          ))}
        </div>

        <div className="lg:col-span-2 space-y-5">
          {site ? (
            <>
              <form onSubmit={async e => { await save(e); setEditingSite(false); }} className="card p-5 space-y-4">
                <div className="flex items-center justify-between">
                  <h2 className="font-black text-slate-900">{site.name}</h2>
                  {canEdit && (editingSite
                    ? <div className="flex gap-2"><button className="btn-primary"><Save size={14} />Save changes</button><button type="button" onClick={() => setEditingSite(false)} className="btn-ghost"><X size={14} />Cancel</button></div>
                    : <button type="button" onClick={() => setEditingSite(true)} className="btn-secondary"><Pencil size={14} />Edit settings</button>)}
                </div>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div className="form-group"><label className="label">Facility type</label><SearchableSelect name="siteType" className="select" defaultValue={site.siteType} disabled={!canEdit || !editingSite}>{FACILITY_TYPES.map(t => <option key={t} value={t}>{t}</option>)}</SearchableSelect></div>
                  <div className="form-group"><label className="label">Address</label><input name="address" className="input" defaultValue={site.address} readOnly={!canEdit || !editingSite} /></div>
                  <div className="form-group"><label className="label">Site area</label><input name="size" className="input" defaultValue={site.size} readOnly={!canEdit || !editingSite} /></div>
                  <div className="form-group"><label className="label">Scope</label><input name="scope" className="input" defaultValue={site.scope} readOnly={!canEdit || !editingSite} /></div>
                  <div className="form-group"><label className="label">Floors</label><input name="floors" className="input" defaultValue={site.floors} readOnly={!canEdit || !editingSite} /></div>
                  <div className="form-group"><label className="label">Units managed</label><input name="units" className="input" defaultValue={site.units} readOnly={!canEdit || !editingSite} /></div>
                  <div className="form-group"><label className="label">Facility manager</label><SearchableSelect name="fm" className="select" disabled={!canEdit || !editingSite} defaultValue={site.contactName}><option value="">{site.contactName}</option>{users.filter(u => u.role === 'facility_manager').map(u => <option key={u.id} value={u.name}>{u.name}</option>)}</SearchableSelect></div>
                  <div className="form-group"><label className="label">Electricity billing</label><SearchableSelect name="electricityBilling" className="select" defaultValue={site.electricityBilling} disabled={!canEdit || !editingSite}><option value="postpaid">Postpaid</option><option value="prepaid">Prepaid</option><option value="none">None</option></SearchableSelect></div>
                  <div className="form-group"><label className="label">Meter / account no.</label><input name="meterAccountNo" className="input" defaultValue={site.meterAccountNo} readOnly={!canEdit || !editingSite} /></div>
                  <div className="form-group"><label className="label">Emergency contact</label><input name="emergencyContact" className="input" defaultValue={site.emergencyContact} readOnly={!canEdit || !editingSite} /></div>
                  <div className="form-group"><label className="label">Security desk</label><input name="securityDesk" className="input" defaultValue={site.securityDesk} readOnly={!canEdit || !editingSite} /></div>
                  <div className="form-group"><label className="label">Operational status</label><SearchableSelect name="status" className="select" defaultValue={site.status} disabled={!canEdit || !editingSite}><option value="healthy">Healthy</option><option value="watch">Watch</option><option value="overspent">Overspent</option><option value="inactive">Inactive</option></SearchableSelect></div>
                </div>
                {!editingSite && <p className="text-[11px] text-slate-400">Read-only view — click Edit settings to make changes.</p>}
              </form>

              <div className="card p-5">
                <div className="flex items-center justify-between mb-4"><h2 className="font-black text-slate-900 flex items-center gap-2"><Users size={16} className="text-brand-600" />Tenancy registry</h2>{canManageTenants && <button onClick={() => setShowTenant(true)} className="btn-primary"><Plus size={14} />Add tenant</button>}</div>
                {showTenant && canManageTenants && (
                  <form onSubmit={addTenant} className="mb-4 p-3 bg-slate-50 rounded-xl space-y-3">
                    <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                      <input className="input" name="tenantName" placeholder="Tenant name" required />
                      <input className="input" name="email" type="email" placeholder="Primary email" />
                      <input className="input" name="emails" placeholder="Extra emails (comma-separated)" />
                      <input className="input" name="phone" placeholder="Phone" />
                      <input className="input" name="monthlyRent" type="number" min={0} placeholder="Monthly rent (₦) — or use per-unit rents" />
                      <input className="input" name="serviceCharge" type="number" min={0} placeholder="Service charge (₦, if applicable)" />
                      <SearchableSelect className="select" name="serviceChargeBilling" defaultValue="separate" title="Service charge billing"><option value="separate">Service charge: billed separately</option><option value="included">Service charge: included in rent</option></SearchableSelect>
                      <input className="input" name="nextRentDate" type="date" title="Next rent due date" />
                      <input className="input" name="serviceChargeInvoiceDate" type="date" title="Next service-charge invoice date" />
                      <input className="input" name="leaseExpiry" type="date" placeholder="Lease expiry" />
                    </div>
                    <div className="space-y-2">
                      <p className="label">Units occupied <span className="text-slate-400 font-normal">— add as many as the tenant occupies; rent totals automatically</span></p>
                      {newUnits.map((u, i) => (
                        <div key={i} className="grid grid-cols-12 gap-2">
                          <input className="input col-span-7" placeholder="Unit label (e.g. Flat 4B, Shop 2)" value={u.label} onChange={e => setNewUnits(us => us.map((x, j) => j === i ? { ...x, label: e.target.value } : x))} required={i === 0} />
                          <input className="input col-span-4" type="number" min={0} placeholder="Unit rent (₦/mo)" value={u.rent} onChange={e => setNewUnits(us => us.map((x, j) => j === i ? { ...x, rent: e.target.value } : x))} />
                          {newUnits.length > 1 && <button type="button" className="col-span-1 btn-ghost text-red-500" onClick={() => setNewUnits(us => us.filter((_, j) => j !== i))}><Trash2 size={13} /></button>}
                        </div>
                      ))}
                      <button type="button" className="btn-secondary text-xs" onClick={() => setNewUnits(us => [...us, { label: '', rent: '' }])}><Plus size={12} />Add another unit</button>
                    </div>
                    <div className="flex gap-2"><button className="btn-primary">Save tenant</button><button type="button" onClick={() => { setShowTenant(false); setNewUnits([{ label: '', rent: '' }]); }} className="btn-secondary">Cancel</button></div>
                  </form>
                )}
                {siteTenants.length === 0 ? <p className="text-sm text-slate-500">No tenants recorded.</p> : <div className="divide-y divide-slate-100">{siteTenants.map(t => <TenantRow key={t.id} tenant={t} canEdit={canManageTenants} onUpdate={updateTenant} onDelete={deleteTenant} documents={tenantDocs.filter(d => d.tenant_id === t.id)} onUploaded={doc => setTenantDocs(list => [doc, ...list])} />)}</div>}
              </div>

              <div className="card p-5">
                <div className="flex items-center justify-between mb-3"><h2 className="font-black text-slate-900 flex items-center gap-2"><Wallet size={16} className="text-brand-600" />Petty cash settings</h2></div>
                <div className="grid grid-cols-2 gap-4">
                  <div className="p-3 bg-slate-50 rounded-xl"><p className="label">Float limit</p><p className="text-lg font-black">{formatCurrency(site.floatLimit)}</p></div>
                  <div className="p-3 bg-slate-50 rounded-xl"><p className="label">Enabled</p><p className="text-lg font-black">{site.pettyCashEnabled ? 'Yes' : 'No'}</p></div>
                </div>
                <p className="text-xs text-slate-500 mt-2">Edit the float limit and enable/disable petty cash in Site Management.</p>
              </div>
            </>
          ) : (
            <div className="card p-10 text-center text-slate-500">Select a facility to configure.</div>
          )}
        </div>
      </div>
    </div>
  );
}

function TenantRow({ tenant, canEdit, onUpdate, onDelete, documents, onUploaded }: { tenant: Tenant; canEdit: boolean; onUpdate: (id: string, data: Partial<Tenant>) => Promise<void>; onDelete: (id: string) => Promise<void>; documents: TenantDocument[]; onUploaded: (doc: TenantDocument) => void }) {
  const { currentUser } = useStore();
  const agreementRef = useRef<HTMLInputElement>(null);
  const uploadAgreement = async (file: File | undefined) => {
    if (!file) return;
    setSaving(true); setSaveError('');
    try { onUploaded(await uploadTenantDocument(tenant.id, tenant.siteId, currentUser?.id, file)); }
    catch (error) { setSaveError((error as Error)?.message || 'Unable to upload the agreement.'); }
    finally { setSaving(false); }
  };
  const { issueServiceCharge, serviceChargeInvoices } = useStore();
  const [editing, setEditing] = useState(false);
  const [status, setStatus] = useState(tenant.status);
  const [editUnits, setEditUnits] = useState<{ label: string; rent: string }[]>([]);
  const [quickStatus, setQuickStatus] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const [sending, setSending] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState('');
  const [billingMsg, setBillingMsg] = useState('');
  const persist = async (data: Partial<Tenant>) => {
    if (saving) return false;
    setSaving(true); setSaveError('');
    try { await onUpdate(tenant.id, data); return true; }
    catch (error) { setSaveError((error as Error)?.message || 'Unable to save this tenancy. Your inputs are retained.'); return false; }
    finally { setSaving(false); }
  };
  const saveStatus = async () => { if (await persist({ status })) setQuickStatus(false); };
  const remove = async () => {
    if (!confirm(`Delete ${tenant.name}? Invoices already issued stay on file, but the tenancy record is removed.`)) return;
    setSaveError('');
    try { await onDelete(tenant.id); }
    catch (error) { setSaveError((error as Error)?.message || 'Unable to delete this tenancy.'); }
  };

  const openEdit = () => {
    const u = tenant.units?.length ? tenant.units : [{ label: tenant.unit, rent: tenant.monthlyRent }];
    setEditUnits(u.map(x => ({ label: x.label, rent: x.rent != null ? String(x.rent) : '' })));
    setEditing(true);
  };

  const saveEdit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const f = event.currentTarget.elements as unknown as Record<string, HTMLInputElement>;
    const units: TenantUnit[] = editUnits.filter(u => u.label.trim()).map(u => ({ label: u.label.trim(), rent: Number(u.rent) || undefined }));
    const rentTotal = units.reduce((s, u) => s + (u.rent ?? 0), 0);
    const saved = await persist({
      name: f.tenantName.value, unit: units[0]?.label ?? tenant.unit, units: units.length ? units : undefined,
      email: f.email.value, emails: (f.emails.value || '').split(',').map(e => e.trim()).filter(Boolean), phone: f.phone.value,
      monthlyRent: rentTotal > 0 ? rentTotal : Number(f.monthlyRent.value),
      serviceCharge: Number(f.serviceCharge.value) || 0,
      serviceChargeBilling: f.serviceChargeBilling.value as 'included' | 'separate',
      serviceChargeInvoiceDate: f.serviceChargeInvoiceDate.value || undefined,
      leaseExpiry: f.leaseExpiry.value || undefined, nextRentDate: f.nextRentDate.value || undefined,
      status: f.status.value as Tenant['status'],
    });
    if (saved) setEditing(false);
  };

  const allEmails = [tenant.email, ...(tenant.emails ?? [])].filter(Boolean);
  const rentDue = tenant.nextRentDate ? tenant.nextRentDate <= new Date().toISOString().slice(0, 10) : false;

  const sendRentInvoice = async () => {
    if (!allEmails.length) return alert('No email on file for this tenant — add one via Edit tenant.');
    const period = window.prompt('Rent period (e.g. "November 2026"):', new Date().toLocaleDateString('en-GB', { month: 'long', year: 'numeric' }));
    if (period === null) return;
    setSending(true); setSaveError(''); setBillingMsg('');
    try {
      const msg = await queueTenantBillingEmail(tenant.id, 'rent', period.trim() || 'Rent');
      setBillingMsg(`Rent invoice: ${msg}`);
      // Advance the next due date by one month once the invoice email is queued.
      if (msg.startsWith('Queued') && tenant.nextRentDate) {
        const next = new Date(tenant.nextRentDate); next.setMonth(next.getMonth() + 1);
        await persist({ nextRentDate: next.toISOString().slice(0, 10) });
      }
    } catch (error) {
      setSaveError((error as Error)?.message || 'Unable to queue the rent invoice email.');
    } finally { setSending(false); }
  };
  const separate = (tenant.serviceChargeBilling ?? 'separate') === 'separate' && (tenant.serviceCharge ?? 0) > 0;
  const lastIssued = serviceChargeInvoices.find(i => i.tenantId === tenant.id);

  const requestCharge = async () => {
    const period = window.prompt('Billing period for this invoice (e.g. "Q1 2027" or "January 2027"):', 'Annual 2027');
    if (period === null) return;
    const due = window.prompt('Payment due date (YYYY-MM-DD), or leave blank:', tenant.serviceChargeInvoiceDate ?? '');
    if (due === null) return;
    setSending(true); setSaveError(''); setBillingMsg('');
    try {
      await issueServiceCharge({ tenantId: tenant.id, siteId: tenant.siteId, amount: tenant.serviceCharge!, periodLabel: period.trim() || 'Service charge', dueDate: due.trim() || undefined });
      const msg = await queueTenantBillingEmail(tenant.id, 'service_charge', period.trim() || 'Service charge', due.trim() || undefined);
      setBillingMsg(`Service charge invoice issued. ${msg}`);
    } catch (error) {
      setSaveError((error as Error)?.message || 'Unable to issue the service charge invoice.');
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="p-3">
      {editing ? (
        <form onSubmit={saveEdit} aria-label="Tenant billing form" aria-busy={saving} className="space-y-3 bg-slate-50 rounded-xl p-3">
          <fieldset disabled={saving} className="space-y-3">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-2">
            <input className="input" name="tenantName" defaultValue={tenant.name} placeholder="Tenant name" required />
            <input className="input" name="email" type="email" defaultValue={tenant.email} placeholder="Primary email" />
            <input className="input" name="emails" defaultValue={(tenant.emails ?? []).join(', ')} placeholder="Extra emails (comma-separated)" />
            <input className="input" name="phone" defaultValue={tenant.phone} placeholder="Phone" />
            <input className="input" name="monthlyRent" type="number" min={0} defaultValue={tenant.monthlyRent} placeholder="Monthly rent (₦) — or per-unit rents" />
            <input className="input" name="serviceCharge" type="number" min={0} defaultValue={tenant.serviceCharge ?? 0} placeholder="Service charge (₦)" />
            <SearchableSelect className="select" name="serviceChargeBilling" defaultValue={tenant.serviceChargeBilling ?? 'separate'}><option value="separate">Service charge: billed separately</option><option value="included">Service charge: included in rent</option></SearchableSelect>
            <input className="input" name="nextRentDate" type="date" defaultValue={tenant.nextRentDate ?? ''} title="Next rent due date" />
            <input className="input" name="serviceChargeInvoiceDate" type="date" defaultValue={tenant.serviceChargeInvoiceDate ?? ''} title="Next service-charge invoice date" />
            <input className="input" name="leaseExpiry" type="date" defaultValue={tenant.leaseExpiry ?? ''} title="Lease expiry" />
            <SearchableSelect className="select" name="status" defaultValue={tenant.status}><option value="paid">Paid</option><option value="expiring_soon">Expiring soon</option><option value="overdue">Overdue</option></SearchableSelect>
          </div>
          <div className="space-y-2">
            <p className="label">Units</p>
            {editUnits.map((u, i) => (
              <div key={i} className="grid grid-cols-12 gap-2">
                <input className="input col-span-7" placeholder="Unit label" value={u.label} onChange={e => setEditUnits(us => us.map((x, j) => j === i ? { ...x, label: e.target.value } : x))} required={i === 0} />
                <input className="input col-span-4" type="number" min={0} placeholder="Unit rent (₦/mo)" value={u.rent} onChange={e => setEditUnits(us => us.map((x, j) => j === i ? { ...x, rent: e.target.value } : x))} />
                {editUnits.length > 1 && <button type="button" className="col-span-1 btn-ghost text-red-500" onClick={() => setEditUnits(us => us.filter((_, j) => j !== i))}><Trash2 size={13} /></button>}
              </div>
            ))}
            <button type="button" className="btn-secondary text-xs" onClick={() => setEditUnits(us => [...us, { label: '', rent: '' }])}><Plus size={12} />Add unit</button>
          </div>
          <div className="flex gap-2"><button className="btn-primary text-xs"><Save size={12} />{saving ? 'Saving…' : 'Save tenant'}</button><button type="button" onClick={() => setEditing(false)} className="btn-ghost text-xs"><X size={12} />Cancel</button></div>
          </fieldset>
        </form>
      ) : (
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
      <div className="min-w-0 break-words">
        <p className="font-bold text-sm text-slate-800">{tenant.name}</p>
        <p className="text-xs text-slate-500">
          {tenant.units && tenant.units.length > 1
            ? `${tenant.units.map(u => u.label).join(', ')} (${tenant.units.length} units)`
            : tenant.unit}
          {' · '}{tenant.phone} · {formatCurrency(tenant.monthlyRent)}/month{(tenant.serviceCharge ?? 0) > 0 && ` + ${formatCurrency(tenant.serviceCharge!)} service charge${tenant.serviceChargeBilling === 'included' ? ' (in rent)' : ''}`}
        </p>
        {tenant.nextRentDate && (
          <p className={`text-[11px] mt-0.5 font-semibold ${rentDue ? 'text-amber-600' : 'text-slate-400'}`}>
            Next rent due: {new Date(tenant.nextRentDate).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' })}{rentDue && ' — due now'}
            {tenant.leaseExpiry && ` · lease ends ${new Date(tenant.leaseExpiry).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' })}`}
          </p>
        )}
        {separate && (tenant.serviceChargeInvoiceDate || lastIssued) && (
          <p className="text-[11px] text-slate-400 mt-0.5">
            {tenant.serviceChargeInvoiceDate && `Next service-charge invoice: ${new Date(tenant.serviceChargeInvoiceDate).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' })}`}
            {lastIssued && ` · last issued ${new Date(lastIssued.issuedAt).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' })}`}
          </p>
        )}
      </div>
      <div className="text-right">
        <button type="button" onClick={() => setProfileOpen(true)} className="btn-ghost text-xs">View profile & history</button>
        {quickStatus ? <div className="flex gap-2"><SearchableSelect className="select text-xs" value={status} onChange={e => setStatus(e.target.value as Tenant['status'])}><option value="paid">Paid</option><option value="expiring_soon">Expiring soon</option><option value="overdue">Overdue</option></SearchableSelect><button onClick={saveStatus} className="btn-success text-xs py-1">Save</button></div> : <span className={`badge ${tenant.status === 'overdue' ? 'bg-red-100 text-red-700' : tenant.status === 'expiring_soon' ? 'bg-amber-100 text-amber-700' : 'bg-emerald-100 text-emerald-700'}`}>{tenant.status.replace('_', ' ')}</span>}
        {canEdit && (
          <button onClick={() => void sendRentInvoice()} disabled={sending} className={`block text-[11px] mt-1 font-bold ${rentDue ? 'text-amber-600' : 'text-brand-600'}`}>
            {sending ? 'Sending…' : rentDue ? '⚠ Rent due — send invoice →' : 'Send rent invoice →'}
          </button>
        )}
        {canEdit && <button onClick={openEdit} className="block text-[11px] text-brand-600 mt-1 font-semibold">Edit tenant →</button>}
        {canEdit && !quickStatus && <button onClick={() => setQuickStatus(true)} className="block text-[11px] text-brand-600 mt-1">Change status</button>}
        {canEdit && <button onClick={() => agreementRef.current?.click()} disabled={saving} className="block text-[11px] text-brand-600 mt-1 font-semibold">{saving ? 'Uploading…' : 'Upload tenancy agreement →'}</button>}
        <input ref={agreementRef} type="file" accept=".pdf,.png,.jpg,.jpeg,.webp" hidden onChange={e => { void uploadAgreement(e.target.files?.[0]); e.target.value = ''; }} />
        {documents.map(doc => <button key={doc.id} onClick={() => void tenantDocumentDownload(doc).then(url => window.open(url, '_blank'))} className="block text-[11px] text-slate-500 mt-1 truncate max-w-[220px]" title={doc.name}><FileText size={10} className="inline mr-1" />{doc.name}</button>)}
        {canEdit && <button onClick={() => void remove()} className="block text-[11px] text-red-600 mt-1">Delete tenant</button>}
        {canEdit && separate && (
          <button onClick={() => void requestCharge()} disabled={sending} className="block text-[11px] text-brand-600 mt-1 font-semibold">
            {sending ? 'Issuing…' : 'Request service charge →'}
          </button>
        )}
      </div>
      </div>
      )}
      {saveError && <p role="alert" className="text-sm text-red-600 mt-2">{saveError}</p>}
      {billingMsg && <p role="status" className="text-sm text-emerald-700 mt-2">{billingMsg}</p>}
      {profileOpen && <TenantProfile key={tenant.id} tenant={tenant} onClose={() => setProfileOpen(false)} />}
    </div>
  );
}
