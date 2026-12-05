import type { FinAccount } from '../types';

// Grouped financial statements (Zoho-style): every account listed individually under
// its category, parent accounts wrap their sub-accounts with a "Total for …" line,
// and each category / section closes with its own total.

export type StatementRowKind = 'section' | 'heading' | 'account' | 'total' | 'grand';
export interface StatementRow { kind: StatementRowKind; label: string; code?: string; accountId?: string; depth: number; amounts?: number[] }

interface Group { label: string; type?: string; children?: Group[] }

const TYPE_LABEL: Record<string, string> = {
  'Cash': 'Cash', 'Bank': 'Bank', 'Accounts Receivable': 'Accounts Receivable', 'Other Current Asset': 'Other Current Assets',
  'Fixed Asset': 'Fixed Assets', 'Accounts Payable': 'Accounts Payable', 'Other Current Liability': 'Other Current Liabilities',
  'Long Term Liability': 'Long Term Liabilities', 'Equity': 'Equity', 'Income': 'Operating Income', 'Cost of Goods Sold': 'Cost of Goods Sold',
  'Expense': 'Operating Expense', 'Other Income': 'Non Operating Income', 'Other Expense': 'Non Operating Expense',
};
const t = (type: string): Group => ({ label: TYPE_LABEL[type] ?? type, type });

const cents = (v: number) => Math.round(v * 100);
const add = (a: number[], b: number[]) => a.map((v, i) => (cents(v) + cents(b[i] ?? 0)) / 100);
const sub = (a: number[], b: number[]) => a.map((v, i) => (cents(v) - cents(b[i] ?? 0)) / 100);
const isZero = (a: number[]) => a.every(v => cents(v) === 0);

export interface StatementOptions { showZero?: boolean }

function builder(accounts: FinAccount[], amountOf: (a: FinAccount) => number[], columns: number, opts: StatementOptions) {
  const zero = () => Array<number>(columns).fill(0);
  const childrenOf = new Map<string, FinAccount[]>();
  accounts.forEach(a => { if (a.parentId) childrenOf.set(a.parentId, [...(childrenOf.get(a.parentId) ?? []), a]); });
  const byCode = (x: FinAccount, y: FinAccount) => x.code.localeCompare(y.code, undefined, { numeric: true });
  const ids = new Set(accounts.map(a => a.id));

  // Renders one account (and its sub-accounts) and returns the subtree total.
  const accountTree = (a: FinAccount, depth: number, out: StatementRow[]): number[] => {
    const own = amountOf(a);
    const kids = (childrenOf.get(a.id) ?? []).filter(k => k.type === a.type).sort(byCode);
    if (!kids.length) {
      if (opts.showZero || !isZero(own)) out.push({ kind: 'account', label: a.name, code: a.code, accountId: a.id, depth, amounts: own });
      return own;
    }
    const inner: StatementRow[] = [];
    let total = own;
    kids.forEach(k => { total = add(total, accountTree(k, depth + 1, inner)); });
    if (!opts.showZero && isZero(total) && !inner.length) return total;
    out.push({ kind: 'heading', label: a.name, code: a.code, accountId: a.id, depth, amounts: isZero(own) ? undefined : own });
    out.push(...inner);
    out.push({ kind: 'total', label: `Total for ${a.name}`, depth, amounts: total });
    return total;
  };

  // Renders a category (account type) or a group of categories; returns its total.
  const group = (g: Group, depth: number, out: StatementRow[]): number[] => {
    const inner: StatementRow[] = [];
    let total = zero();
    if (g.type) {
      accounts.filter(a => a.type === g.type && (!a.parentId || !ids.has(a.parentId) || accounts.find(p => p.id === a.parentId)?.type !== a.type))
        .sort(byCode).forEach(a => { total = add(total, accountTree(a, depth + 1, inner)); });
    } else {
      (g.children ?? []).forEach(c => { total = add(total, group(c, depth + 1, inner)); });
    }
    if (!opts.showZero && !inner.length) return total;
    out.push({ kind: 'heading', label: g.label, depth });
    out.push(...inner);
    out.push({ kind: 'total', label: `Total for ${g.label}`, depth, amounts: total });
    return total;
  };
  return { group, zero };
}

