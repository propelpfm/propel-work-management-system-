import { useEffect, useState } from 'react';
import { Download, FileCheck, RefreshCw } from 'lucide-react';
import { useStore } from '../../store/useStore';
import { fetchIncidentReportContext, signIncidentReport, type IncidentReportContext, type IncidentSnapshot } from '../../lib/incidentReports';
import { downloadIncidentDocument, incidentDocument } from '../../lib/incidentDocument';
import { formatWATDateTime } from '../../utils/helpers';
import type { Incident } from '../../types';
import SignaturePad, { type SignatureValue } from './SignaturePad';
import DocPreview from './DocPreview';
import { SearchableSelect } from './SearchableSelect';

export default function IncidentReportPanel({ incident }: { incident: Incident }) {
  const { currentUser, sites, users } = useStore();
  const [open, setOpen] = useState(false);
  const [context, setContext] = useState<IncidentReportContext | null>(null);
  const [loading, setLoading] = useState(false);
  const [revision, setRevision] = useState(0);
  const [choice, setChoice] = useState('');
  const [signature, setSignature] = useState<SignatureValue | null>(null);
  const [confirmed, setConfirmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [preview, setPreview] = useState<string | null>(null);
  useEffect(() => {
    if (!open) return;
    let current = true;
    setLoading(true); setError(''); setSignature(null); setConfirmed(false); setContext(null);
    void fetchIncidentReportContext(incident.id).then(value => { if (current) { setContext(value); setChoice(''); } }).catch(err => { if (current) setError(err.message ?? 'Unable to load report history.'); }).finally(() => { if (current) setLoading(false); });
    return () => { current = false; };
  }, [incident.id, incident.updatedAt, open, revision]);
  const currentVersion = context?.versions.find(version => version.payload.incident.updated_at === context.source.updated_at);
  const version = choice ? context?.versions.find(item => item.id === choice) : currentVersion;
  const site = sites.find(item => item.id === incident.siteId);
  const payload: IncidentSnapshot | null = context ? version?.payload ?? { incident: context.source, site_name: site?.name ?? incident.siteId, site_address: site?.address ?? '', reporter_name: users.find(user => user.id === context.source.reported_by)?.name ?? 'Not recorded' } : null;
  const signatures = version?.signatures ?? [];
  const slot = currentUser?.role === 'supervisor' ? 'supervisor' : 'reporter';
  const canPrepare = ['facility_manager', 'technician', 'admin'].includes(currentUser?.role ?? '');
  const canSign = !choice && context && !signatures.some(item => item.slot === slot) && (slot === 'supervisor' ? Boolean(currentVersion?.signatures.some(item => item.slot === 'reporter')) : canPrepare);
  const html = payload ? incidentDocument(payload, version?.version ?? null, signatures, version?.id) : '';
  const sign = async () => {
    if (!signature || !confirmed || !canSign || !context || busy) return;
    setBusy(true); setError(''); setNotice('');
    try {
      await signIncidentReport(incident.id, slot, signature.method, signature.image, String(context.source.updated_at), currentVersion?.id ?? null);
      setNotice(slot === 'supervisor' ? 'Supervisor co-signature recorded.' : 'Signature recorded. The current report is ready for Supervisor review.');
      setRevision(value => value + 1);
    } catch (err) { setError((err as Error)?.message || 'Signing was not confirmed. Refresh to check before retrying.'); }
    finally { setBusy(false); }
  };
  return <details className="mt-4 border-t border-slate-100 pt-3" open={open} onToggle={event => setOpen(event.currentTarget.open)}>
    <summary className="flex min-h-11 items-center gap-2 cursor-pointer font-semibold text-sm"><FileCheck size={16} />Report, signatures & download</summary>
    {open && <div className="space-y-4 mt-3">
      <p className="text-xs text-slate-500">The preparer signs first, then the Supervisor co-signs the same report version. Later incident changes require fresh signatures; previous signed versions remain downloadable.</p>
      <button type="button" className="btn-ghost" disabled={busy || loading} onClick={() => { setNotice(''); setRevision(value => value + 1); }}><RefreshCw size={14} />Refresh report</button>
      {loading && <p className="text-sm text-slate-500">Loading report and signature history…</p>}
      {context && payload && !loading && <>
        <label className="block text-sm font-semibold">Report version<SearchableSelect className="select mt-1" value={choice} disabled={busy} onChange={event => { setChoice(event.target.value); setSignature(null); setConfirmed(false); setError(''); }}><option value="">Current incident{currentVersion ? ` · signed version ${currentVersion.version}` : ' · requires a new signature'}</option>{context.versions.map(item => <option key={item.id} value={item.id}>Signed version {item.version} · {formatWATDateTime(item.created_at)}</option>)}</SearchableSelect></label>
        {choice && <p className="text-xs text-amber-700">Historical signed version — read only. Select Current incident to sign the latest report.</p>}
        <div className="bg-slate-50 rounded-xl p-4 space-y-2 text-sm"><h3 className="font-bold">{String(payload.incident.title ?? '')}</h3><p className="whitespace-pre-wrap">{String(payload.incident.description ?? '')}</p><p>Category: {String(payload.incident.category ?? '—')} · Severity: {String(payload.incident.severity ?? '—')} · Status: {String(payload.incident.status ?? '—')}</p>{payload.incident.resolution_notes ? <p className="whitespace-pre-wrap">Resolution: {String(payload.incident.resolution_notes)}</p> : null}<p className="text-xs text-slate-500">Last updated: {formatWATDateTime(String(payload.incident.updated_at ?? ''))}</p></div>
        <div className="flex flex-wrap gap-2"><button type="button" className="btn-secondary" onClick={() => setPreview(html)}>Preview / Save PDF</button><button type="button" className="btn-secondary" onClick={() => downloadIncidentDocument(html, incident.id, version?.version ?? null)}><Download size={14} />Download report (HTML)</button></div>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">{(['reporter', 'supervisor'] as const).map(value => { const recorded = signatures.find(item => item.slot === value); return <div key={value} className="border border-slate-200 rounded-lg p-3 text-sm"><p className="font-bold">{value === 'reporter' ? 'Preparer signature' : 'Supervisor co-signature'}</p>{recorded ? <><img src={recorded.image_data} alt={`${recorded.signer_name}'s signature`} className="bg-white max-w-full h-20 object-contain my-2" /><p>{recorded.signer_name} · {recorded.signer_role.replaceAll('_', ' ')}</p><p className="text-xs text-slate-500">{formatWATDateTime(recorded.signed_at)} · {recorded.method}</p></> : <p className="text-slate-500 mt-2">Not signed</p>}</div>; })}</div>
        {canSign ? <div className="space-y-3"><SignaturePad key={`${choice}:${revision}:${String(context.source.updated_at)}`} onChange={setSignature} disabled={busy} /><label className="flex items-start gap-2 text-sm"><input className="mt-1" type="checkbox" checked={confirmed} disabled={busy} onChange={event => setConfirmed(event.target.checked)} /><span>I am {currentUser?.name}. I have reviewed this report and confirm that this is my signature for this version.</span></label><button type="button" className="btn-primary" disabled={!signature || !confirmed || busy} onClick={() => void sign()}>{busy ? 'Recording signature…' : slot === 'supervisor' ? 'Co-sign incident report' : 'Sign incident report'}</button></div> : !choice && slot === 'supervisor' && !currentVersion?.signatures.some(item => item.slot === 'reporter') && <p className="text-sm text-amber-700">The preparer must sign the current incident version before Supervisor co-signing.</p>}
      </>}
      {notice && <p role="status" className="text-sm text-emerald-700">{notice}</p>}
      {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
    </div>}
    {preview && <DocPreview html={preview} title={`Incident report · ${incident.title}`} onClose={() => setPreview(null)} />}
  </details>;
}
