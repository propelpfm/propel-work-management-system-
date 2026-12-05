import { useEffect, useRef, useState } from 'react';
import { Download, Upload } from 'lucide-react';
import { useStore } from '../../store/useStore';
import { assetDocumentDownload, fetchAssetDocuments, prepareAssetUpload, uploadAssetDocument, type AssetDocument, type AssetUpload } from '../../lib/assetDocuments';
import { formatWATDateTime, getUserSiteIds } from '../../utils/helpers';
import type { Asset } from '../../types';

export default function AssetDocuments({ asset }: { asset: Asset }) {
  const { currentUser, users } = useStore();
  const [open, setOpen] = useState(false);
  const [documents, setDocuments] = useState<AssetDocument[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [file, setFile] = useState<File | null>(null);
  const [revision, setRevision] = useState(0);
  const attempt = useRef<AssetUpload | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const canAttach = currentUser?.role === 'admin' || (['facility_manager', 'technician'].includes(currentUser?.role ?? '') && getUserSiteIds(currentUser, users).includes(asset.siteId));
  useEffect(() => {
    if (!open) return;
    let current = true;
    setLoading(true); setError('');
    void fetchAssetDocuments(asset.id).then(rows => { if (current) setDocuments(rows); }).catch(err => { if (current) setError(err.message ?? 'Unable to load asset documents.'); }).finally(() => { if (current) setLoading(false); });
    return () => { current = false; };
  }, [asset.id, open, revision]);
  const upload = async () => {
    if (!file || !currentUser || !canAttach) return;
    setBusy(true); setError('');
    try {
      if (!attempt.current || attempt.current.file !== file) attempt.current = prepareAssetUpload(asset.id, currentUser.id, file);
      await uploadAssetDocument(attempt.current);
      attempt.current = null; setFile(null); if (input.current) input.current.value = '';
      setRevision(value => value + 1);
    } catch (err) { setError((err as Error)?.message || 'Unable to attach document. Keep the selected file and retry.'); }
    finally { setBusy(false); }
  };
  const download = async (document: AssetDocument) => {
    setError('');
    try { const link = window.document.createElement('a'); link.href = await assetDocumentDownload(document); link.download = document.name; link.click(); }
    catch (err) { setError((err as Error)?.message || 'Unable to download document.'); }
  };
  return <details className="border-t border-slate-100 mt-4 pt-3" open={open} onToggle={event => setOpen(event.currentTarget.open)}>
    <summary className="font-semibold text-sm cursor-pointer min-h-11 flex items-center">Asset documents</summary>
    <div className="space-y-3 mt-2">
      {loading ? <p className="text-sm text-slate-500">Loading documents…</p> : documents.length ? <ul className="space-y-2">{documents.map(document => <li key={document.id} className="flex flex-wrap justify-between items-center gap-2 text-sm"><div className="min-w-0 flex-1 break-words"><p>{document.name}</p><p className="text-xs text-slate-500">{Math.ceil(document.byte_size / 1024)} KB · {formatWATDateTime(document.created_at)}</p></div><button type="button" className="btn-secondary" onClick={() => void download(document)} aria-label={`Download ${document.name}`}><Download size={14} />Download</button></li>)}</ul> : !error && <p className="text-sm text-slate-500">No documents attached.</p>}
      {canAttach && <div className="space-y-2"><label className="label" htmlFor={`asset-file-${asset.id}`}>Attach manual, warranty, certificate or other document</label><input ref={input} id={`asset-file-${asset.id}`} type="file" className="input" accept=".pdf,.png,.jpg,.jpeg,.webp,.csv,.docx,.xlsx" disabled={busy} onChange={event => { setFile(event.target.files?.[0] ?? null); attempt.current = null; setError(''); }} /><p className="text-xs text-slate-500">PDF, images, CSV, DOCX or XLSX · up to 10 MB. Documents remain private to authorised staff.</p><button type="button" className="btn-primary" disabled={!file || busy} onClick={() => void upload()}><Upload size={14} />{busy ? 'Attaching…' : 'Attach document'}</button></div>}
      {error && <div role="alert" className="space-y-2"><p className="text-sm text-red-600">{error}</p><button type="button" className="btn-ghost" disabled={loading || busy} onClick={() => setRevision(value => value + 1)}>Reload documents</button></div>}
    </div>
  </details>;
}
