import { supabase } from './supabase';

export interface IncidentSignature {
  id: string; version_id: string; slot: 'reporter' | 'supervisor'; signer_id: string; signer_name: string; signer_role: string;
  method: 'drawn' | 'uploaded'; image_data: string; signed_at: string;
}
export interface IncidentSnapshot {
  incident: Record<string, unknown>; site_name: string; site_address: string; reporter_name: string;
}
export interface IncidentReportVersion {
  id: string; incident_id: string; version: number; payload: IncidentSnapshot; created_at: string; signatures: IncidentSignature[];
}
export interface IncidentReportContext { source: Record<string, unknown>; versions: IncidentReportVersion[]; }

export async function fetchIncidentReportContext(incidentId: string): Promise<IncidentReportContext> {
  const [incident, versions] = await Promise.all([
    supabase.from('incidents').select('*').eq('id', incidentId).single(),
    supabase.from('incident_report_versions').select('*, incident_report_signatures(*)').eq('incident_id', incidentId).order('version', { ascending: false }),
  ]);
  if (incident.error) throw incident.error;
  if (versions.error) throw versions.error;
  return { source: incident.data, versions: (versions.data ?? []).map(row => ({ ...row, signatures: row.incident_report_signatures ?? [] })) as IncidentReportVersion[] };
}

export async function signIncidentReport(incidentId: string, slot: IncidentSignature['slot'], method: IncidentSignature['method'], image: string, expectedUpdatedAt: string, versionId: string | null) {
  const { data, error } = await supabase.rpc('sign_incident_report', {
    p_incident_id: incidentId, p_slot: slot, p_method: method, p_image_data: image,
    p_expected_updated_at: expectedUpdatedAt, p_expected_version_id: versionId,
  });
  if (error) throw error;
  if (!data) throw new Error('Signing was not confirmed. Refresh to check the report before retrying.');
  return String(data);
}
