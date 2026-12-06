import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { Building2, Plus, Pencil, Wallet, Trash2, ArrowLeft, Upload, Download } from 'lucide-react';
import { useStore } from '../../store/useStore';
import { supabase } from '../../lib/supabase';
import { useCompanyFinance, saveCompanyCategory, saveCompanyBudget, deleteCompanyCategory, type CompanyCategory } from '../../lib/companyFinance';
import { formatCurrency } from '../../utils/helpers';
import AppOverlay from '../../components/shared/AppOverlay';
import { SearchableSelect } from '../../components/shared/SearchableSelect';
import { downloadFinanceWorkbook, readFinanceImportFile } from '../../lib/financeWorkbook';

const months = Array.from({ length: 12 }, (_, i) => new Date(2026, i, 1).toLocaleString('en', { month: 'short' }));
// 12-month budget window starting at (year, startMonth) — e.g. Oct 2026 runs to Sep 2027.
const windowMonths = (year: number, startMonth: number) => Array.from({ length: 12 }, (_, i) => {
  const off = startMonth - 1 + i;
  return { y: year + (off >= 12 ? 1 : 0), m: (off % 12) + 1 };
});
const ymLabel = (y: number, m: number) => `${months[m - 1]} ${y}`;
const ymKey = (y: number, m: number) => `${y}-${String(m).padStart(2, '0')}`;

