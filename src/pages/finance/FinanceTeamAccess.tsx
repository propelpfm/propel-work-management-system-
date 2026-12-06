import { useEffect, useState } from 'react';
import { Loader2, ShieldCheck } from 'lucide-react';
import { useStore } from '../../store/useStore';
import { fetchUsers, setFinanceModules } from '../../lib/db';
import { FINANCE_ADVANCED_NAV, NAV_MAP } from '../../components/layout/navConfig';
import type { User } from '../../types';

const key = (i: { path: string; label: string }) => `${i.path}|${i.label}`;
const GROUPS: { label: string; path: string; children: { label: string; path: string }[] }[] = (() => {
  const seen = new Set<string>();
  const out: { label: string; path: string; children: { label: string; path: string }[] }[] = [];
  for (const item of [...FINANCE_ADVANCED_NAV, ...NAV_MAP.finance].flatMap(s => s.items)) {
    if (item.path === '/finance/team-access' || seen.has(key(item))) continue;
    seen.add(key(item));
    out.push({ label: item.label.replace(/^← /, ''), path: item.path, children: (item.children ?? []).map(c => ({ label: c.label, path: c.path })) });
  }
  return out;
})();
const ALL_KEYS = new Set(GROUPS.flatMap(g => [key(g), ...g.children.map(key)]));
// Earlier saves stored plain paths; expand them into the matching item keys.
const expandLegacy = (mods: string[]) => new Set(mods.flatMap(m => m.includes('|') ? [m] : GROUPS.flatMap(g => [g, ...g.children].filter(i => i.path === m).map(key))));

export default function FinanceTeamAccess() {
  const { currentUser } = useStore();
  const allowed = currentUser?.role === 'admin' || currentUser?.financeLevel === 'cfo';
  const [users, setUsers] = useState<User[]>([]);
  const [loading, setLoading] = useState(true);
  const [drafts, setDrafts] = useState<Record<string, Set<string>>>({});
  const [busy, setBusy] = useState('');
  const [msg, setMsg] = useState('');

  const load = () => fetchUsers().then(all => {
    const finance = all.filter(u => u.role === 'finance' && u.id !== currentUser?.id);
    setUsers(finance);
    setDrafts(Object.fromEntries(finance.map(u => [u.id, u.financeModules ? expandLegacy(u.financeModules) : new Set(ALL_KEYS)])));
    setLoading(false);
  }).catch(() => setLoading(false));
  useEffect(() => { if (allowed) load(); }, [allowed]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!allowed) return <div className="card p-8 text-center text-slate-500">Only the CFO can manage team access.</div>;

  const save = async (u: User) => {
    setBusy(u.id); setMsg('');
    const sel = drafts[u.id];
    try {
      await setFinanceModules(u.id, sel.size >= ALL_KEYS.size ? null : [...sel]);
      setMsg(`Saved access for ${u.name}.`);
      await load();
    } catch (e) { setMsg(e instanceof Error ? e.message : 'Save failed'); }
    finally { setBusy(''); }
  };

  return (
    <div className="max-w-5xl mx-auto space-y-4">
      <div className="card p-5">
        <h1 className="text-xl font-black text-slate-900">Team access</h1>
        <p className="text-sm text-slate-500 mt-1">Choose which sections of the finance portal each accountant sees. Untick a section to hide it entirely, or keep it and untick individual items inside it — full access is granted when everything is ticked.</p>
      </div>
      {msg && <p role="status" className="text-sm text-emerald-700">{msg}</p>}
      {loading ? <div className="card p-8 text-center text-slate-500">Loading team…</div> :
        users.length === 0 ? <div className="card p-8 text-center text-slate-500">No other finance accounts yet.</div> :
          users.map(u => (
            <div key={u.id} className="card p-5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div><p className="font-bold text-slate-900">{u.name} <span className="badge bg-slate-100 text-slate-600 ml-1">{u.financeLevel ?? 'accountant'}</span></p>
                  <p className="text-xs text-slate-400">{u.email}</p></div>
                <button className="btn-primary" disabled={busy === u.id} onClick={() => void save(u)}>{busy === u.id ? <Loader2 size={14} className="animate-spin" /> : <ShieldCheck size={14} />}Save access</button>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-3">
                {GROUPS.map(g => (
                  <div key={key(g)}>
                    <label className="flex items-center gap-2 text-sm font-semibold text-slate-800">
                      <input type="checkbox" checked={drafts[u.id]?.has(key(g)) ?? true}
                        onChange={e => setDrafts(d => { const s = new Set(d[u.id]); if (e.target.checked) { s.add(key(g)); g.children.forEach(c => s.add(key(c))); } else s.delete(key(g)); return { ...d, [u.id]: s }; })} />
                      {g.label}
                    </label>
                    {g.children.length > 0 && <div className="mt-1 ml-6 flex flex-wrap gap-x-4 gap-y-1">
                      {g.children.map(c => (
                        <label key={key(c)} className="flex items-center gap-1.5 text-xs text-slate-600">
                          <input type="checkbox" checked={drafts[u.id]?.has(key(c)) ?? true}
                            onChange={e => setDrafts(d => { const s = new Set(d[u.id]); if (e.target.checked) s.add(key(c)); else s.delete(key(c)); return { ...d, [u.id]: s }; })} />
                          {c.label}
                        </label>
                      ))}
                    </div>}
                  </div>
                ))}
              </div>
            </div>
          ))}
    </div>
  );
}
