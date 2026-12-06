// Shared print chrome for generated letterheaded documents: a contents page
// and a fixed footer that prints "Page N" on every sheet (CSS page counter).

const esc = (value: unknown) => String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));

export const DOC_CHROME_CSS = `
.toc{break-after:page;border:1px solid #d6ddd1;padding:16px 20px;margin-top:18px}
.toc h2{margin:0 0 10px;background:none;padding:0}
.toc ol{margin:0;padding-left:22px}
.toc li{padding:3px 0}
.doc-pageno{display:none}
@media print{.doc-pageno{display:block;position:fixed;bottom:0;left:0;right:0;text-align:center;font-size:9px;color:#5a6a74}}
.doc-pageno .n::after{content:counter(page)}`;

export function tocBlock(items: string[]): string {
  return `<nav class="toc" aria-label="Contents"><h2>CONTENTS</h2><ol>${items.map(item => `<li>${esc(item)}</li>`).join('')}</ol></nav>`;
}

export function pageNumber(): string {
  return '<div class="doc-pageno">Page <span class="n"></span></div>';
}
