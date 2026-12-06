import { REPORT_LOGO } from '../pages/fm/report/logo';
import { formatWATDateTime } from '../utils/helpers';
import type { FormSchema } from './formSchemas';
import { DOC_CHROME_CSS, pageNumber, tocBlock } from './docChrome';

const esc = (value: unknown) => String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));

export type ChecklistMark = 'yes' | 'no' | '';
export interface ChecklistEntry { mark: ChecklistMark; detail: string; }
export interface FormValues {
  meta: Record<string, string>;
  sections: Record<number, Record<string, string> | ChecklistEntry[] | Record<string, string>[]>;
}

const fieldValue = (type: string, value: string) => {
  if (type === 'checkbox') return value === 'yes' ? 'Yes ☒' : 'No ☐';
  if (type === 'date' && value) return esc(formatWATDateTime(`${value}T00:00:00`)).replace(/,.*$/, '');
  return esc(value) || '—';
};

export function formDocument(schema: FormSchema, values: FormValues, context: { submittedBy: string; submittedAt: string }): string {
  const metaRows = schema.meta.map(field => `<tr><th>${esc(field.label)}</th><td>${fieldValue(field.type, values.meta[field.key] ?? '')}</td></tr>`).join('');
  const body = schema.sections.map((section, index) => {
    const value = values.sections[index];
    if (section.kind === 'note') return `<h2>${esc(section.title)}</h2><p class="note">${esc(section.text)}</p>`;
    if (section.kind === 'fields') {
      const record = (value ?? {}) as Record<string, string>;
      const rows = section.fields.map(field => `<tr><th>${esc(field.label)}</th><td>${fieldValue(field.type, record[field.key] ?? '')}</td></tr>`).join('');
      return `<h2>${esc(section.title)}</h2><table>${rows}</table>`;
    }
    if (section.kind === 'checklist') {
      const entries = (value ?? []) as ChecklistEntry[];
      const detailLabel = section.style === 'initials' ? 'Initials' : section.style === 'reading' ? 'Reading' : 'Notes';
      const rows = section.items.map((item, i) => {
        const entry = entries[i] ?? { mark: '', detail: '' };
        const tick = (target: ChecklistMark) => entry.mark === target ? '☒' : '☐';
        return `<tr><td>${esc(item)}</td><td class="tick">${tick('yes')} Yes</td><td class="tick">${tick('no')} No</td><td>${esc(entry.detail)}</td></tr>`;
      }).join('');
      return `<h2>${esc(section.title)}</h2><table><tr class="hd"><th style="width:52%">Item</th><th colspan="2">Status</th><th>${detailLabel} / action required</th></tr>${rows}</table>`;
    }
    const rows = ((value ?? []) as Record<string, string>[]).filter(row => Object.values(row).some(cell => String(cell ?? '').trim() !== '' && cell !== 'no'));
    const head = `<tr class="hd">${section.columns.map(col => `<th>${esc(col.label)}</th>`).join('')}</tr>`;
    const bodyRows = rows.length ? rows.map(row => `<tr>${section.columns.map(col => `<td>${col.type === 'checkbox' ? (row[col.key] === 'yes' ? '✓' : '') : esc(row[col.key] ?? '')}</td>`).join('')}</tr>`).join('') : '<tr><td>—</td></tr>';
    return `<h2>${esc(section.title)}</h2><table>${head}${bodyRows}</table>`;
  }).join('');
  const signatures = schema.signatures.map(sig => `<div class="sig"><strong>${esc(sig.label)}</strong><p class="signame">${sig.prefill === 'user' ? esc(context.submittedBy) : '&nbsp;'}</p><p>Signature: ______________________&nbsp;&nbsp;Date: ____________</p></div>`).join('');
  return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(schema.title)}</title><style>
  @page{size:A4 portrait;margin:14mm}*{box-sizing:border-box}body{font:11.5px/1.45 Arial,sans-serif;color:#17222d;max-width:820px;margin:24px auto;padding:0 20px}header{display:flex;align-items:center;gap:18px;border-bottom:3px solid #447525;padding-bottom:12px}header img{width:120px;max-height:80px;object-fit:contain}header strong{font-size:15px}h1{font-size:20px;margin:16px 0 2px;text-align:center}.ref{text-align:center;font-size:10.5px;color:#5a6a74;letter-spacing:.08em;margin-bottom:10px}h2{font-size:13.5px;margin-top:18px;background:#eef2e8;padding:5px 8px}p.note{white-space:pre-wrap;color:#3d4a55}table{border-collapse:collapse;width:100%;margin-top:6px}th,td{padding:6px 8px;border:1px solid #9aa5ab;text-align:left;vertical-align:top;overflow-wrap:anywhere;white-space:pre-wrap}th{background:#f5f7f2;font-size:10.5px;letter-spacing:.02em;width:34%}tr.hd th{width:auto;text-align:left}.tick{width:64px;white-space:nowrap}.sig{margin-top:18px;break-inside:avoid}.signame{border-bottom:1px solid #17222d;min-height:18px;font-weight:600;margin:8px 0 4px}footer{margin-top:22px;border-top:1px solid #d6ddd1;padding-top:8px;font-size:9.5px;color:#5a6a74}@media print{body{margin:0;max-width:none;padding:0}tr,.sig{break-inside:avoid}}${DOC_CHROME_CSS}
  </style></head><body><header><img src="${REPORT_LOGO}" alt="Propel"><div><strong>Propel Properties &amp; Facilities Services Ltd.</strong><br>Facilities Management</div></header>
  <h1>${esc(schema.title.toUpperCase())}</h1><p class="ref">${esc(schema.ref ?? '')}</p>
  <table>${metaRows}<tr><th>Prepared by</th><td>${esc(context.submittedBy)} · ${esc(formatWATDateTime(context.submittedAt))}</td></tr></table>
  ${tocBlock(schema.sections.map(section => section.title).concat('Sign-off'))}
  ${body}
  <h2>Sign-off</h2>${signatures}
  <footer>Generated in Propel · ${esc(schema.title)}${schema.ref ? ` · ${esc(schema.ref)}` : ''} · ${esc(formatWATDateTime(context.submittedAt))}</footer>${pageNumber()}</body></html>`;
}

export function downloadFormDocument(html: string, name: string) {
  const url = URL.createObjectURL(new Blob([html], { type: 'text/html;charset=utf-8' }));
  const link = document.createElement('a');
  link.href = url; link.download = `${name.replace(/[^a-z0-9_-]/gi, '_')}.html`;
  link.click(); setTimeout(() => URL.revokeObjectURL(url), 1000);
}
