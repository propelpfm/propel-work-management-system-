import { useMemo, useRef, useState } from 'react';
import { Landmark, Upload, CheckCircle, AlertTriangle, Flag, RotateCcw, EyeOff, FileText } from 'lucide-react';
import { useStore, reportSaveError } from '../../store/useStore';
import { importBankStatement, matchBankStatementLine, resolveBankStatementLine } from '../../lib/db';
import { readFinanceImportFile } from '../../lib/financeWorkbook';
import { formatCurrency as fmt, formatDate } from '../../utils/helpers';
import type { BankStatementLine, FinDocument } from '../../types';
import { SearchableSelect } from '../../components/shared/SearchableSelect';

const r2 = (n: number) => Math.round(n * 100) / 100;

const STATUS_BADGE: Record<BankStatementLine['status'], string> = {
  unmatched: 'bg-slate-100 text-slate-600',
  matched: 'bg-emerald-100 text-emerald-700',
  unreconciled: 'bg-amber-100 text-amber-700',
  ignored: 'bg-slate-100 text-slate-400',
};

// Accepts YYYY-MM-DD, DD/MM/YYYY, DD-MM-YYYY, and "12 Mar 2027" style dates.
function parseStmtDate(raw: string): string | null {
  const v = raw.trim();
  if (/^\d{4}-\d{2}-\d{2}/.test(v)) return v.slice(0, 10);
  const m = v.match(/^(\d{1,2})[/\-.](\d{1,2})[/\-.](\d{2,4})$/);
  if (m) {
    const [, d, mo, y] = m;
    const year = y.length === 2 ? `20${y}` : y;
    const iso = `${year}-${mo.padStart(2, '0')}-${d.padStart(2, '0')}`;
    return Number(mo) >= 1 && Number(mo) <= 12 && Number(d) >= 1 && Number(d) <= 31 ? iso : null;
  }
  const d2 = new Date(v);
  return Number.isNaN(d2.getTime()) ? null : d2.toISOString().slice(0, 10);
}

// Signed amount: strips commas/currency, "(1,000)" and trailing DR/CR count as money out.
function parseStmtAmount(raw: string): number | null {
  let v = raw.trim().replace(/[₦$£€,\s]/g, '');
  let neg = false;
  if (/^\(.*\)$/.test(v)) { neg = true; v = v.slice(1, -1); }
  if (/^(dr|cr)$/i.test(v.slice(-2))) { if (v.slice(-2).toLowerCase() === 'dr') neg = true; v = v.slice(0, -2); }
  if (v.endsWith('-')) { neg = true; v = v.slice(0, -1); }
  const n = Number(v);
  if (!Number.isFinite(n)) return null;
  return r2(neg ? -Math.abs(n) : n);
}

type AmountMode = 'signed' | 'drcr';
interface MappedRow { date: string; description: string; reference: string; amount: number }

