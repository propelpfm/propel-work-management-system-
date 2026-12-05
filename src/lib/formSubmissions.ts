import { supabase } from './supabase';
import type { FormValues } from './formDocument';

export interface FormSubmission {
  id: string; template_key: string; site_id: string;
  submitted_by_name: string; payload: FormValues; created_at: string;
}

export async function submitForm(templateKey: string, siteId: string, payload: FormValues): Promise<string> {
  const { data, error } = await supabase.rpc('submit_form', { p_template_key: templateKey, p_site_id: siteId, p_payload: payload });
  if (error) throw error;
  if (!data) throw new Error('Submission was not confirmed. Check the list before retrying to avoid a duplicate.');
  return String(data);
}

export async function fetchFormSubmissions(siteId?: string): Promise<FormSubmission[]> {
  let query = supabase.from('form_submissions').select('id, template_key, site_id, submitted_by_name, payload, created_at').order('created_at', { ascending: false }).limit(200);
  if (siteId) query = query.eq('site_id', siteId);
  const { data, error } = await query;
  if (error) throw error;
  return (data ?? []) as FormSubmission[];
}
