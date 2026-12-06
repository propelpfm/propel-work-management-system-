import { useMemo, useState, type FormEvent } from 'react';
import { Pencil, Plus, Search, Settings2, Store, User, XCircle } from 'lucide-react';
import { useStore, reportSaveError } from '../../store/useStore';
import { formatCurrency, vendorMatches } from '../../utils/helpers';
import type { Vendor } from '../../types';
import { SearchableSelect } from '../../components/shared/SearchableSelect';

const CATEGORIES = ['Electrical', 'Plumbing', 'HVAC & MEP', 'Lock & access', 'Cleaning & janitorial', 'Pool & water', 'Generator', 'Lift maintenance', 'Horticulture', 'Fumigation', 'Civil / building works', 'Diesel supply', 'Other'];
const BANKS = ['Access Bank', 'First Bank', 'GTBank', 'UBA', 'Zenith Bank', 'Union Bank', 'Fidelity Bank', 'Ecobank'];

export default function FinanceVendors() {
  const { vendors, vendorFieldDefs, upsertVendor, upsertVendorFieldDef } = useStore();
  const [query, setQuery] = useState('');
  const [showForm, setShowForm] = useState(false);
  const [editing, setEditing] = useState<Vendor | null>(null);
  const [saving, setSaving] = useState(false);
  const [showFields, setShowFields] = useState(false);
  const [newField, setNewField] = useState({ label: '', required: false });
  const filtered = useMemo(() => vendors.filter(v => vendorMatches(v, query)), [vendors, query]);
  const customDefs = vendorFieldDefs.filter(d => d.active);

  const openForm = (vendor?: Vendor) => { setEditing(vendor ?? null); setShowForm(true); };
  const closeForm = () => { setShowForm(false); setEditing(null); };

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const el = event.currentTarget.elements as unknown as Record<string, HTMLInputElement | HTMLSelectElement>;
    const customFields: Record<string, string> = { ...(editing?.customFields ?? {}) };
    for (const def of customDefs) customFields[def.id] = el[`cf_${def.id}`]?.value.trim() ?? '';
    setSaving(true);
    try {
      await upsertVendor({
        ...(editing ?? {
          id: crypto.randomUUID(), type: 'recurring' as const, riskScore: 'low' as const, tier: '3' as const,
          totalJobsCompleted: 0, totalAmountPaid: 0, avgCompletionDays: 0, lastJobDate: '',
          verified: false, approvalStatus: 'approved' as const, createdAt: new Date().toISOString(),
        }),
        name: el.vendorName.value, category: el.category.value,
        rcNumber: el.rcNumber.value, exemptionNotes: el.exemptionNotes.value, tin: el.tin.value,
        bankName: el.bank.value, accountNumber: el.accountNo.value, accountName: el.accountName.value,
        contactPerson: el.contactPerson.value, phone: el.phone.value, email: el.email.value.trim(), alias: el.alias.value.trim(),
        customFields,
      });
      closeForm();
    } catch (error) { reportSaveError(error); } finally { setSaving(false); }
  };

  const addField = async (event: FormEvent) => {
    event.preventDefault();
    if (!newField.label.trim()) return;
    setSaving(true);
    try {
      await upsertVendorFieldDef({ label: newField.label, required: newField.required, position: customDefs.length });
      setNewField({ label: '', required: false });
    } catch (error) { reportSaveError(error); } finally { setSaving(false); }
  };

  return (
    <div className="space-y-6">
      <div className="dash-header">
        <div className="flex items-start justify-between gap-4 flex-wrap">
          <div>
            <p className="text-white/50 text-xs font-bold uppercase tracking-widest mb-1">Finance</p>
            <h1 className="text-2xl font-black text-white tracking-tight">Vendors</h1>
            <p className="text-white/60 text-sm mt-1">Every registered vendor, including those registered by facility managers. Finance can create vendors, complete missing details, and manage extra form fields.</p>
          </div>
          <div className="flex gap-2">
            <button onClick={() => setShowFields(v => !v)} className="btn-white-glass"><Settings2 size={14} />Form fields</button>
            <button onClick={() => openForm()} className="btn-white-glass"><User size={14} />Register vendor</button>
          </div>
        </div>
      </div>

      {showFields && (
        <div className="card p-5 space-y-3">
          <h2 className="font-black text-slate-900">Extra vendor form fields</h2>
          <p className="text-xs text-slate-500">Fields you add here appear on the vendor form everywhere vendors are registered — finance, procurement and facility managers. Mandatory fields must be filled in before a vendor can be saved.</p>
          <form onSubmit={addField} className="flex flex-wrap items-end gap-3">
            <div className="form-group flex-1 min-w-48"><label className="label">Field label</label><input className="input" value={newField.label} onChange={e => setNewField(v => ({ ...v, label: e.target.value }))} placeholder="e.g. Pension PIN, VAT certificate no." required /></div>
            <label className="flex items-center gap-2 text-sm text-slate-700 pb-2"><input type="checkbox" checked={newField.required} onChange={e => setNewField(v => ({ ...v, required: e.target.checked }))} />Mandatory</label>
            <button className="btn-primary" disabled={saving}><Plus size={13} />Add field</button>
          </form>
          {customDefs.length > 0 && (
            <ul className="divide-y divide-slate-100">
              {customDefs.map(d => (
                <li key={d.id} className="flex items-center justify-between py-2 text-sm">
                  <span className="font-semibold text-slate-700">{d.label}{d.required && <span className="text-red-500 ml-1">*</span>}{!d.required && <span className="text-slate-400 text-xs ml-2">optional</span>}</span>
                  <button type="button" disabled={saving} className="text-xs text-red-600 font-bold" onClick={() => void upsertVendorFieldDef({ id: d.id, label: d.label, active: false }).catch(reportSaveError)}>Remove</button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {showForm && (
        <form key={editing?.id ?? 'new'} onSubmit={submit} className="card p-5 space-y-4">
          <div className="flex items-center justify-between"><h2 className="font-black text-slate-900">{editing ? `Edit ${editing.name}` : 'Register vendor'}</h2><button type="button" onClick={closeForm}><XCircle size={18} className="text-slate-400" /></button></div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="form-group"><label className="label">Vendor / business name *</label><input name="vendorName" className="input" defaultValue={editing?.name} required /></div>
            <div className="form-group"><label className="label">Also known as</label><input name="alias" className="input" defaultValue={editing?.alias} placeholder="Trading name or abbreviation" /></div>
            <div className="form-group"><label className="label">Category</label><SearchableSelect name="category" className="select" defaultValue={editing?.category}>{CATEGORIES.map(c => <option key={c} value={c}>{c}</option>)}</SearchableSelect></div>
            <div className="form-group"><label className="label">Contact person</label><input name="contactPerson" className="input" defaultValue={editing?.contactPerson} /></div>
            <div className="form-group"><label className="label">Phone *</label><input name="phone" className="input" defaultValue={editing?.phone} required /></div>
            <div className="form-group"><label className="label">Email</label><input name="email" type="email" className="input" defaultValue={editing?.email} /></div>
            <div className="form-group"><label className="label">RC number *</label><input name="rcNumber" className="input" defaultValue={editing?.rcNumber} required /></div>
            <div className="form-group"><label className="label">Tax ID / TIN</label><input name="tin" className="input" defaultValue={editing?.tin} /></div>
            <div className="form-group md:col-span-2"><label className="label">Exemption notes</label><input name="exemptionNotes" className="input" defaultValue={editing?.exemptionNotes} placeholder="Explain tax or compliance exemption" /></div>
            {customDefs.map(d => (
              <div key={d.id} className="form-group"><label className="label">{d.label}{d.required ? ' *' : ''}</label><input name={`cf_${d.id}`} className="input" defaultValue={editing?.customFields?.[d.id] ?? ''} required={d.required} /></div>
            ))}
          </div>
          <div className="p-4 bg-slate-50 rounded-xl space-y-3">
            <p className="text-[10px] font-bold text-brand-600 tracking-widest">PAYMENT DETAILS</p>
            <div className="form-group"><label className="label">Account name *</label><input name="accountName" className="input" defaultValue={editing?.accountName} required /></div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="form-group"><label className="label">Bank</label><SearchableSelect name="bank" className="select" defaultValue={editing?.bankName}>{BANKS.map(b => <option key={b} value={b}>{b}</option>)}</SearchableSelect></div>
              <div className="form-group"><label className="label">Account number *</label><input name="accountNo" className="input" maxLength={10} defaultValue={editing?.accountNumber} required /></div>
            </div>
          </div>
          <button className="btn-primary" disabled={saving}>{saving ? 'Saving…' : editing ? 'Save changes' : 'Save vendor'}</button>
        </form>
      )}

      <div className="card overflow-hidden">
        <div className="p-5 border-b border-slate-100 flex items-center gap-2"><Store size={18} className="text-brand-600" /><h2 className="font-black text-slate-900">Vendor register</h2><span className="badge b-neu ml-auto">{filtered.length}</span></div>
        <div className="p-4 border-b border-slate-100 relative">
          <Search size={15} className="absolute left-7 top-1/2 -translate-y-1/2 text-slate-400" />
          <input className="input pl-9" placeholder="Search vendors by name, alias, email, phone or category…" value={query} onChange={e => setQuery(e.target.value)} />
        </div>
        <div className="divide-y divide-slate-100">
          {filtered.length === 0 && <p className="p-6 text-sm text-slate-400">No vendors match.</p>}
          {filtered.map(v => (
            <div key={v.id} className="p-4 flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="font-bold text-slate-800">{v.name}{v.alias && <span className="text-xs font-normal text-slate-500"> · {v.alias}</span>}</p>
                {(v.phone || v.email || v.contactPerson) && <p className="text-xs text-slate-500">{v.contactPerson}{v.contactPerson && (v.phone || v.email) ? ' · ' : ''}{v.phone}{v.phone && v.email ? ' · ' : ''}{v.email && <a className="text-brand-600" href={`mailto:${v.email}`}>{v.email}</a>}</p>}
                <p className="text-xs text-slate-500 mt-0.5">{v.category} · {v.bankName} {v.accountNumber}{v.accountName ? ` (${v.accountName})` : ''}</p>
                <p className="text-xs text-slate-600 mt-1 font-semibold">
                  {v.rcNumber ? `RC ${v.rcNumber}` : <span className="text-amber-600 font-normal">No RC number</span>}
                  {v.tin ? ` · TIN ${v.tin}` : ''}
                  {v.exemptionNotes ? ` · ${v.exemptionNotes}` : ''}
                </p>
                {customDefs.some(d => v.customFields?.[d.id]) && (
                  <p className="text-xs text-slate-500 mt-0.5">{customDefs.filter(d => v.customFields?.[d.id]).map(d => `${d.label}: ${v.customFields![d.id]}`).join(' · ')}</p>
                )}
              </div>
              <div className="text-right flex flex-col items-end gap-2 shrink-0">
                <div><p className="text-sm font-black">{v.totalJobsCompleted}</p><p className="text-[11px] text-slate-500">jobs</p><p className="text-sm font-bold text-slate-700 mt-1">{formatCurrency(v.totalAmountPaid)}</p></div>
                <button onClick={() => openForm(v)} className="btn-secondary !py-1 !px-2 text-xs"><Pencil size={12} />Edit</button>
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
