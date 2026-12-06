import { supabase } from './supabase';

export interface AssetDocument {
  id: string; asset_id: string; name: string; storage_path: string; mime_type: string; byte_size: number; created_by: string; created_at: string;
}

const MIME_TYPES: Record<string, string> = {
  pdf: 'application/pdf', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', csv: 'text/csv',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
};

export interface AssetUpload { assetId: string; path: string; file: File; contentType: string; uploaded: boolean; }

export function prepareAssetUpload(assetId: string, profileId: string, file: File): AssetUpload {
  const extension = file.name.split('.').pop()?.toLowerCase() ?? '';
  const contentType = MIME_TYPES[extension];
  if (!contentType || file.name.length > 255) throw new Error('Choose a PDF, PNG, JPEG, WebP, CSV, DOCX or XLSX document.');
  if (!file.size || file.size > 10 * 1024 * 1024) throw new Error('Documents must be between 1 byte and 10 MB.');
  if (file.type && file.type !== contentType && file.type !== 'application/octet-stream' && !(extension === 'csv' && file.type === 'application/vnd.ms-excel')) throw new Error('The file content type does not match its extension.');
  return { assetId, path: `${assetId}/${profileId}/${crypto.randomUUID()}.${extension}`, file, contentType, uploaded: false };
}

export async function uploadAssetDocument(attempt: AssetUpload): Promise<void> {
  if (!attempt.uploaded) {
    const { error } = await supabase.storage.from('asset-documents').upload(attempt.path, attempt.file, { contentType: attempt.contentType, upsert: false });
    if (error && String((error as { statusCode?: string }).statusCode) !== '409') throw error;
    attempt.uploaded = true;
  }
  const { data, error } = await supabase.rpc('register_asset_document', { p_asset_id: attempt.assetId, p_path: attempt.path, p_name: attempt.file.name });
  if (error) throw error;
  if (!(Array.isArray(data) ? data[0]?.id : data?.id)) throw new Error('Document registration was not confirmed. Retry with the selected file.');
}

export async function fetchAssetDocuments(assetId: string): Promise<AssetDocument[]> {
  const { data, error } = await supabase.from('asset_documents').select('*').eq('asset_id', assetId).order('created_at', { ascending: false });
  if (error) throw error;
  return data ?? [];
}

export async function assetDocumentDownload(document: AssetDocument): Promise<string> {
  const { data, error } = await supabase.storage.from('asset-documents').createSignedUrl(document.storage_path, 300, { download: document.name });
  if (error) throw error;
  return data.signedUrl;
}
