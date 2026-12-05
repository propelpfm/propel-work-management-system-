import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Loader2, Paperclip, RefreshCw } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { useStore } from '../../store/useStore';
import { supabase } from '../../lib/supabase';
import { ADMIN_REQUEST_CATEGORIES, INVOICE_BUCKET, INVOICE_TYPES, financeRequestReference, loadFinanceAdminRequests, requestError, reviewFinanceAdminRequest, type AdminRequestCategory, type AdminRequestStatus, type FinanceAdminRequest } from '../../lib/financeAdminRequests';
import { useCompanyFinance } from '../../lib/companyFinance';
import { formatCurrency, formatDateTime } from '../../utils/helpers';
import { SearchableSelect } from '../../components/shared/SearchableSelect';

export default function FinanceAdminRequests() {
  const currentUser = useStore(state => state.currentUser);
  return <FinanceAdminRequestLog key={`${currentUser?.id}:${currentUser?.role}`} />;
}

function FinanceAdminRequestLog() {
  const { currentUser, vendors } = useStore();
  const { categories: budgetCategories } = useCompanyFinance();
  const allowed = currentUser?.role === 'finance' || currentUser?.role === 'admin';
  const isAdmin = currentUser?.role === 'admin';
  const [requests, setRequests] = useState<FinanceAdminRequest[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [reload, setReload] = useState(0);
  const [filter, setFilter] = useState<AdminRequestStatus | 'all'>('all');
  const [description, setDescription] = useState('');
  const [information, setInformation] = useState('');
  const [category, setCategory] = useState<AdminRequestCategory>('propel_expenses');
  const [amount, setAmount] = useState('');
  const [vendorId, setVendorId] = useState('');
  const [budgetCategoryId, setBudgetCategoryId] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const fileRef = useRef<HTMLInputElement>(null);
  const draftId = useRef(crypto.randomUUID());
  const uploaded = useRef<{ file: File; path: string } | null>(null);

  useEffect(() => {
    if (!allowed) return;
    let active = true;
    const load = async () => {
      try {
        const data = await loadFinanceAdminRequests();
        if (active) { setRequests(data); setLoadError(''); }
      } catch (err) {
        if (active) setLoadError(requestError(err));
      } finally {
        if (active) setLoading(false);
      }
    };
    void load();
    const timer = window.setInterval(() => { if (!document.hidden) void load(); }, 30000);
    window.addEventListener('focus', load);
    return () => { active = false; window.clearInterval(timer); window.removeEventListener('focus', load); };
  }, [allowed, currentUser?.id, reload]);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (saving) return;
    setError(''); setNotice('');
    const value = Number(amount);
    if (!description.trim() || !/^\d+(\.\d{1,2})?$/.test(amount) || !Number.isFinite(value) || value <= 0 || value >= 1e12) {
      setError('Enter a short description and a positive invoice amount with at most two decimal places.'); return;
    }
    const file = fileRef.current?.files?.[0];
    if (file && (!INVOICE_TYPES[file.type] || file.size === 0 || file.size > 10485760)) {
      setError('Choose a PDF, JPG or PNG invoice up to 10 MB.'); return;
    }
    setSaving(true);
    try {
      let attachmentPath: string | null = null;
      if (file) {
        if (uploaded.current?.file === file) attachmentPath = uploaded.current.path;
        else {
          const { data, error: authError } = await supabase.auth.getUser();
          if (authError) throw authError;
          if (!data.user) throw new Error('Please sign in again before uploading.');
          attachmentPath = `${data.user.id}/${draftId.current}/${crypto.randomUUID()}.${INVOICE_TYPES[file.type]}`;
          const { error: uploadError } = await supabase.storage.from(INVOICE_BUCKET).upload(attachmentPath, file, { contentType: file.type, upsert: false });
          if (uploadError) throw uploadError;
          uploaded.current = { file, path: attachmentPath };
        }
      }
      const { data, error: saveError } = await supabase.rpc('submit_finance_admin_request', {
        p_id: draftId.current, p_description: description.trim(), p_additional_information: information,
        p_category: category, p_amount: value, p_vendor_id: vendorId || null, p_attachment_path: attachmentPath,
        p_budget_category_id: budgetCategoryId || null,
      });
      if (saveError) throw saveError;
      if (!data?.id) throw new Error('The server did not confirm submission. Your inputs have been retained.');
      setRequests(rows => [data as FinanceAdminRequest, ...rows.filter(row => row.id !== data.id)]);
      setNotice(`${financeRequestReference(data.request_number)} submitted to Admin for review.`);
      setDescription(''); setInformation(''); setAmount(''); setVendorId(''); setBudgetCategoryId('');
      if (fileRef.current) fileRef.current.value = '';
      draftId.current = crypto.randomUUID(); uploaded.current = null;
      setReload(n => n + 1);
    } catch (err) { setError(requestError(err)); }
    finally { setSaving(false); }
  };

  if (!allowed) return <p role="alert">You do not have access to administrative requests.</p>;
  const visible = requests.filter(request => filter === 'all' || request.status === filter);

  return (
    <div className="space-y-5 max-w-5xl mx-auto">
      <div><h1 className="page-title">{isAdmin ? 'Finance administrative requests' : 'My administrative requests'}</h1>
        <p className="page-subtitle">Private Finance-to-Admin requests. Separate from FM requests and facility budgets. Approval does not record a payment.</p></div>
      {!isAdmin && <form onSubmit={submit} className="card p-5 space-y-4">
        <h2 className="font-bold">Log an administrative request</h2>
        <fieldset disabled={saving} className="space-y-4 min-w-0">
          <label className="block"><span className="label">Short description</span><input className="input" value={description} onChange={e => setDescription(e.target.value)} maxLength={200} required /></label>
          <label className="block"><span className="label">Additional information</span><textarea className="input" rows={3} value={information} onChange={e => setInformation(e.target.value)} maxLength={10000} /></label>
          <div className="grid sm:grid-cols-2 gap-4">
            <label className="block min-w-0"><span className="label">Category</span><SearchableSelect className="input" value={category} onChange={e => setCategory(e.target.value as AdminRequestCategory)}>{Object.entries(ADMIN_REQUEST_CATEGORIES).map(([id, name]) => <option key={id} value={id}>{name}</option>)}</SearchableSelect></label>
            <label className="block min-w-0"><span className="label">Invoice amount (NGN)</span><input className="input" type="number" inputMode="decimal" min="0.01" max="999999999999.99" step="0.01" value={amount} onChange={e => setAmount(e.target.value)} required /></label>
          </div>
          <div className="grid sm:grid-cols-2 gap-4">
            <label className="block"><span className="label">Vendor (optional)</span><SearchableSelect className="input" value={vendorId} onChange={e => setVendorId(e.target.value)}><option value="">No vendor selected</option>{vendors.map(vendor => <option key={vendor.id} value={vendor.id}>{vendor.name}</option>)}</SearchableSelect></label>
            <label className="block"><span className="label">Company budget category</span><SearchableSelect className="input" value={budgetCategoryId} onChange={e => setBudgetCategoryId(e.target.value)}><option value="">Not budget-linked</option>{budgetCategories.filter(c => c.active).map(c => <option key={c.id} value={c.id}>{c.name}</option>)}</SearchableSelect><span className="text-xs text-slate-500">If the spend is in the company budget (e.g. car maintenance, salaries), pick its category — it commits against that budget's available balance.</span></label>
          </div>
          <label className="block"><span className="label">Invoice attachment (optional)</span><input className="input max-w-full" ref={fileRef} type="file" accept="application/pdf,image/jpeg,image/png" /><span className="text-xs text-slate-500">PDF, JPG or PNG · Maximum 10 MB · Private to you and Admin</span></label>
          <button className="btn-primary" disabled={saving}>{saving && <Loader2 size={14} className="animate-spin" />}{saving ? 'Submitting…' : 'Submit to Admin'}</button>
        </fieldset>
        {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
      </form>}
      {notice && <p role="status" className="text-sm text-emerald-700">{notice}</p>}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <label className="flex items-center gap-2 text-sm">Status<SearchableSelect className="input w-auto" value={filter} onChange={e => setFilter(e.target.value as typeof filter)}><option value="all">All</option><option value="pending">Pending</option><option value="approved">Approved</option><option value="rejected">Rejected</option></SearchableSelect></label>
        <button type="button" className="btn-secondary" onClick={() => setReload(n => n + 1)}><RefreshCw size={14} />Refresh log</button>
      </div>
      {loadError && <p role="alert" className="text-sm text-red-600">Unable to refresh the log: {loadError}</p>}
      {loading ? <p role="status">Loading requests…</p> : visible.length === 0 ? <div className="card p-8 text-center text-slate-500">No administrative requests{filter !== 'all' ? ` with ${filter} status` : ''}.</div> :
        <div className="space-y-4">{visible.map(request => <RequestCard key={request.id} request={request} isAdmin={isAdmin} ledgerAccountId={budgetCategories.find(c => c.id === request.budget_category_id)?.account_id ?? null} onReviewed={updated => { setRequests(rows => rows.map(row => row.id === updated.id ? updated : row)); setReload(n => n + 1); }} />)}</div>}
    </div>
  );
}

function RequestCard({ request, isAdmin, ledgerAccountId, onReviewed }: { request: FinanceAdminRequest; isAdmin: boolean; ledgerAccountId: string | null; onReviewed: (request: FinanceAdminRequest) => void }) {
  const navigate = useNavigate();
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [attachmentUrl, setAttachmentUrl] = useState('');
  const decide = async (decision: 'approved' | 'rejected') => {
    if (busy) return;
    setError('');
    if (decision === 'rejected' && !note.trim()) { setError('Enter a reason for rejection.'); return; }
    if (!window.confirm(`${decision === 'approved' ? 'Approve' : 'Reject'} ${financeRequestReference(request.request_number)}? This decision cannot be edited.`)) return;
    setBusy(true);
    try { onReviewed(await reviewFinanceAdminRequest(request.id, decision, note)); }
    catch (err) { setError(requestError(err)); }
    finally { setBusy(false); }
  };
  const viewAttachment = async () => {
    setError(''); setBusy(true);
    try {
      const { data, error: linkError } = await supabase.storage.from(INVOICE_BUCKET).createSignedUrl(request.attachment_path!, 60);
      if (linkError) throw linkError;
      if (!data?.signedUrl) throw new Error('Unable to open the invoice.');
      setAttachmentUrl(data.signedUrl);
    } catch (err) { setError(requestError(err)); }
    finally { setBusy(false); }
  };
  return <article className="card p-5 space-y-3 min-w-0 break-words">
    <div className="flex flex-wrap justify-between gap-2"><div><p className="text-xs text-slate-500">{financeRequestReference(request.request_number)} · {formatDateTime(request.created_at)}</p><h2 className="font-bold">{request.description}</h2></div><span className={`badge self-start ${request.status === 'pending' ? 'bg-amber-100 text-amber-800' : request.status === 'approved' ? 'bg-emerald-100 text-emerald-800' : 'bg-red-100 text-red-800'}`}>{request.status}</span></div>
    <p className="text-sm">{ADMIN_REQUEST_CATEGORIES[request.category]} · <strong>{formatCurrency(Number(request.amount))}</strong></p>
    <p className="text-xs text-slate-500">Submitted by {request.submitted_by_name} · Vendor: {request.vendor_name ?? 'Not selected'}{request.budget_category_name ? ` · Budget: ${request.budget_category_name}` : ''}</p>
    {request.additional_information && <p className="text-sm whitespace-pre-wrap">{request.additional_information}</p>}
    {request.attachment_path && <div className="flex flex-wrap gap-3 items-center"><button type="button" className="btn-secondary" disabled={busy} onClick={viewAttachment}><Paperclip size={14} />Get private invoice link</button>{attachmentUrl && <a href={attachmentUrl} target="_blank" rel="noreferrer" className="text-sm text-brand-700 underline">Open invoice (link valid for 60 seconds)</a>}</div>}
    {request.reviewed_at && <div className="rounded bg-slate-50 p-3 text-sm"><p>{request.status === 'approved' ? 'Approved' : 'Rejected'} by {request.reviewed_by_name} · {formatDateTime(request.reviewed_at)}</p>{request.review_note && <p className="whitespace-pre-wrap mt-1">{request.review_note}</p>}</div>}
    {!isAdmin && request.status === 'approved' && <div className="border-t pt-3"><button type="button" className="btn-primary" onClick={() => navigate('/finance/ledger/purchases/bills', { state: { adminBill: { ref: financeRequestReference(request.request_number), description: request.description, amount: Number(request.amount), vendorId: request.vendor_id ?? '', vendorName: request.vendor_name ?? '', accountId: ledgerAccountId ?? '' } } })}>Post to ledger →</button><p className="text-xs text-slate-400 mt-1">Opens a bill prefilled with this request{ledgerAccountId ? ' and its budget account' : ''} — review, then submit or save as draft.</p></div>}
    {isAdmin && request.status === 'pending' && <div className="space-y-3 border-t pt-3"><label className="block"><span className="label">Review note (required for rejection)</span><textarea className="input" rows={2} maxLength={2000} value={note} onChange={e => setNote(e.target.value)} disabled={busy} /></label><div className="flex flex-wrap gap-2"><button className="btn-primary" disabled={busy} onClick={() => decide('approved')}>Approve</button><button className="btn-secondary text-red-700" disabled={busy} onClick={() => decide('rejected')}>Reject</button>{busy && <Loader2 size={16} className="animate-spin" />}</div></div>}
    {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
  </article>;
}
