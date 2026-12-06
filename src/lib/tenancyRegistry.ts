import { supabase } from './supabase';

export interface PropertyUnit {
  id: string; site_id: string; label: string; unit_type: string; floor: string; wing: string; area_sqm: number; occupant_label: string; market_rent: number;
  current_tenant_id: string | null; change_note: string; revision: number; created_at: string; updated_at: string;
}
export interface UnitInput {
  id: string; site_id: string; label: string; unit_type: string; floor: string; wing: string; area_sqm: number; occupant_label: string; market_rent: number; current_tenant_id: string | null; change_note: string;
}
export interface TenancyActivity {
  id: string; site_id: string; entity_type: 'unit' | 'tenant'; entity_id: string; action: 'created' | 'updated' | 'deleted' | 'note';
  actor_name: string; actor_role: string; before_data: Record<string, unknown> | null; after_data: Record<string, unknown> | null; note: string; created_at: string;
}
const unitRow = (row: PropertyUnit): PropertyUnit => ({ ...row, wing: row.wing ?? '', occupant_label: row.occupant_label ?? '', market_rent: Number(row.market_rent), area_sqm: Number(row.area_sqm ?? 0), revision: Number(row.revision) });

export async function fetchPropertyUnits(siteId?: string): Promise<PropertyUnit[]> {
  let query = supabase.from('property_units').select('*').order('label');
  if (siteId) query = query.eq('site_id', siteId);
  const { data, error } = await query;
  if (error) throw error;
  return (data ?? []).map(unitRow);
}

export async function savePropertyUnit(input: UnitInput, revision: number | null): Promise<PropertyUnit> {
  const payload = { ...input, label: input.label.trim(), unit_type: input.unit_type.trim(), floor: input.floor.trim(), wing: input.wing.trim(), occupant_label: input.occupant_label.trim(), change_note: input.change_note.trim() };
  if (!Number.isFinite(payload.area_sqm) || payload.area_sqm < 0) throw new Error('Enter a non-negative lettable area in square metres.');
  if (!payload.label || !payload.unit_type || !Number.isFinite(payload.market_rent) || payload.market_rent < 0) throw new Error('Enter a unit label, type and non-negative monthly market rent.');
  const query = revision === null ? supabase.from('property_units').insert(payload) : supabase.from('property_units').update(payload).eq('id', payload.id).eq('revision', revision);
  const { data, error } = await query.select('*').maybeSingle();
  if (!error && data) return unitRow(data);
  if (!error || error.code === '23505') {
    const existing = await supabase.from('property_units').select('*').eq('id', payload.id).maybeSingle();
    if (!existing.error && existing.data && Object.entries(payload).every(([key, value]) => key === 'market_rent' ? Number(existing.data[key]) === value : existing.data[key] === value)) return unitRow(existing.data);
    throw new Error(error?.code === '23505' ? 'A unit with this label already exists in this facility.' : 'This unit changed or your access was removed. Refresh and reopen it before saving.');
  }
  throw error;
}

export async function fetchTenancyActivity(type: 'unit' | 'tenant', id: string, before?: TenancyActivity): Promise<{ rows: TenancyActivity[]; more: boolean }> {
  const { data, error } = await supabase.rpc('fetch_tenancy_activity', { p_entity_type: type, p_entity_id: id, p_before_at: before?.created_at ?? null, p_before_id: before?.id ?? null });
  if (error) throw error;
  const rows = (data ?? []) as TenancyActivity[];
  return { rows: rows.slice(0, 50), more: rows.length > 50 };
}

export async function addTenancyNote(type: 'unit' | 'tenant', id: string, note: string, noteId: string) {
  const { data, error } = await supabase.rpc('add_tenancy_note', { p_entity_type: type, p_entity_id: id, p_note: note.trim(), p_note_id: noteId });
  if (error) throw error;
  if (!data) throw new Error('The note was not confirmed. Retry without changing its text.');
}

const FIELD_LABELS: Record<string, string> = {
  label: 'Unit', unit_type: 'Unit type', floor: 'Floor', wing: 'Wing', area_sqm: 'Area (m²)', occupant_label: 'Occupant', market_rent: 'Monthly market rent (NGN)', current_tenant_id: 'Current tenant ID', tenant_name: 'Tenant name', change_note: 'Change reason',
  name: 'Tenant name', unit: 'Billing unit', units: 'Billing units', email: 'Email', emails: 'Additional emails', phone: 'Phone', monthly_rent: 'Agreed monthly rent (NGN)',
  service_charge: 'Service charge (NGN)', service_charge_billing: 'Service-charge billing', service_charge_invoice_date: 'Service-charge invoice date', lease_expiry: 'Lease expiry', last_payment_date: 'Last payment date', next_rent_date: 'Next rent due', status: 'Payment status',
};
export function tenancyChanges(event: TenancyActivity) {
  const before = event.before_data ?? {}, after = event.after_data ?? {};
  return Object.entries(FIELD_LABELS).filter(([key]) => (key in before || key in after) && JSON.stringify(before[key] ?? null) !== JSON.stringify(after[key] ?? null)).map(([key, label]) => ({ label, before: before[key], after: after[key] }));
}
export function historyValue(value: unknown) {
  if (value === null || value === undefined || value === '') return 'Not recorded';
  if (Array.isArray(value)) return value.map(item => typeof item === 'object' ? JSON.stringify(item) : String(item)).join('; ');
  return String(value);
}
