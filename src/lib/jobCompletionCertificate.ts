import { REPORT_LOGO } from '../pages/fm/report/logo';
import { formatWATDateTime } from '../utils/helpers';
import { DOC_CHROME_CSS, pageNumber, tocBlock } from './docChrome';

const esc = (value: unknown) => String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));

export interface JobCompletionCertificateInput {
  reference: string;
  task: string;
  siteName: string;
  siteAddress: string;
  jobLocation: string;
  workUndertaken: string;
  startedAt: string;
  finishedAt: string;
  contractorName: string;
  contractorRole?: string;
  fmName?: string;
}

/** Letterheaded certificate matching the company "Certificate of Job Completion" (PRP/CJC/ADN) template. */
export function jobCompletionCertificate(input: JobCompletionCertificateInput): string {
  const row = (label: string, value: string, minHeight = 0) =>
    `<tr><th>${label}</th><td${minHeight ? ` style="min-height:${minHeight}px"` : ''}>${esc(value) || '&nbsp;'}</td></tr>`;
  const signLine = (label: string, name = '') =>
    `<div class="sign-line"><span class="sign-label">${label}</span><span class="sign-fill">${esc(name)}</span></div>`;
  const metaLine = (label: string, value: string, width = '') =>
    `<div class="sign-line"><span class="sign-label">${label}</span><span class="sign-fill"${width ? ` style="max-width:${width}"` : ''}>${esc(value)}</span></div>`;
  const signedDate = formatWATDateTime(input.finishedAt);
  return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Certificate of job completion ${esc(input.reference)}</title><style>
  @page{size:A4 portrait;margin:16mm}*{box-sizing:border-box}body{font:12px/1.5 Arial,sans-serif;color:#17222d;max-width:800px;margin:24px auto;padding:0 20px}header{display:flex;align-items:center;justify-content:space-between;gap:20px;border-bottom:3px solid #447525;padding-bottom:14px}header img{width:130px;max-height:85px;object-fit:contain}h1{font-size:20px;margin:18px 0 4px;text-align:center}.ref{text-align:center;font-size:11px;color:#5a6a74;letter-spacing:.08em}table{border-collapse:collapse;width:100%;margin-top:16px}th,td{padding:9px 10px;border:1px solid #9aa5ab;text-align:left;vertical-align:top;overflow-wrap:anywhere;white-space:pre-wrap}th{width:34%;background:#f5f7f2;font-size:11px;letter-spacing:.03em}h2{font-size:14px;margin-top:22px}.sign-line{display:flex;gap:10px;align-items:baseline;margin-top:14px}.sign-label{white-space:nowrap}.sign-fill{flex:1;border-bottom:1px solid #17222d;min-height:16px;font-weight:600}footer{margin-top:24px;border-top:1px solid #d6ddd1;padding-top:10px;font-size:10px;color:#5a6a74}@media print{body{margin:0;max-width:none;padding:0}tr{break-inside:avoid}}${DOC_CHROME_CSS}
  </style></head><body><header><img src="${REPORT_LOGO}" alt="Propel"><div><strong>Propel Properties &amp; Facilities Services Ltd.</strong><br>Facilities Management</div></header>
  <h1>CERTIFICATE OF JOB COMPLETION</h1><p class="ref">PRP/CJC/ADN &nbsp;·&nbsp; ${esc(input.reference)} &nbsp;·&nbsp; LOCATION: ${esc(input.siteName)}</p>
  <table><tbody>
    ${row('PROJECT / TASK', input.task)}
    ${row('DATE ISSUED', formatWATDateTime(input.finishedAt))}
    ${row('LOCATION OF THE JOB DONE', [input.jobLocation, input.siteAddress].filter(Boolean).join(', '))}
    ${row('WORK UNDERTAKEN', input.workUndertaken, 90)}
    ${row('DATE &amp; TIME STARTED', formatWATDateTime(input.startedAt))}
    ${row('DATE &amp; TIME FINISHED', formatWATDateTime(input.finishedAt))}
  </tbody></table>
  ${tocBlock(['Certificate details', 'Work signed off as completed', "FM's comment and sign-off"])}
  <h2>WORK SIGNED OFF AS COMPLETED</h2>
  ${signLine('Authorizing Name &amp; Signature (Contractor)', input.contractorName)}
  <div class="sign-line"><span class="sign-label">Position</span><span class="sign-fill">${esc(input.contractorRole ?? '')}</span><span class="sign-label">Date:</span><span class="sign-fill" style="max-width:140px">${esc(signedDate)}</span></div>
  ${signLine('Authorizing Name &amp; Signature (Client Rep)')}
  ${metaLine('Position', '')}
  <div class="sign-line"><span class="sign-label">Date:</span><span class="sign-fill" style="max-width:140px"></span></div>
  <h2>FM'S COMMENT</h2><div class="sign-line"><span class="sign-fill" style="min-height:44px"></span></div>
  ${signLine("FM'S Name &amp; Signature", input.fmName ?? '')}
  ${metaLine('Date:', signedDate, '180px')}
  <footer>${esc(input.reference)} · Generated in Propel. Signature blocks are completed by hand on the printed certificate.</footer>${pageNumber()}</body></html>`;
}

export function downloadJobCompletionCertificate(html: string, reference: string) {
  const url = URL.createObjectURL(new Blob([html], { type: 'text/html;charset=utf-8' }));
  const link = document.createElement('a');
  link.href = url; link.download = `job-completion-${reference.replace(/[^a-z0-9_-]/gi, '_')}.html`;
  link.click(); setTimeout(() => URL.revokeObjectURL(url), 1000);
}
