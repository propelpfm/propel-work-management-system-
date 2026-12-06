import type { IncidentSignature, IncidentSnapshot } from './incidentReports';
import { REPORT_LOGO } from '../pages/fm/report/logo';
import { formatWATDateTime } from '../utils/helpers';
import { DOC_CHROME_CSS, pageNumber, tocBlock } from './docChrome';

const esc = (value: unknown) => String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));
const signatureImage = (value: string) => /^data:image\/png;base64,iVBORw0KGgo[A-Za-z0-9+/]*={0,2}$/.test(value) && value.length <= 262144;
const safeLink = (value: unknown) => { try { const url = new URL(String(value)); return ['https:', 'http:'].includes(url.protocol) ? url.href : ''; } catch { return ''; } };
const IMAGE_NAME = /\.(png|jpe?g|gif|webp|heic|avif)$/i;

export function incidentDocument(snapshot: IncidentSnapshot, version: number | null, signatures: IncidentSignature[], versionId = '') {
  const incident = snapshot.incident;
  const field = (key: string) => esc(incident[key] || '—');
  const attachments = Array.isArray(incident.attachments) ? incident.attachments as { name: string; url: string }[] : [];
  const photos = attachments.filter(file => IMAGE_NAME.test(file.name) || IMAGE_NAME.test(String(file.url).split('?')[0]));
  const files = attachments.filter(file => !photos.includes(file));
  const section = (title: string, key: string) => `<h2>${title}</h2><p>${field(key)}</p>`;
  const occurred = formatWATDateTime(String(incident.occurred_at ?? incident.created_at ?? ''));
  const reporter = signatures.find(item => item.slot === 'reporter');
  return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Incident report ${field('id')}</title><style>
  @page{size:A4 portrait;margin:16mm}*{box-sizing:border-box}body{font:12px/1.5 Arial,sans-serif;color:#17222d;max-width:800px;margin:24px auto;padding:0 20px}header{display:flex;align-items:center;gap:20px;border-bottom:3px solid #447525;padding-bottom:14px}header img{width:130px;max-height:85px;object-fit:contain}header strong{font-size:16px}h1{font-size:22px;margin:18px 0 6px}h2{font-size:15px;margin-top:22px}p{white-space:pre-wrap;overflow-wrap:anywhere}table{border-collapse:collapse;width:100%}th,td{padding:8px;border:1px solid #d6ddd1;text-align:left;vertical-align:top;overflow-wrap:anywhere}th{width:30%;background:#f5f7f2}.signatures{display:grid;grid-template-columns:1fr 1fr;gap:20px}.signature{border:1px solid #d6ddd1;padding:14px;break-inside:avoid}.signature img{display:block;max-width:100%;height:90px;object-fit:contain}.status{padding:10px;background:#f5f7f2;font-weight:bold}.photos{display:grid;grid-template-columns:repeat(2,1fr);gap:14px}.photos figure{margin:0;break-inside:avoid}.photos img{width:100%;max-height:120mm;object-fit:contain;border:1px solid #d6ddd1}.photos figcaption{font-size:10px;color:#5a6a74;margin-top:4px}.reported-by img{display:block;max-width:220px;max-height:80px;object-fit:contain;margin:8px 0}footer{margin-top:24px;border-top:1px solid #d6ddd1;padding-top:10px;font-size:10px;overflow-wrap:anywhere}@media(max-width:500px){header{flex-wrap:wrap}.signatures,.photos{grid-template-columns:1fr}}@media print{body{margin:0;max-width:none;padding:0}tr,.signature,figure{break-inside:avoid}a{color:inherit}}${DOC_CHROME_CSS}
  </style></head><body><header><img src="${REPORT_LOGO}" alt="Propel"><div><strong>Propel Properties &amp; Facilities Services Ltd.</strong><br>Facilities Management</div></header>
  <h1>INCIDENT REPORT</h1><p class="status">${version === null ? 'DRAFT — not signed' : `Version ${version} · ${signatures.some(s => s.slot === 'supervisor') ? 'Supervisor co-signed' : 'Awaiting Supervisor co-signature'}`}</p>
  <p><strong>SITE LOCATION:</strong> ${esc(snapshot.site_name)}${snapshot.site_address ? `, ${esc(snapshot.site_address)}` : ''}</p>
  <table><tbody><tr><th>Details</th><td>${field('title')}</td></tr><tr><th>Date and time</th><td>${esc(occurred)}</td></tr><tr><th>Location</th><td>${field('location_detail')}</td></tr><tr><th>Category / severity</th><td>${field('category')} / ${field('severity')}</td></tr><tr><th>Status</th><td>${field('status')}</td></tr><tr><th>Report reference</th><td>INC-${field('id')}</td></tr><tr><th>Logged</th><td>${esc(formatWATDateTime(String(incident.created_at ?? '')))}</td></tr><tr><th>Report last updated</th><td>${esc(formatWATDateTime(String(incident.updated_at ?? '')))}</td></tr></tbody></table>
  ${tocBlock(['Details', 'Description of the Incident', 'Assessment of Damages', 'The Sequence of Events', 'Follow-Up Actions', 'Security Measures Taken', 'Picture Section', 'Reported By', 'Signatures'])}
  ${section('Description of the Incident', 'description')}
  ${section('Assessment of Damages', 'assessment')}
  ${section('The Sequence of Events', 'sequence_of_events')}
  ${section('Follow-Up Actions', 'resolution_notes')}${incident.resolved_at ? `<p>Resolved: ${esc(formatWATDateTime(String(incident.resolved_at)))}</p>` : ''}
  ${section('Security Measures Taken', 'security_measures')}
  <h2>Picture Section</h2>${photos.length ? `<div class="photos">${photos.map(file => { const src = safeLink(file.url); return `<figure>${src ? `<img src="${esc(src)}" alt="${esc(file.name)}">` : ''}<figcaption>${esc(file.name)}</figcaption></figure>`; }).join('')}</div>` : '<p>No photographs recorded.</p>'}${files.length ? `<p>Other attachments: ${files.map(file => { const href = safeLink(file.url); return href ? `<a href="${esc(href)}" target="_blank" rel="noopener noreferrer">${esc(file.name)}</a>` : esc(file.name); }).join(', ')}</p>` : ''}
  <div class="reported-by"><h2>Reported By</h2>${reporter && signatureImage(reporter.image_data) ? `<img src="${reporter.image_data}" alt="Reporter signature">` : ''}<p>${esc(snapshot.reporter_name)}<br>${reporter ? `Signed ${esc(formatWATDateTime(reporter.signed_at))}` : 'Signature pending'}</p></div>
  <h2>Signatures</h2><div class="signatures">${(['reporter', 'supervisor'] as const).map(slot => { const signature = signatures.find(item => item.slot === slot); return `<section class="signature"><strong>${slot === 'reporter' ? 'Prepared / submitted by' : 'Reviewed and co-signed by Supervisor'}</strong>${signature ? `${signatureImage(signature.image_data) ? `<img src="${signature.image_data}" alt="Signature">` : ''}<p>${esc(signature.signer_name)}<br>Role: ${esc(signature.signer_role.replaceAll('_', ' '))}<br>Signed: ${esc(formatWATDateTime(signature.signed_at))}<br>Method: ${esc(signature.method)}</p>` : '<p>Not signed</p>'}</section>`; }).join('')}</div>
  <footer>INC-${field('id')} · ${version === null ? 'Draft' : `Version ${version}`} · Version ID: ${esc(versionId || 'not issued')}<br>Electronic acknowledgements recorded in Propel. Signed versions and signer identities are retained; later incident changes require a new report version and fresh signatures.</footer>${pageNumber()}</body></html>`;
}

export function downloadIncidentDocument(html: string, incidentId: string, version: number | null) {
  const url = URL.createObjectURL(new Blob([html], { type: 'text/html;charset=utf-8' }));
  const link = document.createElement('a');
  link.href = url; link.download = `incident-${incidentId.replace(/[^a-z0-9_-]/gi, '_')}-${version === null ? 'draft' : `v${version}`}.html`;
  link.click(); setTimeout(() => URL.revokeObjectURL(url), 1000);
}
