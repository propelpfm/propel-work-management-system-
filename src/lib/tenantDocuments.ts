import { supabase } from './supabase';
import { compressImage } from '../utils/imageCompression';

export interface TenantDocument {
  id: string; tenant_id: string; site_id: string; name: string; storage_path: string; mime_type: string; byte_size: number; created_at: string;
}

const IMAGE_TYPES = new Set(['png', 'jpg', 'jpeg', 'webp']);
const MIME_TYPES: Record<string, string> = { pdf: 'application/pdf', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp' };

/** Accepts PDF or images. Images are re-encoded as compressed JPEG before upload
 *  (≤ ~400 KB target) so agreements stay small in storage. PDFs cannot be
 *  compressed client-side, so they are stored as-is with a 10 MB input cap. */
export async function uploadTenantDocument(tenantId: string, siteId: string, userId: string | undefined, file: File): Promise<TenantDocument> {
  const extension = file.name.split('.').pop()?.toLowerCase() ?? '';
  if (!MIME_TYPES[extension] || file.name.length > 255) throw new Error('Choose a PDF, PNG, JPEG or WebP document.');
  if (!file.size || file.size > 10 * 1024 * 1024) throw new Error('Documents must be between 1 byte and 10 MB.');

  let payload: Blob | File = file;
  let mimeType = MIME_TYPES[extension];
  let outExtension = extension;
  if (IMAGE_TYPES.has(extension)) {
    const compressed = await compressImage(file, { maxSizeKB: 400, format: 'jpeg' });
    payload = compressed.file;
    mimeType = 'image/jpeg';
    outExtension = 'jpeg';
  }
  if (payload.size > 5 * 1024 * 1024) throw new Error('The compressed document exceeds 5 MB — scan or export it at a lower resolution.');

  const path = `${siteId}/${tenantId}/${crypto.randomUUID()}.${outExtension}`;
  const { error: uploadError } = await supabase.storage.from('tenant-documents').upload(path, payload, { contentType: mimeType, upsert: false });
  if (uploadError && String((uploadError as { statusCode?: string }).statusCode) !== '409') throw uploadError;

  const { data, error } = await supabase.from('tenant_documents').insert({
    tenant_id: tenantId, site_id: siteId, name: file.name, storage_path: path, mime_type: mimeType, byte_size: payload.size, created_by: userId ?? null,
  }).select('*').single();
  if (error) { await supabase.storage.from('tenant-documents').remove([path]); throw error; }
  return data as TenantDocument;
}

export async function fetchTenantDocuments(siteId: string): Promise<TenantDocument[]> {
  const { data, error } = await supabase.from('tenant_documents').select('*').eq('site_id', siteId).order('created_at', { ascending: false });
  if (error) throw error;
  return data ?? [];
}

export async function tenantDocumentDownload(document: TenantDocument): Promise<string> {
  const { data, error } = await supabase.storage.from('tenant-documents').createSignedUrl(document.storage_path, 300, { download: document.name });
  if (error) throw error;
  return data.signedUrl;
}
