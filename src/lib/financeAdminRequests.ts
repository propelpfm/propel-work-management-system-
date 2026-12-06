import { supabase } from './supabase';

export const ADMIN_REQUEST_CATEGORIES = {
  propel_expenses: 'Propel Expenses',
  administrative_cost: 'Administrative Cost',
} as const;
export type AdminRequestCategory = keyof typeof ADMIN_REQUEST_CATEGORIES;
export type AdminRequestStatus = 'pending' | 'approved' | 'rejected';
export interface FinanceAdminRequest {
  id: string;
  request_number: number;
  submitted_by: string;
  submitted_by_name: string;
  description: string;
  additional_information: string;
  category: AdminRequestCategory;
  amount: number;
  vendor_id: string | null;
  vendor_name: string | null;
  budget_category_id: string | null;
  budget_category_name: string | null;
  attachment_path: string | null;
  status: AdminRequestStatus;
  created_at: string;
  reviewed_by_name: string | null;
  reviewed_at: string | null;
  review_note: string;
}
export const financeRequestReference = (number: number) => `FAR-${String(number).padStart(6, '0')}`;
export const requestError = (error: unknown) => error && typeof error === 'object' && 'message' in error ? String(error.message) : 'Unable to save. Please try again.';
export const INVOICE_BUCKET = 'finance-admin-invoices';
export const INVOICE_TYPES: Record<string, string> = { 'application/pdf': 'pdf', 'image/jpeg': 'jpg', 'image/png': 'png' };

export async function loadFinanceAdminRequests() {
  const { data, error } = await supabase.from('finance_admin_requests').select('*').order('created_at', { ascending: false });
  if (error) throw error;
  return (data ?? []) as FinanceAdminRequest[];
}

export async function reviewFinanceAdminRequest(id: string, decision: 'approved' | 'rejected', note: string) {
  const { data, error } = await supabase.rpc('review_finance_admin_request', { p_id: id, p_decision: decision, p_note: note });
  if (error) throw error;
  if (!data?.id) throw new Error('No request was updated. Refresh and try again.');
  return data as FinanceAdminRequest;
}
