import { useCallback, useEffect, useState } from 'react';
import { supabase } from './supabase';

export interface CompanyCategory { id: string; name: string; account_id: string | null; active: boolean }
export interface CompanyAllocation { category_id: string; year: number; month: number; amount: number }
interface CompanyFinanceData { categories: CompanyCategory[]; allocations: CompanyAllocation[] }
const empty: CompanyFinanceData = { categories: [], allocations: [] };

export function useCompanyFinance() {
  const [data, setData] = useState<CompanyFinanceData>(empty);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const refresh = useCallback(async () => {
    const [categories, allocations] = await Promise.all([
      supabase.from('company_budget_categories').select('*').order('name'),
      supabase.from('company_budget_allocations').select('*'),
    ]);
    const err = categories.error ?? allocations.error;
    if (err) { setError(err.message); setLoading(false); return; }
    setData({ categories: categories.data ?? [], allocations: (allocations.data ?? []).map(a => ({ ...a, amount: Number(a.amount) })) });
    setError(''); setLoading(false);
  }, []);
  useEffect(() => {
    let active = true;
    const load = () => { if (active) void refresh(); };
    load();
    const channel = supabase.channel(`company-finance-${crypto.randomUUID()}`);
    for (const table of ['company_budget_categories', 'company_budget_allocations']) channel.on('postgres_changes', { event: '*', schema: 'public', table }, load);
    channel.subscribe();
    const timer = window.setInterval(load, 30000);
    return () => { active = false; window.clearInterval(timer); void supabase.removeChannel(channel); };
  }, [refresh]);
  return { ...data, error, loading, refresh };
}

export async function saveCompanyCategory(name: string, id?: string, active = true, accountId?: string) {
  const { error } = await supabase.from('company_budget_categories').upsert({ ...(id ? { id } : {}), name: name.trim(), active, account_id: accountId || null });
  if (error) throw new Error(error.message);
}

export async function deleteCompanyCategory(id: string) {
  const { error } = await supabase.from('company_budget_categories').delete().eq('id', id);
  if (error) throw new Error(error.message);
}

export async function saveCompanyBudget(categoryId: string, startYear: number, startMonth: number, months: number[]) {
  const { error } = await supabase.rpc('save_company_budget', { p_category_id: categoryId, p_start_year: startYear, p_start_month: startMonth, p_months: months });
  if (error) throw new Error(error.message);
}

