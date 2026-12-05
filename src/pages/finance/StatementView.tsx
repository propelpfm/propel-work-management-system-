import type { StatementRow } from '../../lib/financialStatements';

const money = (v: number) => {
  const text = Math.abs(v).toLocaleString('en-NG', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return v < 0 ? `(${text})` : text;
};

const rowStyle: Record<StatementRow['kind'], string> = {
  section: 'text-[13px] font-black uppercase tracking-wide text-slate-900 pt-5 pb-2',
  heading: 'font-bold text-slate-800 pt-3',
  account: 'text-slate-700',
  total: 'font-bold text-slate-900 border-t border-slate-200',
  grand: 'font-black text-slate-900 border-t-2 border-b-2 border-slate-300 bg-slate-50',
};

export default function StatementView({ rows, onAccount, columns = ['Amount (₦)'] }: { rows: StatementRow[]; onAccount?: (accountId: string) => void; columns?: string[] }) {
  if (!rows.some(r => r.kind === 'account')) return <p className="text-sm text-slate-400 py-6 text-center">No posted balances yet. Tick "Show zero balances" to see the full structure.</p>;
  return (
    <div className="tbl-wrap" tabIndex={0} role="region" aria-label="Financial statement">
      <table className="w-full text-sm" style={{ minWidth: 0 }}>
        <thead>
          <tr><th className="table-header">Account</th>{columns.map(c => <th key={c} className="table-header text-right">{c}</th>)}</tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i} className={rowStyle[r.kind]}>
              <td className="py-1.5 pr-3" style={{ paddingLeft: 12 + r.depth * 20 }}>
                {r.kind === 'account' && r.accountId && onAccount
                  ? <button type="button" className="text-left text-brand-700 hover:underline" onClick={() => onAccount(r.accountId!)}>{r.label}</button>
                  : r.label}
                {r.code && r.kind !== 'total' && <span className="ml-2 text-[11px] font-normal text-slate-400 mono">{r.code}</span>}
              </td>
              {columns.map((c, ci) => (
                <td key={c} className="py-1.5 px-3 text-right tabular-nums whitespace-nowrap">{r.amounts && r.amounts[ci] !== undefined ? money(r.amounts[ci]) : ''}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