/** Balance sheet. `amountOf` returns the natural balance (assets DR+, liabilities/equity CR+) per column. */
export function balanceSheetRows(accounts: FinAccount[], amountOf: (a: FinAccount) => number[], accumulatedResult: number[], opts: StatementOptions = {}) {
  const columns = accumulatedResult.length;
  const { group } = builder(accounts, amountOf, columns, opts);
  const rows: StatementRow[] = [];

  rows.push({ kind: 'section', label: 'Assets', depth: 0 });
  const assetRows: StatementRow[] = [];
  const current = group({ label: 'Current Assets', children: [t('Cash'), t('Bank'), t('Accounts Receivable'), t('Other Current Asset')] }, 1, assetRows);
  const fixed = group(t('Fixed Asset'), 1, assetRows);
  rows.push(...assetRows);
  const assets = add(current, fixed);
  rows.push({ kind: 'grand', label: 'Total for Assets', depth: 0, amounts: assets });

  rows.push({ kind: 'section', label: 'Liabilities & Equity', depth: 0 });
  const leRows: StatementRow[] = [];
  const liabRows: StatementRow[] = [];
  const currentLiab = group({ label: 'Current Liabilities', children: [t('Accounts Payable'), t('Other Current Liability')] }, 2, liabRows);
  const longTerm = group(t('Long Term Liability'), 2, liabRows);
  const liabilities = add(currentLiab, longTerm);
  if (opts.showZero || liabRows.length) {
    leRows.push({ kind: 'heading', label: 'Liabilities', depth: 1 }, ...liabRows, { kind: 'total', label: 'Total for Liabilities', depth: 1, amounts: liabilities });
  }
  const eqRows: StatementRow[] = [];
  let equity = group({ label: 'Equity', type: 'Equity' }, 1, eqRows);
  equity = add(equity, accumulatedResult);
  const resultRow: StatementRow = { kind: 'account', label: 'Accumulated profit / loss (from P&L)', depth: 2, amounts: accumulatedResult };
  if (eqRows.length) eqRows.splice(eqRows.length - 1, 1, resultRow, { kind: 'total', label: 'Total for Equity', depth: 1, amounts: equity });
  else eqRows.push({ kind: 'heading', label: 'Equity', depth: 1 }, resultRow, { kind: 'total', label: 'Total for Equity', depth: 1, amounts: equity });
  leRows.push(...eqRows);
  rows.push(...leRows);
  const le = add(liabilities, equity);
  rows.push({ kind: 'grand', label: 'Total for Liabilities & Equity', depth: 0, amounts: le });
  return { rows, assets, liabilities, equity, difference: sub(assets, le) };
}

/** Profit & loss. `amountOf` returns income CR+ / expense DR+ per column. */
export function profitLossRows(accounts: FinAccount[], amountOf: (a: FinAccount) => number[], columns: number, opts: StatementOptions = {}) {
  const { group, zero } = builder(accounts, amountOf, columns, opts);
  const rows: StatementRow[] = [];
  const opInc = group(t('Income'), 0, rows);
  const cogs = group(t('Cost of Goods Sold'), 0, rows);
  const gross = sub(opInc, cogs);
  rows.push({ kind: 'grand', label: 'Gross Profit', depth: 0, amounts: gross });
  const opExp = group(t('Expense'), 0, rows);
  const operating = sub(gross, opExp);
  rows.push({ kind: 'grand', label: 'Operating Profit', depth: 0, amounts: operating });
  const otherInc = group(t('Other Income'), 0, rows);
  const otherExp = group(t('Other Expense'), 0, rows);
  const net = sub(add(operating, otherInc), otherExp);
  rows.push({ kind: 'grand', label: 'Net Profit / Loss', depth: 0, amounts: net });
  return { rows, income: add(opInc, otherInc), expenses: add(add(cogs, opExp), otherExp), net: net.length ? net : zero() };
}

/** General ledger summary: every account grouped by category with [debit, credit, balance] columns. */
export function ledgerSummaryRows(accounts: FinAccount[], amountOf: (a: FinAccount) => number[], opts: StatementOptions = {}) {
  const { group } = builder(accounts, amountOf, 3, opts);
  const rows: StatementRow[] = [];
  let total = [0, 0, 0];
  const sections: Group[] = [
    { label: 'Assets', children: [{ label: 'Current Assets', children: [t('Cash'), t('Bank'), t('Accounts Receivable'), t('Other Current Asset')] }, t('Fixed Asset')] },
    { label: 'Liabilities', children: [{ label: 'Current Liabilities', children: [t('Accounts Payable'), t('Other Current Liability')] }, t('Long Term Liability')] },
    { label: 'Equity', type: 'Equity' },
    { label: 'Income', children: [t('Income'), t('Other Income')] },
    { label: 'Expenses', children: [t('Cost of Goods Sold'), t('Expense'), t('Other Expense')] },
  ];
  sections.forEach(s => { total = add(total, group(s, 0, rows)); });
  rows.push({ kind: 'grand', label: 'Total', depth: 0, amounts: [total[0], total[1]] });
  return { rows, debit: total[0], credit: total[1] };
}

/** Export-friendly rows: indentation is preserved with leading spaces. */
export function statementExportRows(rows: StatementRow[]) {
  return rows.map(r => [r.code ?? '', `${'    '.repeat(r.depth)}${r.label}`, ...(r.amounts ?? [])]);
}
