import { useCallback, useEffect, useState } from 'react';
import { Database, Download, FileArchive, HardDrive, Loader2, RefreshCw } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { formatDateTime } from '../../utils/helpers';

interface TableStat { name: string; rows: number; }
interface BucketStat { name: string; objects: number; bytes: number; }
interface Manifest { generated_at: string; tables: TableStat[]; buckets: BucketStat[]; }

const size = (bytes: number) => {
  if (bytes >= 1024 ** 3) return `${(bytes / 1024 ** 3).toFixed(2)} GB`;
  if (bytes >= 1024 ** 2) return `${(bytes / 1024 ** 2).toFixed(1)} MB`;
  return `${Math.max(0, Math.round(bytes / 1024))} KB`;
};

async function downloadExport(params: Record<string, string>, fallbackName: string): Promise<void> {
  const { data: { session } } = await supabase.auth.getSession();
  if (!session) throw new Error('Sign in again to run an export.');
  const base = import.meta.env.VITE_SUPABASE_URL as string;
  const qs = new URLSearchParams(params).toString();
  const res = await fetch(`${base}/functions/v1/full-data-export?${qs}`, {
    headers: {
      Authorization: `Bearer ${session.access_token}`,
      apikey: import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY as string,
    },
  });
  if (!res.ok) {
    let message = `Export failed (${res.status})`;
    try { const j = await res.json(); if (j?.error) message = j.error; } catch { /* keep default */ }
    throw new Error(message);
  }
  const blob = await res.blob();
  const cd = res.headers.get('Content-Disposition') ?? '';
  const name = cd.match(/filename="?([^";]+)"?/)?.[1] ?? fallbackName;
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

export default function IctDataExport() {
  const [manifest, setManifest] = useState<Manifest | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    setLoading(true); setError('');
    try {
      const { data, error: fnError } = await supabase.functions.invoke('full-data-export', { body: { mode: 'manifest' } });
      if (fnError) throw fnError;
      setManifest(data as Manifest);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not load export summary.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  const run = useCallback(async (key: string, params: Record<string, string>, name: string) => {
    setBusy(key); setError('');
    try { await downloadExport(params, name); }
    catch (e) { setError(e instanceof Error ? e.message : 'Export failed.'); }
    finally { setBusy(null); }
  }, []);

  const totalRows = manifest?.tables.reduce((s, t) => s + t.rows, 0) ?? 0;
  const totalFiles = manifest?.buckets.reduce((s, b) => s + b.objects, 0) ?? 0;
  const totalBytes = manifest?.buckets.reduce((s, b) => s + b.bytes, 0) ?? 0;

  const button = (key: string, params: Record<string, string>, label: string, name: string) => (
    <button key={key} disabled={busy !== null} onClick={() => void run(key, params, name)}
      className="btn-brand disabled:opacity-50 inline-flex items-center gap-2">
      {busy === key ? <Loader2 size={14} className="animate-spin" /> : <Download size={14} />}{label}
    </button>
  );

  return (
    <div className="space-y-6">
      <div className="dash-header">
        <div className="flex flex-col sm:flex-row items-start justify-between gap-4">
          <div>
            <p className="text-white/50 text-xs font-bold uppercase tracking-widest mb-1">ICT Administration</p>
            <h1 className="text-2xl font-black text-white tracking-tight">Data export</h1>
            <p className="text-white/60 text-sm mt-1">A complete copy of everything Propel has put into the platform — every database table and every stored file — whenever you need it.</p>
          </div>
          <button onClick={() => void load()} className="btn-white-glass"><RefreshCw size={14} />Refresh</button>
        </div>
      </div>

      {error && <div className="card p-4 border-red-200 bg-red-50 text-sm text-red-700">{error}</div>}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <div className="card p-5 space-y-4">
          <div className="flex items-center gap-2 text-slate-900">
            <Database size={18} className="text-brand-600" />
            <h2 className="font-black">Database export</h2>
          </div>
          <p className="text-sm text-slate-500">
            One CSV per table inside a single ZIP — requests, POs, vendors, assets, PPMs, SLAs, incidents,
            petty cash, checklists, tenants, finance entries, users and the audit log. Every CSV opens
            directly in Excel. An <em>export-manifest.csv</em> inside lists each table and its row count.
          </p>
          <p className="text-xs text-slate-400 font-semibold">
            {loading ? 'Counting tables…' : `${manifest?.tables.length ?? 0} tables · ${totalRows.toLocaleString()} rows`}
          </p>
          {button('db', { mode: 'database' }, 'Download database (ZIP)', 'propel-database-export.zip')}
        </div>

        <div className="card p-5 space-y-4">
          <div className="flex items-center gap-2 text-slate-900">
            <FileArchive size={18} className="text-brand-600" />
            <h2 className="font-black">Files export</h2>
          </div>
          <p className="text-sm text-slate-500">
            Every stored file — invoices, photos, tenancy agreements and signed forms — in its original
            folder structure inside a ZIP. A <em>files-manifest.csv</em> inside shows which record each
            file belongs to. Download all buckets at once, or one bucket at a time.
          </p>
          <p className="text-xs text-slate-400 font-semibold">
            {loading ? 'Counting files…' : `${totalFiles.toLocaleString()} files · ${size(totalBytes)}`}
          </p>
          <div className="flex flex-wrap gap-2">
            {button('files-all', { mode: 'files' }, 'All files (ZIP)', 'propel-files-export.zip')}
            {(manifest?.buckets ?? []).filter(b => b.objects > 0).map(b =>
              button(`files-${b.name}`, { mode: 'files', bucket: b.name }, `${b.name} (${b.objects})`, `propel-${b.name}-export.zip`))}
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <div className="card p-5">
          <h2 className="font-black text-slate-900 mb-3">Tables in this export</h2>
          {loading ? (
            <p className="text-sm text-slate-400">Loading…</p>
          ) : (
            <div className="max-h-96 overflow-y-auto divide-y divide-slate-100">
              {(manifest?.tables ?? []).map(t => (
                <div key={t.name} className="flex items-center justify-between py-1.5">
                  <span className="text-sm text-slate-600 font-mono">{t.name}</span>
                  <span className="badge b-neu">{t.rows.toLocaleString()} rows</span>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="card p-5">
          <h2 className="font-black text-slate-900 mb-3">File storage in this export</h2>
          {loading ? (
            <p className="text-sm text-slate-400">Loading…</p>
          ) : (manifest?.buckets ?? []).length === 0 ? (
            <p className="text-sm text-slate-400">No storage buckets found.</p>
          ) : (
            <div className="divide-y divide-slate-100">
              {(manifest?.buckets ?? []).map(b => (
                <div key={b.name} className="flex items-center justify-between py-2">
                  <span className="text-sm text-slate-600 flex items-center gap-2"><HardDrive size={13} className="text-slate-400" />{b.name}</span>
                  <span className="badge b-neu">{b.objects.toLocaleString()} files · {size(b.bytes)}</span>
                </div>
              ))}
            </div>
          )}
          {manifest && <p className="text-[11px] text-slate-400 mt-3">Counted {formatDateTime(manifest.generated_at)}</p>}
        </div>
      </div>
    </div>
  );
}
