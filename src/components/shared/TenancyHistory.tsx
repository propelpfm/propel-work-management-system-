import { useCallback, useEffect, useRef, useState } from 'react';
import { useStore } from '../../store/useStore';
import { addTenancyNote, fetchTenancyActivity, historyValue, tenancyChanges, type TenancyActivity } from '../../lib/tenancyRegistry';
import { formatWATDateTime } from '../../utils/helpers';

export default function TenancyHistory({ type, id }: { type: 'unit' | 'tenant'; id: string }) {
  const canWrite = useStore(state => state.currentUser?.role === 'admin' && state.currentUser.active !== false);
  const [events, setEvents] = useState<TenancyActivity[]>([]);
  const [more, setMore] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [note, setNote] = useState('');
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState('');
  const sequence = useRef(0);
  const pending = useRef<{ id: string; text: string } | null>(null);
  const load = useCallback(async (before?: TenancyActivity) => {
    const request = ++sequence.current;
    setLoading(true); setError('');
    try {
      const result = await fetchTenancyActivity(type, id, before);
      if (request !== sequence.current) return;
      setEvents(previous => before ? [...previous, ...result.rows.filter(row => !previous.some(event => event.id === row.id))] : result.rows);
      setMore(result.more);
    } catch (err) { if (request === sequence.current) setError((err as Error)?.message || 'Unable to load tenancy history.'); }
    finally { if (request === sequence.current) setLoading(false); }
  }, [type, id]);
  const invalidate = useCallback(() => { sequence.current++; }, []);
  useEffect(() => {
    void load();
    const focus = () => { void load(); };
    window.addEventListener('focus', focus);
    return () => { invalidate(); window.removeEventListener('focus', focus); };
  }, [load, invalidate]);
  const saveNote = async () => {
    if (!note.trim() || saving) return;
    setSaving(true); setError(''); setNotice('');
    try {
      if (!pending.current || pending.current.text !== note.trim()) pending.current = { id: crypto.randomUUID(), text: note.trim() };
      await addTenancyNote(type, id, pending.current.text, pending.current.id);
      setNote(''); pending.current = null; setNotice('Note recorded.'); await load();
    } catch (err) { setError((err as Error)?.message || 'The note was not confirmed. Refresh to check, or retry with the same text.'); }
    finally { setSaving(false); }
  };
  return <section className="space-y-4 border-t border-slate-100 pt-4" aria-label="Tenancy activity history">
    <div className="flex flex-wrap items-center justify-between gap-2"><h3 className="section-title">Activity & change history</h3><button type="button" className="btn-ghost" disabled={loading || saving} onClick={() => void load()}>Refresh history</button></div>
    <p className="text-xs text-slate-500">Times are WAT (Nigeria). History starts when logging was enabled; earlier events are not reconstructed. Logged records cannot be edited or removed.</p>
    {events.map(event => <article key={event.id} className="border border-slate-200 rounded-xl p-3 space-y-2 min-w-0">
      <div className="flex flex-wrap justify-between gap-2 text-sm"><strong>{event.action === 'note' ? 'Note' : `${event.entity_type === 'unit' ? 'Unit' : 'Tenant profile'} ${event.action}`}</strong><span className="text-xs text-slate-500">{formatWATDateTime(event.created_at)}</span></div>
      <p className="text-xs text-slate-500">{event.actor_name} · {event.actor_role.replaceAll('_', ' ')}</p>
      {event.note && <p className="text-sm whitespace-pre-wrap break-words">{event.note}</p>}
      {event.action !== 'note' && <details><summary className="text-sm font-semibold cursor-pointer min-h-11 py-3">View recorded fields</summary><dl className="space-y-3 text-sm">{tenancyChanges(event).map(change => <div key={change.label} className="rounded-lg bg-slate-50 p-3 [overflow-wrap:anywhere]"><dt className="font-semibold">{change.label}</dt><dd className="mt-1 text-slate-500">Before: {historyValue(change.before)}</dd><dd className="mt-1">After: {historyValue(change.after)}</dd></div>)}</dl></details>}
    </article>)}
    {loading && <p className="text-sm text-slate-500">Loading history…</p>}
    {!loading && !error && !events.length && <p className="text-sm text-slate-500">No activity recorded since logging was enabled.</p>}
    {more && <button type="button" className="btn-secondary" disabled={loading} onClick={() => void load(events.at(-1))}>Load earlier activity</button>}
    {canWrite && <div className="space-y-2"><label className="label">Add dated note<textarea className="input mt-1" rows={3} maxLength={4000} value={note} disabled={saving} onChange={event => setNote(event.target.value)} placeholder="Record a tenant interaction, inspection, lease discussion or follow-up." /></label><button type="button" className="btn-primary" disabled={saving || !note.trim()} onClick={() => void saveNote()}>{saving ? 'Recording…' : 'Record note'}</button></div>}
    {notice && <p role="status" className="text-sm text-emerald-700">{notice}</p>}
    {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
  </section>;
}