export default function BankStatements({ onSettle }: {
  onSettle: (line: BankStatementLine, doc: FinDocument, amount: number) => void;
}) {
  const { finAccounts, bankStatementLines, finJournalEntries, finJournalLines, finDocuments, finContacts } = useStore();
  const fileRef = useRef<HTMLInputElement>(null);
  const [importAcc, setImportAcc] = useState('');
  const [selAcc, setSelAcc] = useState('');
  const [filter, setFilter] = useState<'all' | BankStatementLine['status']>('all');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const [expanded, setExpanded] = useState<string | null>(null);
  const [unreconciledNote, setUnreconciledNote] = useState('');
  const [matchSearch, setMatchSearch] = useState('');
  const [pickAll, setPickAll] = useState(false);
  const [headers, setHeaders] = useState<string[]>([]);
  const [rows, setRows] = useState<string[][]>([]);
  const [fileName, setFileName] = useState('');
  const [map, setMap] = useState<Record<string, string>>({ date: '', description: '', reference: '', amount: '', debit: '', credit: '' });
  const [amountMode, setAmountMode] = useState<AmountMode>('signed');
  const [preview, setPreview] = useState<MappedRow[] | null>(null);
  const [mapErrors, setMapErrors] = useState(0);

  const bankAccounts = finAccounts.filter(a => a.type === 'Bank');
  const contactName = (id?: string) => finContacts.find(c => c.id === id)?.name ?? '';
  const lines = bankStatementLines.filter(l => (!selAcc || l.bankAccountId === selAcc) && (filter === 'all' || l.status === filter));
  const acctLines = (accId: string) => bankStatementLines.filter(l => l.bankAccountId === accId);
  const count = (accId: string, s: BankStatementLine['status']) => acctLines(accId).filter(l => l.status === s).length;

  const pubEntries = useMemo(() => new Map(finJournalEntries.filter(e => e.status === 'published').map(e => [e.id, e])), [finJournalEntries]);
  const taken = useMemo(() => new Set(bankStatementLines.filter(l => l.matchedLineId).map(l => l.matchedLineId)), [bankStatementLines]);

  const candidates = (line: BankStatementLine, anyDate: boolean) => finJournalLines
    .filter(jl => {
      if (jl.accountId !== line.bankAccountId || taken.has(jl.id) && line.matchedLineId !== jl.id) return false;
      const ok = line.amount > 0 ? Math.abs(jl.debit - line.amount) <= 0.01 : Math.abs(jl.credit - Math.abs(line.amount)) <= 0.01;
      if (!ok) return false;
      const e = pubEntries.get(jl.entryId);
      if (!e) return false;
      if (anyDate) return true;
      const days = Math.abs((new Date(e.date).getTime() - new Date(line.lineDate).getTime()) / 86400000);
      return days <= 14;
    })
    .map(jl => ({ jl, entry: pubEntries.get(jl.entryId)!, days: Math.abs((new Date(pubEntries.get(jl.entryId)!.date).getTime() - new Date(line.lineDate).getTime()) / 86400000) }))
    .sort((a, b) => a.days - b.days);

  const readFile = async (file: File) => {
    setBusy(true); setMsg(''); setPreview(null);
    try {
      const data = await readFinanceImportFile(file);
      setHeaders(data.headers); setRows(data.rows); setFileName(file.name);
      const find = (names: string[]) => data.headers.findIndex(h => names.some(n => h.toLowerCase().includes(n)));
      setMap({
        date: String(find(['date'])), description: String(find(['description', 'narration', 'details', 'particulars', 'remark'])),
        reference: String(find(['reference', 'ref', 'cheque'])), amount: String(find(['amount', 'value'])),
        debit: String(find(['debit', 'withdrawal', 'money out', 'paid out'])), credit: String(find(['credit', 'deposit', 'money in', 'paid in', 'lodgement'])),
      });
      setAmountMode(find(['debit', 'withdrawal']) >= 0 || find(['credit', 'deposit']) >= 0 ? 'drcr' : 'signed');
    } catch (e) { reportSaveError(e); } finally { setBusy(false); }
  };

  const buildPreview = () => {
    const col = (key: string) => map[key] === '' || map[key] === '-1' ? -1 : Number(map[key]);
    const out: MappedRow[] = []; let errs = 0;
    for (const r of rows) {
      const date = parseStmtDate(r[col('date')] ?? '');
      const desc = col('description') >= 0 ? (r[col('description')] ?? '').trim() : '';
      const ref = col('reference') >= 0 ? (r[col('reference')] ?? '').trim() : '';
      let amount: number | null = null;
      if (amountMode === 'signed') amount = parseStmtAmount(r[col('amount')] ?? '');
      else {
        const d = col('debit') >= 0 ? parseStmtAmount(r[col('debit')] ?? '') : null;
        const c = col('credit') >= 0 ? parseStmtAmount(r[col('credit')] ?? '') : null;
        amount = c != null && c !== 0 ? Math.abs(c) : d != null && d !== 0 ? -Math.abs(d) : null;
      }
      if (!date || !desc || amount == null || amount === 0) { errs++; continue; }
      out.push({ date, description: desc, reference: ref, amount });
    }
    setPreview(out); setMapErrors(errs);
  };

  const runImport = async () => {
    if (!preview || !importAcc) return;
    setBusy(true); setMsg('');
    try {
      const res = await importBankStatement(importAcc, fileName, preview);
      setMsg(`Imported ${res.inserted} line${res.inserted === 1 ? '' : 's'}${res.skipped ? ` — ${res.skipped} skipped (duplicates or invalid)` : ''}.`);
      setHeaders([]); setRows([]); setPreview(null); setFileName('');
    } catch (e) { reportSaveError(e); } finally { setBusy(false); }
  };

  const matchedEntry = (line: BankStatementLine) => {
    const jl = finJournalLines.find(j => j.id === line.matchedLineId);
    return jl ? pubEntries.get(jl.entryId) : undefined;
  };

  const openDocsFor = (line: BankStatementLine) => {
    const kind = line.amount < 0 ? 'bill' : 'invoice';
    return finDocuments.filter(d => d.kind === kind && ['issued', 'part_paid'].includes(d.status) && d.total - d.paid - Number(d.payload.creditsApplied ?? 0) > 0.005);
  };

  const badge = (l: BankStatementLine) => <span className={`text-[10px] font-bold uppercase px-1.5 py-0.5 rounded-full ${STATUS_BADGE[l.status]}`}>{l.status}</span>;

  if (bankAccounts.length === 0) return null;

  return (
    <div className="card p-5 space-y-4">
      <div className="flex items-start justify-between gap-3 flex-wrap">
        <div>
          <h3 className="font-black text-slate-900 flex items-center gap-2"><Landmark size={15} className="text-brand-600" />Bank statements</h3>
          <p className="text-xs text-slate-500 mt-1">Import a statement per bank account, match each line to what's posted, and flag anything with no record. Unreconciled lines stay visible until resolved.</p>
        </div>
      </div>

      {/* Account cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
        {bankAccounts.map(a => (
          <div key={a.id} className={`p-3 rounded-xl border ${selAcc === a.id ? 'border-brand-300 bg-brand-50' : 'border-slate-200'}`}>
            <button onClick={() => { setSelAcc(selAcc === a.id ? '' : a.id); setExpanded(null); }} className="w-full text-left">
              <p className="font-bold text-slate-900 text-sm">{a.code} · {a.name}</p>
              <p className="text-[11px] text-slate-500 mt-0.5">
                {count(a.id, 'unmatched')} unmatched{count(a.id, 'unreconciled') ? ` · ` : ''}{count(a.id, 'unreconciled') ? <span className="text-amber-700 font-bold">{count(a.id, 'unreconciled')} unreconciled</span> : ''} · {count(a.id, 'matched')} matched
              </p>
            </button>
            <button onClick={() => { setImportAcc(a.id); fileRef.current?.click(); }} disabled={busy} className="btn-secondary !py-1 !px-2 text-[11px] mt-2"><Upload size={11} />Import statement</button>
          </div>
        ))}
      </div>

      <input ref={fileRef} type="file" accept=".csv,.xlsx" className="hidden" onChange={e => { const f = e.target.files?.[0]; if (f) void readFile(f); e.target.value = ''; }} />
      {msg && <p className="text-xs font-semibold text-emerald-700 bg-emerald-50 rounded-lg px-3 py-2">{msg}</p>}

      {/* Import column mapping */}
      {headers.length > 0 && (
        <div className="border border-brand-200 rounded-xl p-4 space-y-3 bg-brand-50/40">
          <p className="text-sm font-bold text-slate-900">Map columns — {fileName} ({rows.length} rows)</p>
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2">
            {([['date', 'Date *'], ['description', 'Description *'], ['reference', 'Reference']] as const).map(([k, label]) => (
              <div key={k}><label className="label">{label}</label>
                <SearchableSelect className="select" value={map[k]} onChange={e => { setMap(m => ({ ...m, [k]: e.target.value })); setPreview(null); }}>
                  <option value="-1">—</option>{headers.map((h, i) => <option key={i} value={i}>{h || `Column ${i + 1}`}</option>)}
                </SearchableSelect></div>
            ))}
            <div><label className="label">Amount format</label>
              <SearchableSelect className="select" value={amountMode} onChange={e => { setAmountMode(e.target.value as AmountMode); setPreview(null); }}>
                <option value="signed">One column (in + / out −)</option><option value="drcr">Debit / Credit columns</option>
              </SearchableSelect></div>
            {amountMode === 'signed'
              ? <div><label className="label">Amount *</label><SearchableSelect className="select" value={map.amount} onChange={e => { setMap(m => ({ ...m, amount: e.target.value })); setPreview(null); }}><option value="-1">—</option>{headers.map((h, i) => <option key={i} value={i}>{h || `Column ${i + 1}`}</option>)}</SearchableSelect></div>
              : <>
                <div><label className="label">Debit (out)</label><SearchableSelect className="select" value={map.debit} onChange={e => { setMap(m => ({ ...m, debit: e.target.value })); setPreview(null); }}><option value="-1">—</option>{headers.map((h, i) => <option key={i} value={i}>{h || `Column ${i + 1}`}</option>)}</SearchableSelect></div>
                <div><label className="label">Credit (in)</label><SearchableSelect className="select" value={map.credit} onChange={e => { setMap(m => ({ ...m, credit: e.target.value })); setPreview(null); }}><option value="-1">—</option>{headers.map((h, i) => <option key={i} value={i}>{h || `Column ${i + 1}`}</option>)}</SearchableSelect></div>
              </>}
          </div>
          <div className="flex gap-2">
            <button onClick={buildPreview} className="btn-secondary">Preview</button>
            {preview && <button onClick={runImport} disabled={busy || preview.length === 0} className="btn-primary"><Upload size={13} />Import {preview.length} line{preview.length === 1 ? '' : 's'}</button>}
            <button onClick={() => { setHeaders([]); setRows([]); setPreview(null); }} className="text-xs text-slate-400">Cancel</button>
          </div>
          {preview && <p className="text-xs text-slate-500">{preview.length} valid rows{mapErrors ? ` · ${mapErrors} rows skipped (bad date/amount/description)` : ''}</p>}
          {preview && preview.length > 0 && (
            <div className="max-h-40 overflow-auto text-xs">
              <table className="w-full min-w-[420px]"><tbody>{preview.slice(0, 8).map((r, i) => (
                <tr key={i} className="border-t border-slate-100"><td className="py-1 tabular-nums">{r.date}</td><td className="py-1 truncate max-w-[240px]">{r.description}</td><td className={`py-1 text-right tabular-nums font-semibold ${r.amount < 0 ? 'text-red-600' : 'text-emerald-700'}`}>{fmt(r.amount)}</td></tr>
              ))}</tbody></table>
              {preview.length > 8 && <p className="text-slate-400 py-1">…and {preview.length - 8} more</p>}
            </div>
          )}
        </div>
      )}

      {/* Statement lines */}
      {bankStatementLines.length > 0 && (
        <div className="space-y-2">
          <div className="flex gap-1.5 flex-wrap">
            {(['all', 'unmatched', 'unreconciled', 'matched', 'ignored'] as const).map(s => (
              <button key={s} onClick={() => setFilter(s)} className={`text-[11px] font-bold px-2.5 py-1 rounded-full capitalize ${filter === s ? 'bg-slate-900 text-white' : 'bg-slate-100 text-slate-500'}`}>
                {s}{s !== 'all' && ` (${(selAcc ? acctLines(selAcc) : bankStatementLines).filter(l => l.status === s).length})`}
              </button>
            ))}
          </div>
          <div className="divide-y divide-slate-100">
            {lines.slice(0, 200).map(l => {
              const match = matchedEntry(l);
              const sug = candidates(l, false);
              const open = expanded === l.id;
              return (
                <div key={l.id} className="py-2">
                  <button onClick={() => { setExpanded(open ? null : l.id); setUnreconciledNote(l.note); setPickAll(false); setMatchSearch(''); }} className="w-full flex items-center gap-3 text-left">
                    <span className="text-xs text-slate-400 tabular-nums w-20 shrink-0">{formatDate(l.lineDate)}</span>
                    <span className="flex-1 min-w-0"><span className="block text-sm text-slate-800 truncate">{l.description}</span>{l.reference && <span className="text-[11px] text-slate-400">{l.reference}</span>}</span>
                    <span className={`text-sm font-bold tabular-nums ${l.amount < 0 ? 'text-red-600' : 'text-emerald-700'}`}>{l.amount < 0 ? '−' : '+'}{fmt(Math.abs(l.amount))}</span>
                    {badge(l)}
                  </button>
                  {open && (
                    <div className="mt-2 ml-[5.5rem] space-y-2">
                      {l.status === 'matched' && match && (
                        <p className="text-xs text-emerald-700 flex items-center gap-1"><CheckCircle size={12} />Matched to {match.no} · {formatDate(match.date)}{match.ref ? ` · ${match.ref}` : ''}</p>
                      )}
                      {l.status === 'unreconciled' && l.note && <p className="text-xs text-amber-700 flex items-center gap-1"><Flag size={12} />{l.note}</p>}

                      {l.status !== 'matched' && l.status !== 'ignored' && (
                        <div className="space-y-2">
                          {sug.length > 0 && (
                            <div>
                              <p className="text-[11px] font-bold uppercase text-slate-400">Suggested matches</p>
                              {sug.slice(0, 4).map(({ jl, entry }) => (
                                <div key={jl.id} className="flex items-center gap-2 py-1 text-xs">
                                  <FileText size={12} className="text-slate-400 shrink-0" />
                                  <span className="text-slate-700"><span className="font-bold">{entry.no}</span> · {formatDate(entry.date)} · {jl.memo || contactName(jl.contactId) || entry.ref || entry.source}</span>
                                  <button disabled={busy} onClick={async () => { setBusy(true); try { await matchBankStatementLine(l.id, jl.id); } catch (e) { reportSaveError(e); } finally { setBusy(false); } }} className="ml-auto text-[11px] font-bold text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded-full">Confirm match</button>
                                </div>
                              ))}
                            </div>
                          )}
                          {!pickAll ? (
                            <div className="flex gap-2 flex-wrap">
                              <button onClick={() => setPickAll(true)} className="text-[11px] font-bold text-brand-600">Pick a different match…</button>
                              <button onClick={() => {
                                const docs = openDocsFor(l);
                                if (docs.length) setExpanded(`settle:${l.id}`);
                              }} className="text-[11px] font-bold text-brand-600">{l.amount < 0 ? 'Record payment against a bill…' : 'Record receipt against an invoice…'}</button>
                            </div>
                          ) : (
                            <div className="space-y-1">
                              <input className="input !py-1 text-xs" placeholder="Search journal lines…" value={matchSearch} onChange={e => setMatchSearch(e.target.value)} />
                              {candidates(l, true).filter(({ jl, entry }) => !matchSearch || `${entry.no} ${entry.ref ?? ''} ${jl.memo ?? ''}`.toLowerCase().includes(matchSearch.toLowerCase())).slice(0, 8).map(({ jl, entry }) => (
                                <div key={jl.id} className="flex items-center gap-2 py-1 text-xs">
                                  <span className="text-slate-700"><span className="font-bold">{entry.no}</span> · {formatDate(entry.date)} · {jl.memo || contactName(jl.contactId) || entry.ref || entry.source}</span>
                                  <button disabled={busy} onClick={async () => { setBusy(true); try { await matchBankStatementLine(l.id, jl.id); setPickAll(false); } catch (e) { reportSaveError(e); } finally { setBusy(false); } }} className="ml-auto text-[11px] font-bold text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded-full">Match</button>
                                </div>
                              ))}
                              {candidates(l, true).length === 0 && <p className="text-[11px] text-slate-400">No published journal line on this account equals {fmt(Math.abs(l.amount))}.</p>}
                            </div>
                          )}

                          {expanded === `settle:${l.id}` ? (
                            <div className="space-y-1 border border-slate-200 rounded-lg p-2">
                              <p className="text-[11px] font-bold uppercase text-slate-400">Pick the {l.amount < 0 ? 'bill' : 'invoice'} this relates to — part payments are fine</p>
                              {openDocsFor(l).map(d => {
                                const openBal = r2(d.total - d.paid - Number(d.payload.creditsApplied ?? 0));
                                return (
                                  <div key={d.id} className="flex items-center gap-2 py-1 text-xs">
                                    <span className="text-slate-700"><span className="font-bold">{d.no}</span> · {contactName(d.contactId)} · <span className="text-amber-700 font-semibold">{fmt(openBal)} open</span></span>
                                    <button onClick={() => { onSettle(l, d, Math.min(Math.abs(l.amount), openBal)); setExpanded(l.id); }} className="ml-auto text-[11px] font-bold text-brand-600 bg-brand-50 px-2 py-0.5 rounded-full">Record {l.amount < 0 ? 'payment' : 'receipt'}</button>
                                  </div>
                                );
                              })}
                              {openDocsFor(l).length === 0 && <p className="text-[11px] text-slate-400">No open {l.amount < 0 ? 'bills' : 'invoices'}.</p>}
                            </div>
                          ) : null}

                          <div className="flex items-center gap-2 pt-1">
                            <input className="input !py-1 text-xs flex-1" placeholder="Why is this unreconciled? (required to flag)" value={unreconciledNote} onChange={e => setUnreconciledNote(e.target.value)} />
                            <button disabled={busy || !unreconciledNote.trim()} onClick={async () => { setBusy(true); try { await resolveBankStatementLine(l.id, 'unreconciled', unreconciledNote.trim()); } catch (e) { reportSaveError(e); } finally { setBusy(false); } }} className="text-[11px] font-bold text-amber-700 bg-amber-50 px-2 py-1 rounded-full flex items-center gap-1"><AlertTriangle size={11} />Flag unreconciled</button>
                            <button disabled={busy} onClick={async () => { setBusy(true); try { await resolveBankStatementLine(l.id, 'ignored'); } catch (e) { reportSaveError(e); } finally { setBusy(false); } }} className="text-[11px] font-bold text-slate-400 px-2 py-1 flex items-center gap-1"><EyeOff size={11} />Ignore</button>
                          </div>
                        </div>
                      )}
                      {(l.status === 'matched' || l.status === 'ignored' || l.status === 'unreconciled') && (
                        <button disabled={busy} onClick={async () => { setBusy(true); try { await resolveBankStatementLine(l.id, 'unmatched'); } catch (e) { reportSaveError(e); } finally { setBusy(false); } }} className="text-[11px] font-bold text-slate-400 flex items-center gap-1"><RotateCcw size={11} />Reopen</button>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
          {lines.length === 0 && <p className="text-xs text-slate-400 py-3">No lines{filter !== 'all' ? ` marked ${filter}` : ''}{selAcc ? ' on this account' : ''}.</p>}
        </div>
      )}
      {bankStatementLines.length === 0 && <p className="text-xs text-slate-400">No statements imported yet. Pick a bank account above and upload its CSV or Excel statement.</p>}
    </div>
  );
}