export default function FinanceCompanyBudget() {
  const navigate = useNavigate();
  const { currentUser, finJournalEntries, finJournalLines, finAccounts } = useStore();
  const { categories, allocations, loading, error, refresh } = useCompanyFinance();
  const [year, setYear] = useState(new Date().getFullYear());
  const [startMonth, setStartMonth] = useState(1);
  const win = useMemo(() => windowMonths(year, startMonth), [year, startMonth]);
  const winKeys = useMemo(() => new Set(win.map(w => ymKey(w.y, w.m))), [win]);
  const [selIdx, setSelIdx] = useState<number | null>(0);
  const sel = selIdx === null ? null : win[selIdx];
  const selKey = sel ? ymKey(sel.y, sel.m) : null;
  const [categoryForm, setCategoryForm] = useState<{ id?: string; name: string; active: boolean; accountId: string } | null>(null);
  const [budgetForm, setBudgetForm] = useState<{ category: CompanyCategory; values: string[] } | null>(null);
  const [busy, setBusy] = useState(false);
  const [saveError, setSaveError] = useState('');
  const [deleteError, setDeleteError] = useState('');
  const uploadRef = useRef<HTMLInputElement>(null);
  const [uploadMsg, setUploadMsg] = useState('');

  // Budget upload: a CSV/xlsx whose first column is a category name or linked GL
  // account code; month columns map onto the budget window, or an "annual" column
  // is spread evenly across the 12 window months.
  const uploadBudgets = async (file: File) => {
    setBusy(true); setUploadMsg('');
    try {
      const { headers, rows: data } = await readFinanceImportFile(file);
      const codeIdx = headers.findIndex(h => /^(name|category|code|account|account code|gl|gl code)$/i.test(h.trim()));
      const annualIdx = headers.findIndex(h => /^(annual|total|amount|year)$/i.test(h.trim()));
      const monthIdx = headers.map((h, i) => {
        const m = h.trim().toLowerCase().slice(0, 3);
        return { i, m: months.findIndex(x => x.toLowerCase() === m) };
      }).filter(x => x.m >= 0);
      if (codeIdx < 0 || (monthIdx.length === 0 && annualIdx < 0))
        throw new Error('Columns needed: a category name or account code column plus either month columns or an annual column.');
      let ok = 0; const errors: string[] = [];
      for (const r of data) {
        const code = (r[codeIdx] ?? '').trim();
        if (!code) continue;
        const cat = categories.find(c => c.name.toLowerCase() === code.toLowerCase()
          || (c.account_id && finAccounts.find(a => a.id === c.account_id)?.code.toLowerCase() === code.toLowerCase()));
        if (!cat) { errors.push(`${code}: no matching category`); continue; }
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
        try { await saveCompanyBudget(cat.id, year, startMonth, values); ok++; }
        catch (e) { errors.push(`${code}: ${e instanceof Error ? e.message : 'save failed'}`); }
      }
      await refresh();
      setUploadMsg(`${ok} categor${ok === 1 ? 'y' : 'ies'} updated${errors.length ? ` · skipped: ${errors.slice(0, 6).join('; ')}${errors.length > 6 ? ` (+${errors.length - 6} more)` : ''}` : ''}`);
    } catch (e) { setUploadMsg(e instanceof Error ? e.message : 'Could not read the file'); }
    finally { setBusy(false); }
  };
  // Admin requests linked to a category commit against it until paid/rejected.
  const [committed, setCommitted] = useState<Map<string, number>>(new Map());
  useEffect(() => {
    let active = true;
    const load = () => supabase.rpc('company_budget_commitments').then(({ data }) => {
      if (active) setCommitted(new Map((data ?? []).map((r: { category_id: string; committed: number }) => [r.category_id, Number(r.committed)])));
    });
    void load();
    const channel = supabase.channel('company-budget-committed').on('postgres_changes', { event: '*', schema: 'public', table: 'finance_admin_requests' }, () => void load()).subscribe();
    return () => { active = false; void supabase.removeChannel(channel); };
  }, []);

  const entryById = useMemo(() => new Map(finJournalEntries.map(e => [e.id, e])), [finJournalEntries]);
  // Posted ledger spend per account — debits minus credits on published entries only.
  const [actualByAccount, annualByAccount] = useMemo(() => {
    const period = new Map<string, number>();
    const whole = new Map<string, number>();
    for (const l of finJournalLines) {
      const e = entryById.get(l.entryId);
      if (!e || e.status !== 'published') continue;
      const key = e.date.slice(0, 7);
      if (!winKeys.has(key)) continue;
      const v = l.debit - l.credit;
      whole.set(l.accountId, (whole.get(l.accountId) ?? 0) + v);
      if (selKey === null || key === selKey) period.set(l.accountId, (period.get(l.accountId) ?? 0) + v);
    }
    return [period, whole] as const;
  }, [finJournalLines, entryById, winKeys, selKey]);

  const rows = categories.map(c => {
    const periodPlan = allocations.filter(a => a.category_id === c.id && (sel ? a.year === sel.y && a.month === sel.m : winKeys.has(ymKey(a.year, a.month)))).reduce((s, a) => s + a.amount, 0);
    const annual = allocations.filter(a => a.category_id === c.id && winKeys.has(ymKey(a.year, a.month))).reduce((s, a) => s + a.amount, 0);
    const actual = c.account_id ? (annualByAccount.get(c.account_id) ?? 0) : 0;
    const periodActual = c.account_id ? (actualByAccount.get(c.account_id) ?? 0) : 0;
    const committedAmt = committed.get(c.id) ?? 0;
    return { ...c, annual, periodPlan, actual, periodActual, committedAmt, remaining: annual - actual - committedAmt, linked: !!c.account_id };
  });
  const totals = rows.reduce((s, r) => ({ annual: s.annual + r.annual, plan: s.plan + r.periodPlan, spent: s.spent + r.actual, periodSpent: s.periodSpent + r.periodActual, committed: s.committed + r.committedAmt, remaining: s.remaining + r.remaining }), { annual: 0, plan: 0, spent: 0, periodSpent: 0, committed: 0, remaining: 0 });
  const periodLabel = sel ? ymLabel(sel.y, sel.m) : 'full period';
  const winLabel = `${ymLabel(win[0].y, win[0].m)} – ${ymLabel(win[11].y, win[11].m)}`;

  const save = async (event: FormEvent) => {
    event.preventDefault(); setBusy(true); setSaveError('');
    try {
      if (categoryForm) await saveCompanyCategory(categoryForm.name, categoryForm.id, categoryForm.active, categoryForm.accountId || undefined);
      if (budgetForm) await saveCompanyBudget(budgetForm.category.id, year, startMonth, budgetForm.values.map(Number));
      setCategoryForm(null); setBudgetForm(null); await refresh();
    } catch (e) { setSaveError(e instanceof Error ? e.message : 'Could not save changes'); }
    finally { setBusy(false); }
  };
  const editBudget = (category: CompanyCategory) => {
    setSaveError('');
    setBudgetForm({ category, values: win.map(w => String(allocations.find(a => a.category_id === category.id && a.year === w.y && a.month === w.m)?.amount ?? 0)) });
  };
  const removeCategory = async (category: CompanyCategory) => {
    if (allocations.some(a => a.category_id === category.id)) return setDeleteError(`“${category.name}” has budgets — deactivate it instead of deleting.`);
    if (!window.confirm(`Delete company category “${category.name}”?`)) return;
    setDeleteError('');
    try { await deleteCompanyCategory(category.id); await refresh(); }
    catch (e) { setDeleteError(e instanceof Error ? e.message : 'Could not delete the category — deactivate it instead'); }
  };

  return <div className="space-y-5">
    <header className="dash-header flex items-center justify-between gap-4 flex-wrap">
      <div><p className="text-xs uppercase tracking-widest text-slate-400">Company finance</p><h1 className="text-xl font-semibold text-white mt-1">Company budget</h1><p className="text-sm text-slate-400 mt-1">{currentUser?.name}<br />Finance · Company-wide costs (salaries, head office, insurance) — not tied to any facility</p></div>
      <div className="flex gap-2 flex-wrap">
        <button className="btn-secondary" onClick={() => navigate('/finance')}><ArrowLeft size={15} /> Facility budgets</button>
      </div>
    </header>
    <div className="flex gap-2 flex-wrap">
      {([['/finance', 'Facility budgets'], ['/finance/company-budget', 'Company budget'], ['/finance/ledger/reports/budget', 'Ledger budget vs actual']] as const).map(([to, label]) => (
        <button key={to} onClick={() => navigate(to)} className={`text-xs font-bold px-3 py-1.5 rounded-lg border ${to === '/finance/company-budget' ? 'bg-brand-600 text-white border-brand-600' : 'bg-white border-slate-200 text-slate-500'}`}>{label}</button>
      ))}
    </div>
    <div className="card p-4 flex items-end flex-wrap gap-4">
      <label className="text-xs font-semibold">Budget year<SearchableSelect className="input mt-1 w-28" value={year} onChange={e => setYear(Number(e.target.value))}>{Array.from({ length: 15 }, (_, i) => new Date().getFullYear() - 4 + i).map(y => <option key={y} value={y}>{y}</option>)}</SearchableSelect></label>
      <label className="text-xs font-semibold">Year starts<SearchableSelect className="input mt-1 w-32" value={startMonth} onChange={e => setStartMonth(Number(e.target.value))}>{months.map((m, i) => <option key={m} value={i + 1}>{m}</option>)}</SearchableSelect></label>
      <label className="text-xs font-semibold">Period<SearchableSelect className="input mt-1 w-36" value={selIdx ?? ''} onChange={e => setSelIdx(e.target.value === '' ? null : Number(e.target.value))}><option value="">Full period</option>{win.map((w, i) => <option key={i} value={i}>{ymLabel(w.y, w.m)}</option>)}</SearchableSelect></label>
      <p className="text-[11px] text-slate-400 self-end pb-2">Budget year runs {winLabel}.</p>
      <button disabled={loading || !!error || busy} className="btn-secondary" onClick={() => uploadRef.current?.click()}><Upload size={14} /> Upload budget</button>
      <button disabled={loading || !!error} className="btn-secondary" onClick={() => {
        void downloadFinanceWorkbook(`company-budget-${year}-${months[startMonth - 1]}`, ['name', 'account code', ...win.map(w => ymLabel(w.y, w.m))],
          categories.map(c => [c.name, finAccounts.find(a => a.id === c.account_id)?.code ?? '', ...win.map(w => allocations.find(a => a.category_id === c.id && a.year === w.y && a.month === w.m)?.amount ?? 0)]));
      }}><Download size={14} /> Download budget</button>
      <button disabled={loading || !!error} className="btn-primary" onClick={() => { setSaveError(''); setCategoryForm({ name: '', active: true, accountId: '' }); }}><Plus size={14} /> Create category</button>
      <input ref={uploadRef} type="file" accept=".csv,.xlsx" className="hidden" onChange={e => { const f = e.target.files?.[0]; if (f) void uploadBudgets(f); e.target.value = ''; }} />
      {uploadMsg && <p className={`w-full text-xs font-semibold rounded-lg px-3 py-2 ${uploadMsg.includes('updated') ? 'text-emerald-700 bg-emerald-50' : 'text-red-700 bg-red-50'}`}>{uploadMsg} <span className="font-normal text-slate-500">— columns: category name or account code, then either the {winLabel} month columns or an annual amount spread across the window.</span></p>}
    </div>
    {error && <div className="card p-4 text-red-700" role="alert">Company budget could not load: {error}<button className="ml-3 underline" onClick={() => void refresh()}>Retry</button></div>}
    {loading ? <div className="card p-12 text-center">Loading company budget…</div> : !error && <>
      <div className="grid grid-cols-2 xl:grid-cols-6 gap-4">{[
        [`Budget (${winLabel})`, formatCurrency(totals.annual)],
        [`Plan — ${periodLabel}`, formatCurrency(totals.plan)],
        [`Posted spending — ${periodLabel}`, formatCurrency(totals.periodSpent)],
        ['Posted spending — full period', formatCurrency(totals.spent)],
        ['Committed — open requests', formatCurrency(totals.committed)],
        ['Available balance', formatCurrency(totals.remaining)],
      ].map(([label, value], i) => <div key={i} className="card p-5"><div className="text-brand-600 mb-3"><Wallet size={18} /></div><p className={`text-xl font-bold ${String(label).startsWith('Available') && totals.remaining < 0 ? 'text-red-600' : ''}`}>{value}</p><p className="text-xs text-slate-500 mt-1">{label}</p></div>)}</div>
      <section className="card overflow-hidden">
        {deleteError && <div className="p-3 text-sm text-red-700 bg-red-50 border-b border-red-100" role="alert">{deleteError}</div>}
        <div className="p-5 border-b border-slate-100"><h2 className="font-bold">Company budget · {winLabel}</h2><p className="text-xs text-slate-500 mt-1">The budget year is 12 months from the chosen start — e.g. Oct 2026 runs to Sep 2027. Spending is read straight from the finance ledger: anything posted to a category's linked expense account (salary journals, bills, payments) counts automatically. Administrative requests linked to a category commit against it until paid or rejected — Committed shows that open amount and Available already nets it off. Overspending shows as a negative, exceeded balance.</p></div>
        {rows.length ? <div className="overflow-x-auto"><table className="w-full text-sm text-left min-w-[760px]"><thead className="bg-slate-50 text-xs text-slate-500"><tr>{['Category', 'Period budget', 'Month plan', `Spent — ${periodLabel}`, 'Committed', 'Available', 'Actions'].map(h => <th className="px-5 py-3" key={h}>{h}</th>)}</tr></thead><tbody className="divide-y divide-slate-100">{rows.map(r => (
          <tr key={r.id}>
            <td className="px-5 py-4"><p className="font-semibold">{r.name}</p><span className={`text-xs ${r.active ? 'text-emerald-600' : 'text-slate-400'}`}>{r.active ? 'Active' : 'Inactive'}</span>{r.account_id && <span className="block text-[11px] text-slate-400 mt-0.5">Ledger: {finAccounts.find(a => a.id === r.account_id)?.code ?? ''} {finAccounts.find(a => a.id === r.account_id)?.name ?? r.account_id}</span>}{!r.account_id && <span className="block text-[11px] text-amber-600 mt-0.5">No ledger account linked — spending won't be tracked</span>}</td>
            <td className="px-5 py-4">{formatCurrency(r.annual)}</td>
            <td className="px-5 py-4">{formatCurrency(r.periodPlan)}</td>
            <td className="px-5 py-4">{formatCurrency(r.periodActual)}</td>
            <td className="px-5 py-4">{r.committedAmt ? formatCurrency(r.committedAmt) : '—'}</td>
            <td className="px-5 py-4 font-semibold"><span className={r.remaining < 0 ? 'text-red-600' : ''}>{formatCurrency(r.remaining)}</span>{r.remaining < 0 && <span className="block text-xs font-semibold text-red-600 mt-0.5">Budget exceeded</span>}</td>
            <td className="px-5 py-4"><div className="flex gap-2 flex-wrap"><button className="btn-secondary text-xs" onClick={() => { setSaveError(''); setCategoryForm({ id: r.id, name: r.name, active: r.active, accountId: r.account_id ?? '' }); }}><Pencil size={12} /> Edit</button><button className="btn-secondary text-xs" onClick={() => editBudget(r)}>Edit budget</button><button className="btn-secondary text-xs text-red-600" onClick={() => void removeCategory(r)} title="Delete category"><Trash2 size={12} /></button></div></td>
          </tr>))}</tbody></table></div> : <div className="p-12 text-center"><Building2 className="mx-auto text-brand-600 mb-3" /><h3 className="font-bold">Set up the company budget</h3><p className="text-sm text-slate-500 mt-2">Create a category like Salaries or Head office, link its ledger expense account, then allocate its budget across the 12 months of the period. Postings to that account count as spending automatically.</p></div>}
      </section>
      {!rows.some(r => r.linked) && rows.length > 0 && <p className="text-xs text-amber-700">No category is linked to a ledger account yet — link one (e.g. Salaries) when editing a category so posted spending shows against the budget.</p>}
    </>}
    {(categoryForm || budgetForm) && <AppOverlay aria-label={categoryForm ? 'Company category' : 'Company budget'} className="bg-black/40 flex items-center justify-center p-4"><form onSubmit={save} className="card w-full max-w-2xl p-6 max-h-[90vh] overflow-auto">
      <h2 className="font-bold text-lg">{categoryForm ? categoryForm.id ? 'Edit category' : 'Create company category' : `Edit budget · ${budgetForm?.category.name} · ${winLabel}`}</h2>
      {categoryForm && <div className="space-y-4 mt-5">
        <label className="block text-sm">Category name<input className="input mt-1" required maxLength={100} placeholder="e.g. Salaries" value={categoryForm.name} onChange={e => setCategoryForm({ ...categoryForm, name: e.target.value })} /></label>
        <label className="block text-sm">Ledger account<SearchableSelect className="input mt-1" value={categoryForm.accountId} onChange={e => setCategoryForm({ ...categoryForm, accountId: e.target.value })}><option value="">Not linked</option>{finAccounts.filter(a => ['Expense', 'Cost of Goods Sold', 'Other Expense'].includes(a.type)).map(a => <option key={a.id} value={a.id}>{a.code} · {a.name}</option>)}</SearchableSelect><span className="text-xs text-slate-400">Postings to this account (salary journals, bills, payments) count as spending against the budget.</span></label>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={categoryForm.active} onChange={e => setCategoryForm({ ...categoryForm, active: e.target.checked })} />Active</label>
      </div>}
      {budgetForm && <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 mt-5">{win.map((w, i) => <label key={ymKey(w.y, w.m)} className="block text-xs font-semibold">{ymLabel(w.y, w.m)}<input type="number" min={0} step="0.01" className="input mt-1" value={budgetForm.values[i]} onChange={e => setBudgetForm({ ...budgetForm, values: budgetForm.values.map((v, j) => j === i ? e.target.value : v) })} /></label>)}</div>}
      {saveError && <p className="text-sm text-red-600 mt-4" role="alert">{saveError}</p>}
      <div className="flex gap-2 mt-6"><button type="submit" disabled={busy} className="btn-primary">{busy ? 'Saving…' : 'Save'}</button><button type="button" className="btn-secondary" onClick={() => { setCategoryForm(null); setBudgetForm(null); setSaveError(''); }}>Cancel</button></div>
    </form></AppOverlay>}
  </div>;
}
