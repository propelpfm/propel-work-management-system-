import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { Database, HardDrive, RefreshCw } from 'lucide-react';
import { fetchSystemUsage, setSystemUsagePlan, type SystemUsage } from '../../lib/db';
import { formatDateTime } from '../../utils/helpers';
import { SearchableSelect } from '../../components/shared/SearchableSelect';

const size = (bytes: number) => {
  if (bytes >= 1024 ** 3) return `${(bytes / 1024 ** 3).toFixed(2)} GB`;
  if (bytes >= 1024 ** 2) return `${(bytes / 1024 ** 2).toFixed(1)} MB`;
  return `${Math.max(0, Math.round(bytes / 1024))} KB`;
};

const level = (pct: number) => pct >= 90
  ? { bar: 'bg-red-500', text: 'text-red-700', note: 'Critical — upgrade the plan now to avoid failed saves/uploads.' }
  : pct >= 70
    ? { bar: 'bg-amber-500', text: 'text-amber-700', note: 'Getting full — plan the upgrade soon.' }
    : { bar: 'bg-emerald-500', text: 'text-emerald-700', note: 'Healthy.' };

function Meter({ icon, title, used, limit, detail }: { icon: ReactNode; title: string; used: number; limit: number; detail: string }) {
  const pct = limit ? Math.min(100, (used / limit) * 100) : 0;
  const l = level(pct);
  return (
    <div className="rounded-xl border border-slate-200 p-4 space-y-2">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-slate-700 font-bold text-sm">{icon}{title}</div>
        <span className={`text-sm font-black ${l.text}`}>{pct < 0.1 && used > 0 ? '<0.1' : pct.toFixed(1)}%</span>
      </div>
      <div className="h-2.5 rounded-full bg-slate-100 overflow-hidden" role="progressbar" aria-valuenow={Math.round(pct)} aria-valuemin={0} aria-valuemax={100} aria-label={`${title} used`}>
        <div className={`h-full ${l.bar} transition-all`} style={{ width: `${Math.max(pct, used > 0 ? 1 : 0)}%` }} />
      </div>
      <div className="flex flex-wrap justify-between gap-x-3 text-xs text-slate-500">
        <span><strong className="text-slate-800">{size(used)}</strong> used of {size(limit)}</span>
        <span><strong className="text-slate-800">{size(Math.max(0, limit - used))}</strong> left</span>
      </div>
      <p className={`text-[11px] ${l.text}`}>{l.note} <span className="text-slate-400">{detail}</span></p>
    </div>
  );
}

export default function StorageMonitor() {
  const [usage, setUsage] = useState<SystemUsage | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setBusy(true); setError('');
    try { setUsage(await fetchSystemUsage()); } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  }, []);
  useEffect(() => { void load(); }, [load]);

  const changePlan = async (plan: 'free' | 'pro') => {
    setBusy(true);
    try { await setSystemUsagePlan(plan); await load(); } catch (e) { setError((e as Error).message); setBusy(false); }
  };

  return (
    <div className="card p-5 space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="font-black text-slate-900">Storage monitor</h2>
          <p className="text-[11px] text-slate-400">Database and file storage used against the Supabase plan limits{usage ? ` · Measured ${formatDateTime(usage.measured_at)}` : ''}</p>
        </div>
        <div className="flex items-center gap-2">
          <label className="text-xs text-slate-500 flex items-center gap-2">Plan
            <SearchableSelect className="select !h-8 !py-0 text-xs w-auto" value={usage?.plan ?? 'free'} disabled={busy || !usage} onChange={e => void changePlan(e.target.value as 'free' | 'pro')}>
              <option value="free">Free</option>
              <option value="pro">Pro</option>
            </SearchableSelect>
          </label>
          <button type="button" onClick={() => void load()} disabled={busy} className="btn-secondary text-xs" aria-label="Refresh usage"><RefreshCw size={12} className={busy ? 'animate-spin' : ''} />Refresh</button>
        </div>
      </div>

      {error && <p className="text-xs font-bold text-red-700 bg-red-50 rounded-lg px-3 py-2">{error}</p>}
      {!usage && !error && <p className="text-sm text-slate-400">Measuring…</p>}

      {usage && (
        <>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <Meter icon={<Database size={15} />} title="Database (records)" used={usage.db_bytes} limit={usage.db_limit_bytes} detail="Requests, PPM, finance, staff, history." />
            <Meter icon={<HardDrive size={15} />} title="File storage (uploads)" used={usage.file_bytes} limit={usage.file_limit_bytes} detail={`${usage.file_count.toLocaleString()} files — photos, evidence, documents.`} />
          </div>

          <details className="text-sm">
            <summary className="cursor-pointer text-xs font-bold text-slate-500">What is using the space</summary>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mt-3">
              <div>
                <p className="text-[11px] font-bold uppercase text-slate-400 mb-1">Largest record tables</p>
                <ul className="divide-y divide-slate-100">
                  {usage.tables.map(t => <li key={t.table} className="flex justify-between py-1.5 text-xs"><span className="text-slate-600">{t.table.replace(/_/g, ' ')} <span className="text-slate-400">· {t.rows.toLocaleString()} rows</span></span><span className="tabular-nums font-semibold">{size(t.bytes)}</span></li>)}
                </ul>
              </div>
              <div>
                <p className="text-[11px] font-bold uppercase text-slate-400 mb-1">Files by folder</p>
                {usage.buckets.length === 0 ? <p className="text-xs text-slate-400">No files uploaded yet.</p> : (
                  <ul className="divide-y divide-slate-100">
                    {usage.buckets.map(b => <li key={b.bucket} className="flex justify-between py-1.5 text-xs"><span className="text-slate-600">{b.bucket} <span className="text-slate-400">· {b.files.toLocaleString()} files</span></span><span className="tabular-nums font-semibold">{size(b.bytes)}</span></li>)}
                  </ul>
                )}
              </div>
            </div>
            <p className="text-[11px] text-slate-400 mt-3">Free plan: 500 MB database, 1 GB files. Pro plan ($25/month): 8 GB database, 100 GB files included. The database figure includes Supabase's own system tables, so it never starts at zero. Set "Plan" to match the plan shown under Billing on supabase.com.</p>
          </details>
        </>
      )}
    </div>
  );
}
