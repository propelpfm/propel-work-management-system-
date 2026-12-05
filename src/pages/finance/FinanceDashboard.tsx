import { Fragment, useMemo, useRef, useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { Building2, Plus, Pencil, Wallet, Receipt, CheckCircle, BookOpen, ChevronDown, ChevronRight, Trash2, Store, Upload } from 'lucide-react';
import { useStore } from '../../store/useStore';
import { categoryBalance, lineItemBalance, saveFacilityBudget, saveFacilityLineItemBudget, saveFacilityCategory, saveFacilityLineItem, deleteFacilityCategory, deleteFacilityLineItem, useFacilityFinance, type FacilityCategory, type FacilityLineItem } from '../../lib/facilityFinance';
import { downloadFinanceWorkbook, readFinanceImportFile } from '../../lib/financeWorkbook';
import { formatCurrency } from '../../utils/helpers';
import AppOverlay from '../../components/shared/AppOverlay';
import { SearchableSelect } from '../../components/shared/SearchableSelect';

const months = Array.from({ length: 12 }, (_, i) => new Date(2026, i, 1).toLocaleString('en', { month: 'short' }));
export default function FinanceDashboard() {
  const navigate = useNavigate();
  const { currentUser, sites, requests, financeAdvanced, setFinanceAdvanced, finAccounts } = useStore();
  const { categories, lineItems, allocations, itemAllocations, payments, loading, error, refresh } = useFacilityFinance();
  const [selectedSite, setSelectedSite] = useState('');
  const siteId = selectedSite || sites[0]?.id || '';
  const [year, setYear] = useState(new Date().getFullYear());
  const [startMonth, setStartMonth] = useState(1);
  const win = useMemo(() => Array.from({ length: 12 }, (_, i) => { const off = startMonth - 1 + i; return { y: year + (off >= 12 ? 1 : 0), m: (off % 12) + 1 }; }), [year, startMonth]);
  const [selIdx, setSelIdx] = useState<number | null>(0);
  const sel = selIdx === null ? null : win[selIdx];
  const ymLabel = (y: number, m: number) => `${months[m - 1]} ${y}`;
  const winLabel = `${ymLabel(win[0].y, win[0].m)} – ${ymLabel(win[11].y, win[11].m)}`;
  const [categoryForm, setCategoryForm] = useState<{ id?: string; siteId: string; name: string; active: boolean; accountId: string } | null>(null);
  const [budgetForm, setBudgetForm] = useState<{ category: FacilityCategory; lineItem?: FacilityLineItem; values: string[] } | null>(null);
  const [lineItemForm, setLineItemForm] = useState<{ id?: string; category: FacilityCategory; code: string; name: string; itemType: string; sourceBudgetLine: string; active: boolean; accountId: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [saveError, setSaveError] = useState('');
  const uploadRef = useRef<HTMLInputElement>(null);
  const [uploadMsg, setUploadMsg] = useState('');

  // Budget upload: a CSV/xlsx whose first column is a GL account code or line-item
  // code; month columns (Jan…Dec) map onto the budget window, or an "annual"
  // column is spread evenly across the 12 window months.
  const uploadBudgets = async (file: File) => {
    setBusy(true); setUploadMsg('');
    try {
      const { headers, rows: data } = await readFinanceImportFile(file);
      const codeIdx = headers.findIndex(h => /^(code|account|account code|gl|gl code)$/i.test(h.trim()));
      const annualIdx = headers.findIndex(h => /^(annual|total|amount|year)$/i.test(h.trim()));
      const monthIdx = headers.map((h, i) => {
        const m = h.trim().toLowerCase().slice(0, 3);
        return { i, m: months.findIndex(x => x.toLowerCase() === m) };
      }).filter(x => x.m >= 0);
      if (codeIdx < 0 || (monthIdx.length === 0 && annualIdx < 0))
        throw new Error('Columns needed: a code column plus either month columns (Jan…Dec) or an annual column.');
      const siteItems = lineItems.filter(i => siteCategories.some(c => c.id === i.category_id));
      let ok = 0; const errors: string[] = [];
      for (const r of data) {
        const code = (r[codeIdx] ?? '').trim();
        if (!code) continue;
        const item = siteItems.find(i => i.code.toLowerCase() === code.toLowerCase()
          || (i.account_id && finAccounts.find(a => a.id === i.account_id)?.code.toLowerCase() === code.toLowerCase()));
        if (!item) { errors.push(`${code}: no matching line item`); continue; }
        let values: number[];
        if (monthIdx.length > 0) {
          values = win.map(w => {
            const col = monthIdx.find(x => x.m === w.m - 1);
            const n = col ? Number((r[col.i] ?? '').replace(/[₦,\s]/g, '')) : 0;
            return Number.isFinite(n) && n >= 0 ? Math.round(n * 100) / 100 : 0;
          });
        } else {
          const annual = Number((r[annualIdx] ?? '').replace(/[₦,\s]/g, ''));
          if (!Number.isFinite(annual) || annual < 0) { errors.push(`${code}: invalid annual amount`); continue; }
          const each = Math.floor(annual * 100 / 12) / 100;
          values = Array.from({ length: 12 }, (_, i) => i === 11 ? Math.round((annual - each * 11) * 100) / 100 : each);
        }
        try { await saveFacilityLineItemBudget(item.id, year, startMonth, values); ok++; }
        catch (e) { errors.push(`${code}: ${e instanceof Error ? e.message : 'save failed'}`); }
      }
      await refresh();
      setUploadMsg(`${ok} line item${ok === 1 ? '' : 's'} updated${errors.length ? ` · skipped: ${errors.slice(0, 6).join('; ')}${errors.length > 6 ? ` (+${errors.length - 6} more)` : ''}` : ''}`);
    } catch (e) { setUploadMsg(e instanceof Error ? e.message : 'Could not read the file'); }
    finally { setBusy(false); }
  };
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [deleteError, setDeleteError] = useState('');
  const toggleExpand = (id: string) => setExpanded(prev => { const next = new Set(prev); if (next.has(id)) next.delete(id); else next.add(id); return next; });
  const siteCategories = categories.filter(c => c.site_id === siteId);
  const rows = siteCategories.map(c => ({ ...c, ...categoryBalance(c.id, year, null, allocations, payments, requests, win, sel), annual: categoryBalance(c.id, year, null, allocations, payments, requests, win).allocated }));
  const totals = rows.reduce((s, r) => ({ annual: s.annual + r.annual, allocated: s.allocated + r.allocated, pending: s.pending + r.pending, spent: s.spent + r.spent, remaining: s.remaining + r.remaining }), { annual: 0, allocated: 0, pending: 0, spent: 0, remaining: 0 });
  const periodPayments = payments.filter(p => p.site_id === siteId && (sel ? p.paid_on.startsWith(`${sel.y}-${String(sel.m).padStart(2, '0')}`) : win.some(w => p.paid_on.startsWith(`${w.y}-${String(w.m).padStart(2, '0')}`))));
  const missing = periodPayments.filter(p => !p.receipt_url);
  const queue = requests.filter(r => r.siteId === siteId && ['PAYMENT_PENDING', 'ADMIN_APPROVED'].includes(r.status));
  const save = async (event: FormEvent) => {
    event.preventDefault(); setBusy(true); setSaveError('');
    try {
      if (categoryForm) await saveFacilityCategory(categoryForm.siteId, categoryForm.name, categoryForm.id, categoryForm.active, categoryForm.accountId || undefined);
      if (budgetForm) {
        if (budgetForm.lineItem) await saveFacilityLineItemBudget(budgetForm.lineItem.id, year, startMonth, budgetForm.values.map(Number));
        else await saveFacilityBudget(budgetForm.category.id, year, startMonth, budgetForm.values.map(Number));
      }
      if (lineItemForm) await saveFacilityLineItem({ id: lineItemForm.id, categoryId: lineItemForm.category.id, siteId: lineItemForm.category.site_id, code: lineItemForm.code, name: lineItemForm.name, itemType: lineItemForm.itemType, sourceBudgetLine: lineItemForm.sourceBudgetLine, active: lineItemForm.active, accountId: lineItemForm.accountId || undefined });
      setCategoryForm(null); setBudgetForm(null); setLineItemForm(null); await refresh();
    } catch (e) { setSaveError(e instanceof Error ? e.message : 'Could not save changes'); }
    finally { setBusy(false); }
  };
  const editBudget = (category: FacilityCategory, lineItem?: FacilityLineItem) => {
    setSaveError('');
    setBudgetForm(lineItem
      ? { category, lineItem, values: win.map(w => String(itemAllocations.find(a => a.line_item_id === lineItem.id && a.year === w.y && a.month === w.m)?.amount ?? 0)) }
      : { category, values: win.map(w => String(allocations.find(a => a.category_id === category.id && a.year === w.y && a.month === w.m)?.amount ?? 0)) });
  };
  const removeLineItem = async (item: FacilityLineItem) => {
    if (!window.confirm(`Delete “${item.code} · ${item.name}”? If it is used by requests it will be deactivated instead.`)) return;
    setDeleteError('');
    try { await deleteFacilityLineItem(item.id); await refresh(); }
    catch (e) { setDeleteError(e instanceof Error ? e.message : 'Could not delete the line item'); }
  };
  const removeCategory = async (category: FacilityCategory) => {
    if (!window.confirm(`Delete category “${category.name}”? If it has budgets, payments or line items it must be deactivated instead.`)) return;
    setDeleteError('');
    try { await deleteFacilityCategory(category.id); await refresh(); }
    catch (e) { setDeleteError(e instanceof Error ? e.message : 'Could not delete the category — deactivate it instead'); }
  };
  return <div className="space-y-5">
    <header className="dash-header flex items-center justify-between gap-4 flex-wrap">
      <div><p className="text-xs uppercase tracking-widest text-slate-400">Facility finance</p><h1 className="text-xl font-semibold text-white mt-1">Budgets & payments</h1><p className="text-sm text-slate-400 mt-1">{currentUser?.name}<br />Finance · Facility category allocations, approved requests and payment evidence</p></div>
      <div className="flex gap-2 flex-wrap">
        <button className="btn-secondary" onClick={() => navigate('/finance/company-budget')}><Building2 size={15} /> Company budget</button>
        <button className="btn-secondary" onClick={() => navigate('/finance/vendors')}><Store size={15} /> Vendors</button>
        <button className="btn-primary" onClick={() => navigate('/finance/payments')}><Wallet size={15} /> Payment queue</button>
        <button className="btn-secondary" onClick={() => { if (financeAdvanced) setFinanceAdvanced(false); else { setFinanceAdvanced(true); navigate('/finance/ledger'); } }}><BookOpen size={15} /> {financeAdvanced ? 'Standard view' : 'Advanced mode'}</button>
      </div>
    </header>
    <div className="flex gap-2 flex-wrap">
      {([['/finance', 'Facility budgets'], ['/finance/company-budget', 'Company budget'], ['/finance/ledger/reports/budget', 'Ledger budget vs actual']] as const).map(([to, label]) => (
        <button key={to} onClick={() => navigate(to)} className={`text-xs font-bold px-3 py-1.5 rounded-lg border ${to === '/finance' ? 'bg-brand-600 text-white border-brand-600' : 'bg-white border-slate-200 text-slate-500'}`}>{label}</button>
      ))}
    </div>
    <div className="card p-4 flex items-end flex-wrap gap-4">
      <label className="text-xs font-semibold flex-1 min-w-48">Facility<SearchableSelect className="input mt-1" value={siteId} onChange={e => setSelectedSite(e.target.value)}><option value="" disabled>Select facility</option>{sites.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}</SearchableSelect></label>
      <label className="text-xs font-semibold">Budget year<SearchableSelect className="input mt-1 w-28" value={year} onChange={e => setYear(Number(e.target.value))}>{Array.from({ length: 15 }, (_, i) => new Date().getFullYear() - 4 + i).map(y => <option key={y} value={y}>{y}</option>)}</SearchableSelect></label>
      <label className="text-xs font-semibold">Year starts<SearchableSelect className="input mt-1 w-32" value={startMonth} onChange={e => setStartMonth(Number(e.target.value))}>{months.map((m, i) => <option key={m} value={i + 1}>{m}</option>)}</SearchableSelect></label>
      <label className="text-xs font-semibold">Period<SearchableSelect className="input mt-1 w-36" value={selIdx ?? ''} onChange={e => setSelIdx(e.target.value === '' ? null : Number(e.target.value))}><option value="">Full period</option>{win.map((w, i) => <option key={i} value={i}>{ymLabel(w.y, w.m)}</option>)}</SearchableSelect></label>
      <p className="text-[11px] text-slate-400 self-end pb-2">Budget year runs {winLabel}.</p>
      <button disabled={!siteId || loading || !!error} className="btn-primary" onClick={() => { setSaveError(''); setCategoryForm({ siteId, name: '', active: true, accountId: '' }); }}><Plus size={14} /> Create category</button>
      <button disabled={!siteId || loading || !!error || busy} className="btn-secondary" onClick={() => uploadRef.current?.click()}><Upload size={14} /> Upload budget</button>
      <button disabled={!siteId || loading || !!error} className="btn-secondary" onClick={() => {
        const siteItems = lineItems.filter(i => siteCategories.some(c => c.id === i.category_id));
        void downloadFinanceWorkbook(`budget-template-${sites.find(s => s.id === siteId)?.name ?? 'facility'}-${year}`, ['code', 'name', 'account code', ...months],
          siteItems.map(i => [i.code, i.name, finAccounts.find(a => a.id === i.account_id)?.code ?? '',
            ...months.map((_, mi) => { const w = win.find(w => w.m === mi + 1); return w ? itemAllocations.find(a => a.line_item_id === i.id && a.year === w.y && a.month === w.m)?.amount ?? 0 : 0; })]));
      }}>Download template</button>
      <input ref={uploadRef} type="file" accept=".csv,.xlsx" className="hidden" onChange={e => { const f = e.target.files?.[0]; if (f) void uploadBudgets(f); e.target.value = ''; }} />
    </div>
    {uploadMsg && <p className={`text-xs font-semibold rounded-lg px-3 py-2 ${uploadMsg.includes('updated') ? 'text-emerald-700 bg-emerald-50' : 'text-red-700 bg-red-50'}`}>{uploadMsg} <span className="font-normal text-slate-500">— columns: code (GL account or line-item code), then either Jan–Dec month columns or an annual amount spread across the {winLabel} window.</span></p>}
    {error && <div className="card p-4 text-red-700" role="alert">Facility finance could not load: {error}<button className="ml-3 underline" onClick={() => void refresh()}>Retry</button></div>}
    {loading ? <div className="card p-12 text-center">Loading facility budgets…</div> : !error && <>
      <div className="grid grid-cols-2 xl:grid-cols-6 gap-4">{[
        [`Allocated budget (${winLabel})`, formatCurrency(totals.annual), <Building2 size={18} />],
        [`Plan — ${sel ? ymLabel(sel.y, sel.m) : 'full period'}`, formatCurrency(totals.allocated), <Building2 size={18} />],
        ['Committed (open requests)', formatCurrency(totals.pending), <Wallet size={18} />],
        [`Paid spending — ${sel ? ymLabel(sel.y, sel.m) : 'full period'}`, formatCurrency(totals.spent), <CheckCircle size={18} />],
        ['Available balance (annual)', formatCurrency(totals.remaining), <Wallet size={18} />],
        ['Receipts outstanding', String(missing.length), <Receipt size={18} />],
      ].map(([label, value, icon], i) => <div key={i} className="card p-5"><div className="text-brand-600 mb-3">{icon}</div><p className={`text-xl font-bold ${label === 'Available balance' && totals.remaining < 0 ? 'text-red-600' : ''}`}>{value}</p><p className="text-xs text-slate-500 mt-1">{label}</p></div>)}</div>
      <section className="card overflow-hidden">
        {deleteError && <div className="p-3 text-sm text-red-700 bg-red-50 border-b border-red-100" role="alert">{deleteError}</div>}
        <div className="p-5 border-b border-slate-100"><h2 className="font-bold">Facility budget mapping · {winLabel}</h2><p className="text-xs text-slate-500 mt-1">The budget year is 12 months from the chosen start — e.g. Oct 2026 runs to Sep 2027 — and its budget is the sum of those monthly allocations. The monthly figures pace the year, while spending draws down the annual total. Open requests commit their amount immediately; payment moves it to paid spending. Overspending is allowed and shown as a negative, exceeded balance.</p></div>
        {rows.length ? <div className="overflow-x-auto"><table className="w-full text-sm text-left min-w-[760px]"><thead className="bg-slate-50 text-xs text-slate-500"><tr>{['Category', 'Annual budget', 'Month plan', 'Committed', 'Paid / spent', 'Available (annual)', 'Actions'].map(h => <th className="px-5 py-3" key={h}>{h}</th>)}</tr></thead><tbody className="divide-y divide-slate-100">{rows.map(r => {
          const items = lineItems.filter(item => item.category_id === r.id);
          const isOpen = expanded.has(r.id);
          return <Fragment key={r.id}>
          <tr className={items.length ? 'cursor-pointer hover:bg-slate-50' : ''} onClick={items.length ? () => toggleExpand(r.id) : undefined}>
          <td className="px-5 py-4"><div className="flex items-start gap-2">{items.length > 0 && <span className="mt-1 text-slate-400 flex-shrink-0">{isOpen ? <ChevronDown size={15} /> : <ChevronRight size={15} />}</span>}<div><p className="font-semibold">{r.code ? <span className="text-brand-600 mr-1">{r.code}</span> : null}{r.name}</p><span className={`text-xs ${r.active ? 'text-emerald-600' : 'text-slate-400'}`}>{r.active ? 'Active in FM requests' : 'Inactive · history retained'}{r.category_group ? ` · ${r.category_group}` : ''}{r.budget_type ? ` · ${r.budget_type}` : ''}</span>{items.length > 0 && <span className="block text-[11px] text-slate-400 mt-0.5">{items.filter(i => i.active).length} sub-item{items.filter(i => i.active).length === 1 ? '' : 's'} — click to expand</span>}</div></div></td>
          <td className="px-5 py-4">{formatCurrency(r.annual)}</td><td className="px-5 py-4">{formatCurrency(r.allocated)}</td><td className="px-5 py-4">{formatCurrency(r.pending)}</td><td className="px-5 py-4">{formatCurrency(r.spent)}</td>
          <td className="px-5 py-4 font-semibold"><span className={r.remaining < 0 ? 'text-red-600' : ''}>{formatCurrency(r.remaining)}</span>{r.remaining < 0 && <span className="block text-xs font-semibold text-red-600 mt-0.5">Budget exceeded</span>}</td>
          <td className="px-5 py-4" onClick={e => e.stopPropagation()}><div className="flex gap-2 flex-wrap"><button className="btn-secondary text-xs" onClick={() => { setSaveError(''); setCategoryForm({ id: r.id, siteId: r.site_id, name: r.name, active: r.active, accountId: r.account_id ?? '' }); }}><Pencil size={12} /> Edit</button><button className="btn-secondary text-xs" onClick={() => { setSaveError(''); setLineItemForm({ category: r, code: '', name: '', itemType: '', sourceBudgetLine: '', active: true, accountId: '' }); }}><Plus size={12} /> Add line item</button><span className="text-[11px] text-slate-400 self-center">Budget = sub-item total</span><button className="btn-secondary text-xs text-red-600" onClick={() => void removeCategory(r)} title="Delete category"><Trash2 size={12} /></button></div></td>
          </tr>
          {isOpen && items.map(item => {
            const b = lineItemBalance(item.id, year, null, itemAllocations, payments, requests, win, sel);
            const annual = lineItemBalance(item.id, year, null, itemAllocations, payments, requests, win).allocated;
            return <tr key={item.id} className="bg-slate-50/60">
            <td className="px-5 py-3 pl-12"><p className="text-sm font-semibold"><span className="text-brand-600 mr-1">{item.code}</span>{item.name}</p><span className={`text-[11px] ${item.active ? 'text-slate-400' : 'text-red-500'}`}>{item.item_type}{item.active ? '' : ' · inactive'}{item.advance_funded ? ' · utilities float' : ''}</span>{item.account_id ? <span className="block text-[11px] text-slate-400">Ledger: {finAccounts.find(a => a.id === item.account_id)?.code ?? ''} {finAccounts.find(a => a.id === item.account_id)?.name ?? item.account_id}</span> : <span className="block text-[11px] text-amber-600">No ledger account — required; edit to link one</span>}</td>
            <td className="px-5 py-3 text-sm">{formatCurrency(annual)}</td><td className="px-5 py-3 text-sm">{formatCurrency(b.allocated)}</td><td className="px-5 py-3 text-sm">{formatCurrency(b.pending)}</td><td className="px-5 py-3 text-sm">{formatCurrency(b.spent)}</td>
            <td className="px-5 py-3 text-sm font-semibold"><span className={b.remaining < 0 ? 'text-red-600' : ''}>{formatCurrency(b.remaining)}</span></td>
            <td className="px-5 py-3"><div className="flex gap-2 flex-wrap"><button className="btn-secondary text-xs" onClick={() => { setSaveError(''); setLineItemForm({ id: item.id, category: r, code: item.code, name: item.name, itemType: item.item_type, sourceBudgetLine: item.source_budget_line ?? '', active: item.active, accountId: item.account_id ?? '' }); }}><Pencil size={12} /> Edit</button><button className="btn-secondary text-xs" onClick={() => editBudget(r, item)}>Edit budget</button><button className="btn-secondary text-xs text-red-600" onClick={() => void removeLineItem(item)} title="Delete line item"><Trash2 size={12} /></button></div></td>
            </tr>;
          })}
          </Fragment>;
        })}</tbody></table></div> : <div className="p-12 text-center"><Building2 className="mx-auto text-brand-600 mb-3" /><h3 className="font-bold">Map this facility’s budget</h3><p className="text-sm text-slate-500 mt-2">Create a category, allocate its annual budget across months, then record approved request payments against it.</p></div>}
      </section>
      <div className="grid md:grid-cols-2 gap-4"><section className="card p-5"><h2 className="font-bold">Approved requests</h2><p className="text-sm text-slate-500 mt-2">{queue.length} requests awaiting payment for this facility.</p><button className="btn-primary mt-4" onClick={() => navigate('/finance/payments')}>Review payment queue</button></section><section className="card p-5"><h2 className="font-bold">Payment evidence</h2><p className="text-sm text-slate-500 mt-2">{periodPayments.length} payments recorded · {missing.length} awaiting receipts in this period.</p><button className="btn-secondary mt-4" onClick={() => navigate('/finance/receipts')}>View paid requests & receipts</button></section></div>
      {requests.some(r => r.siteId === siteId && ['PAID', 'CLOSED'].includes(r.status) && !payments.some(p => p.request_id === r.id)) && <p className="text-xs text-amber-700">Historical paid requests without category mappings are retained in the payment register but excluded from these new category budgets.</p>}
    </>}
    {(categoryForm || budgetForm || lineItemForm) && <AppOverlay aria-label={categoryForm ? 'Facility category' : lineItemForm ? 'Facility line item' : 'Facility budget'} className="bg-black/40 flex items-center justify-center p-4"><form onSubmit={save} className="card w-full max-w-2xl p-6 max-h-[90vh] overflow-auto">
      <h2 className="font-bold text-lg">{categoryForm ? categoryForm.id ? 'Edit category' : 'Create facility category' : lineItemForm ? `${lineItemForm.id ? 'Edit' : 'Add'} FM line item · ${lineItemForm.category.name}` : `Edit budget · ${winLabel} · ${budgetForm?.lineItem ? `${budgetForm.lineItem.code} ${budgetForm.lineItem.name}` : budgetForm?.category.name}`}</h2>
      {categoryForm && <div className="space-y-4 mt-5"><label className="block text-sm">Category name<input className="input mt-1" required maxLength={100} value={categoryForm.name} onChange={e => setCategoryForm({ ...categoryForm, name: e.target.value })} /></label><p className="text-xs text-slate-400">Ledger mapping and budgets live on this category's sub-items — the category budget is the sum of its sub-items.</p><label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={categoryForm.active} onChange={e => setCategoryForm({ ...categoryForm, active: e.target.checked })} />Available for new FM requests</label></div>}
      {lineItemForm && <div className="space-y-4 mt-5"><div className="grid grid-cols-1 sm:grid-cols-2 gap-3"><label className="block text-sm">Line item code<input className="input mt-1" required maxLength={20} placeholder="PWR-04" value={lineItemForm.code} onChange={e => setLineItemForm({ ...lineItemForm, code: e.target.value.toUpperCase() })} /></label><label className="block text-sm">Type<SearchableSelect className="input mt-1" required value={lineItemForm.itemType} onChange={e => setLineItemForm({ ...lineItemForm, itemType: e.target.value })}><option value="">Select type</option>{['Personnel','Planned Maintenance','Repairs & Consumables','Service Contract','Utility','Certification','Statutory','One-off','Open Budget'].map(t => <option key={t} value={t}>{t}</option>)}</SearchableSelect></label></div><label className="block text-sm">Ledger account *<SearchableSelect className="input mt-1" required value={lineItemForm.accountId} onChange={e => setLineItemForm({ ...lineItemForm, accountId: e.target.value })}><option value="">Pick the GL expense line this spend posts to…</option>{finAccounts.filter(a => ['Expense', 'Cost of Goods Sold', 'Other Expense'].includes(a.type)).map(a => <option key={a.id} value={a.id}>{a.code} · {a.name}</option>)}</SearchableSelect><span className="text-xs text-slate-400">Compulsory — requests against this sub-item must land in the ledger, or spend escapes the budget.</span></label><label className="block text-sm">Line item name<input className="input mt-1" required maxLength={150} value={lineItemForm.name} onChange={e => setLineItemForm({ ...lineItemForm, name: e.target.value })} /></label><label className="block text-sm">Source budget line (optional)<input className="input mt-1" value={lineItemForm.sourceBudgetLine} onChange={e => setLineItemForm({ ...lineItemForm, sourceBudgetLine: e.target.value })} /></label><label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={lineItemForm.active} onChange={e => setLineItemForm({ ...lineItemForm, active: e.target.checked })} />Available for new FM requests</label></div>}
      {budgetForm && <div className="mt-4 space-y-4"><p className="text-sm text-slate-500">Enter monthly allocations in NGN. Recorded payments cannot be removed by reducing a budget.</p><div className="grid grid-cols-1 sm:grid-cols-3 gap-3">{win.map((w, i) => <label key={`${w.y}-${w.m}`} className="text-xs font-semibold">{ymLabel(w.y, w.m)}<input className="input mt-1" required type="number" min="0" step="0.01" value={budgetForm.values[i]} onChange={e => setBudgetForm({ ...budgetForm, values: budgetForm.values.map((v, n) => n === i ? e.target.value : v) })} /></label>)}</div><p className="font-bold">Period total: {formatCurrency(budgetForm.values.reduce((s, v) => s + Number(v || 0), 0))}</p></div>}
      {saveError && <p role="alert" className="text-sm text-red-600 mt-4">{saveError}</p>}
      <div className="flex justify-end gap-3 mt-6"><button type="button" disabled={busy} className="btn-secondary" onClick={() => { setCategoryForm(null); setBudgetForm(null); setLineItemForm(null); }}>Cancel</button><button disabled={busy || !!categoryForm && !categoryForm.name.trim() || !!lineItemForm && (!lineItemForm.code.trim() || !lineItemForm.name.trim() || !lineItemForm.itemType || !lineItemForm.accountId)} className="btn-primary">{busy ? 'Saving…' : 'Save changes'}</button></div>
    </form></AppOverlay>}
  </div>;
}
