import { useCallback, useEffect, useState } from 'react';
import { supabase } from './supabase';

import type { FacilityCategory, FacilityAllocation, FacilityLineItem, FacilityLineItemAllocation, FacilityPayment } from './facilityBudget';
export { categoryBalance, lineItemBalance } from './facilityBudget';
export type { FacilityCategory, FacilityAllocation, FacilityLineItem, FacilityLineItemAllocation, FacilityPayment } from './facilityBudget';
interface FacilityFinanceData { categories: FacilityCategory[]; lineItems: FacilityLineItem[]; allocations: FacilityAllocation[]; itemAllocations: FacilityLineItemAllocation[]; payments: FacilityPayment[] }
const empty: FacilityFinanceData = { categories: [], lineItems: [], allocations: [], itemAllocations: [], payments: [] };
export function useFacilityFinance() {
  const [data, setData] = useState<FacilityFinanceData>(empty);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const refresh = useCallback(async () => {
    const [categories, lineItems, allocations, itemAllocations, payments] = await Promise.all([
      supabase.from('facility_budget_categories').select('*').order('sort_order').order('name'),
      supabase.from('facility_budget_line_items').select('*').order('code'),
      supabase.from('facility_budget_allocations').select('*'),
      supabase.from('facility_budget_line_item_allocations').select('*'),
      supabase.from('facility_budget_payments').select('*').order('paid_on', { ascending: false }),
    ]);
    const err = categories.error ?? lineItems.error ?? allocations.error ?? itemAllocations.error ?? payments.error;
    if (err) { setError(err.message); setLoading(false); return; }
    setData({ categories: categories.data ?? [], lineItems: lineItems.data ?? [], allocations: (allocations.data ?? []).map(a => ({ ...a, amount: Number(a.amount) })), itemAllocations: (itemAllocations.data ?? []).map(a => ({ ...a, amount: Number(a.amount) })), payments: (payments.data ?? []).map(p => ({ ...p, gross_amount: Number(p.gross_amount), tax_amount: Number(p.tax_amount), net_amount: Number(p.net_amount) })) });
    setError(''); setLoading(false);
  }, []);
  useEffect(() => {
    let active = true;
    const load = () => { if (active) void refresh(); };
    load();
    const channel = supabase.channel(`facility-finance-${crypto.randomUUID()}`);
    for (const table of ['facility_budget_categories', 'facility_budget_line_items', 'facility_budget_allocations', 'facility_budget_line_item_allocations', 'facility_budget_payments']) channel.on('postgres_changes', { event: '*', schema: 'public', table }, load);
    channel.subscribe();
    const timer = window.setInterval(load, 30000);
    return () => { active = false; window.clearInterval(timer); void supabase.removeChannel(channel); };
  }, [refresh]);
  return { ...data, error, loading, refresh };
}

export interface SiteBudget { annual: number; yearSpend: number; monthSpend: number }
// Finance-entered budgets are the source of truth once a site has allocations;
// other dashboards read these so every view agrees on the same figures.
export function useSiteBudgets(): Map<string, SiteBudget> {
  const { categories, allocations, payments } = useFacilityFinance();
  const now = new Date();
  const year = now.getFullYear();
  const month = now.getMonth() + 1;
  const siteByCategory = new Map(categories.map(c => [c.id, c.site_id]));
  const map = new Map<string, SiteBudget>();
  for (const a of allocations) {
    if (a.year !== year) continue;
    const siteId = siteByCategory.get(a.category_id);
    if (!siteId) continue;
    const b = map.get(siteId) ?? { annual: 0, yearSpend: 0, monthSpend: 0 };
    b.annual += a.amount;
    map.set(siteId, b);
  }
  for (const p of payments) {
    if (Number(p.paid_on.slice(0, 4)) !== year) continue;
    const siteId = p.site_id || siteByCategory.get(p.category_id);
    if (!siteId || !map.has(siteId)) continue;
    const b = map.get(siteId)!;
    b.yearSpend += p.gross_amount;
    if (Number(p.paid_on.slice(5, 7)) === month) b.monthSpend += p.gross_amount;
  }
  return map;
}
export async function saveFacilityCategory(siteId: string, name: string, id?: string, active = true, accountId?: string) {
  const { error } = await supabase.from('facility_budget_categories').upsert({ ...(id ? { id } : {}), site_id: siteId, name: name.trim(), active, account_id: accountId || null });
  if (error) throw new Error(error.message);
}
export async function saveFacilityLineItem(item: { id?: string; categoryId: string; siteId: string; code: string; name: string; itemType: string; sourceBudgetLine?: string; active?: boolean; accountId?: string }) {
  const { error } = await supabase.from('facility_budget_line_items').upsert({
    ...(item.id ? { id: item.id } : {}),
    category_id: item.categoryId,
    site_id: item.siteId,
    code: item.code.trim().toUpperCase(),
    name: item.name.trim(),
    item_type: item.itemType.trim(),
    source_budget_line: item.sourceBudgetLine?.trim() || null,
    account_id: item.accountId || null,
    ...(item.active !== undefined ? { active: item.active } : {}),
  });
  if (error) throw new Error(error.message);
}
export async function saveFacilityBudget(categoryId: string, startYear: number, startMonth: number, months: number[]) {
  const { error } = await supabase.rpc('save_facility_budget', { p_category_id: categoryId, p_start_year: startYear, p_start_month: startMonth, p_months: months });
  if (error) throw new Error(error.message);
}
export async function saveFacilityLineItemBudget(lineItemId: string, startYear: number, startMonth: number, months: number[]) {
  const { error } = await supabase.rpc('save_facility_line_item_budget', { p_line_item_id: lineItemId, p_start_year: startYear, p_start_month: startMonth, p_months: months });
  if (error) throw new Error(error.message);
}
export async function deleteFacilityLineItem(id: string) {
  const { error } = await supabase.from('facility_budget_line_items').delete().eq('id', id);
  if (error) throw new Error(error.message);
}
export async function deleteFacilityCategory(id: string) {
  const { error } = await supabase.from('facility_budget_categories').delete().eq('id', id);
  if (error) throw new Error(error.message);
}
export async function recordFacilityPayment(requestId: string, categoryId: string, paidOn: string, reference: string, receiptUrl?: string, amount?: number) {
  const { error } = await supabase.rpc('record_facility_payment', { p_request_id: requestId, p_category_id: categoryId, p_paid_on: paidOn, p_reference: reference, p_receipt_url: receiptUrl ?? null, p_amount: amount ?? null });
  if (error) throw new Error(error.message);
}
export async function attachFacilityReceipt(paymentId: string, receiptUrl: string) {
  const { error } = await supabase.rpc('attach_facility_payment_receipt', { p_payment_id: paymentId, p_receipt_url: receiptUrl });
  if (error) throw new Error(error.message);
}
