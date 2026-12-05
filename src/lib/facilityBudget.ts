import type { MaintenanceRequest } from '../types';

export interface FacilityCategory {
  id: string; site_id: string; name: string; active: boolean; account_id?: string;
  code?: string; category_group?: string; description?: string; budget_type?: string; sort_order?: number;
}
export interface FacilityLineItem {
  id: string; category_id: string; site_id: string; code: string; name: string; item_type: string; source_budget_line?: string; active: boolean; advance_funded?: boolean; account_id?: string;
}
export interface FacilityAllocation { category_id: string; year: number; month: number; amount: number }
export interface FacilityLineItemAllocation { line_item_id: string; year: number; month: number; amount: number }
export interface FacilityPayment {
  id: string; request_id: string; category_id: string; site_id: string; paid_on: string;
  gross_amount: number; tax_amount: number; net_amount: number; reference: string; receipt_url?: string; recorded_by: string;
}
export type BudgetRequest = Pick<MaintenanceRequest, 'id' | 'budgetCategoryId' | 'status' | 'invoiceAmount' | 'createdAt'>;

export type BudgetMonth = { y: number; m: number };
const ymKey = (y: number, m: number) => `${y}-${String(m).padStart(2, '0')}`;
const dateKey = (d: string) => d.slice(0, 7);
// Budget-year window: 12 consecutive months starting anywhere (e.g. Oct–Sep). When
// `win` is given, "year" totals and period filters use those absolute months instead
// of the January–December calendar year. `sel` narrows the view to one month.
export function categoryBalance(categoryId: string, year: number, month: number | null, allocations: FacilityAllocation[], payments: FacilityPayment[], requests: BudgetRequest[] = [], win?: BudgetMonth[], sel?: BudgetMonth | null) {
  const winKeys = win ? new Set(win.map(w => ymKey(w.y, w.m))) : null;
  const selKey = sel ? ymKey(sel.y, sel.m) : month !== null ? ymKey(year, month) : null;
  const inWin = (y: number, m: number) => winKeys ? winKeys.has(ymKey(y, m)) : y === year;
  const inPeriod = (date: string) => selKey ? dateKey(date) === selKey : inWin(Number(date.slice(0, 4)), Number(date.slice(5, 7)));
  const allocMatch = (a: FacilityAllocation) => sel ? (a.year === sel.y && a.month === sel.m) : (month !== null && !sel ? a.year === year && a.month === month : inWin(a.year, a.month));
  const allocatedCents = allocations.filter(a => a.category_id === categoryId && allocMatch(a)).reduce((sum, a) => sum + Math.round(a.amount * 100), 0);
  const spentCents = payments.filter(p => p.category_id === categoryId && inPeriod(p.paid_on)).reduce((sum, p) => sum + Math.round(p.gross_amount * 100), 0);
  // Available = annual budget − all year spending − open commitments. Monthly
  // allocations pace the year; spend in one month is not fenced to that month's plan.
  const annualCents = allocations.filter(a => a.category_id === categoryId && inWin(a.year, a.month)).reduce((sum, a) => sum + Math.round(a.amount * 100), 0);
  const yearSpentCents = payments.filter(p => p.category_id === categoryId && inWin(Number(p.paid_on.slice(0, 4)), Number(p.paid_on.slice(5, 7)))).reduce((sum, p) => sum + Math.round(p.gross_amount * 100), 0);
  const paidByRequest = new Map<string, number>();
  for (const p of payments) paidByRequest.set(p.request_id, (paidByRequest.get(p.request_id) ?? 0) + Math.round(p.gross_amount * 100));
  const pendingCents = requests.filter(r => r.budgetCategoryId === categoryId && !['REJECTED', 'PAID', 'CLOSED'].includes(r.status))
    .reduce((sum, r) => sum + Math.max(0, Math.round((r.invoiceAmount ?? 0) * 100) - (paidByRequest.get(r.id) ?? 0)), 0);
  return { allocated: allocatedCents / 100, spent: spentCents / 100, pending: pendingCents / 100, remaining: (annualCents - yearSpentCents - pendingCents) / 100 };
}

export function lineItemBalance(lineItemId: string, year: number, month: number | null, allocations: FacilityLineItemAllocation[], payments: FacilityPayment[], requests: (BudgetRequest & { budgetLineItemId?: string })[] = [], win?: BudgetMonth[], sel?: BudgetMonth | null) {
  const winKeys = win ? new Set(win.map(w => ymKey(w.y, w.m))) : null;
  const selKey = sel ? ymKey(sel.y, sel.m) : month !== null ? ymKey(year, month) : null;
  const inWin = (y: number, m: number) => winKeys ? winKeys.has(ymKey(y, m)) : y === year;
  const inPeriod = (date: string) => selKey ? dateKey(date) === selKey : inWin(Number(date.slice(0, 4)), Number(date.slice(5, 7)));
  const allocMatch = (a: FacilityLineItemAllocation) => sel ? (a.year === sel.y && a.month === sel.m) : (month !== null && !sel ? a.year === year && a.month === month : inWin(a.year, a.month));
  const itemRequests = requests.filter(r => r.budgetLineItemId === lineItemId);
  const ids = new Set(itemRequests.map(r => r.id));
  const allocatedCents = allocations.filter(a => a.line_item_id === lineItemId && allocMatch(a)).reduce((s, a) => s + Math.round(a.amount * 100), 0);
  const annualCents = allocations.filter(a => a.line_item_id === lineItemId && inWin(a.year, a.month)).reduce((s, a) => s + Math.round(a.amount * 100), 0);
  const spentCents = payments.filter(p => ids.has(p.request_id) && inPeriod(p.paid_on)).reduce((s, p) => s + Math.round(p.gross_amount * 100), 0);
  const yearSpentCents = payments.filter(p => ids.has(p.request_id) && inWin(Number(p.paid_on.slice(0, 4)), Number(p.paid_on.slice(5, 7)))).reduce((s, p) => s + Math.round(p.gross_amount * 100), 0);
  const paidByRequest = new Map<string, number>();
  for (const p of payments) if (ids.has(p.request_id)) paidByRequest.set(p.request_id, (paidByRequest.get(p.request_id) ?? 0) + Math.round(p.gross_amount * 100));
  const pendingCents = itemRequests.filter(r => !['REJECTED', 'PAID', 'CLOSED'].includes(r.status))
    .reduce((s, r) => s + Math.max(0, Math.round((r.invoiceAmount ?? 0) * 100) - (paidByRequest.get(r.id) ?? 0)), 0);
  return { allocated: allocatedCents / 100, spent: spentCents / 100, pending: pendingCents / 100, remaining: (annualCents - yearSpentCents - pendingCents) / 100 };
}
