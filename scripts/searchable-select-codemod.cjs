const fs = require('fs'), path = require('path');
function walk(d, out = []) { for (const f of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, f.name); if (f.isDirectory()) walk(p, out); else if (f.name.endsWith('.tsx')) out.push(p); } return out; }
const files = walk('src').filter(f => !f.endsWith('SearchableSelect.tsx'));
let touched = 0; const list = [];
for (const f of files) {
  let s = fs.readFileSync(f, 'utf8');
  if (!/<select[\s>]/.test(s)) continue;
  const before = s;
  s = s.replace(/<select([\s>])/g, '<SearchableSelect$1').replace(/<\/select>/g, '</SearchableSelect>');
  if (s === before) continue;
  if (!s.includes("from '") || !s.includes('SearchableSelect } from')) {
    const lines = s.split('\n'); let last = -1;
    for (let i = 0; i < lines.length; i++) {
      if (/^import .*from .*;/.test(lines[i])) last = i;
      else if (last >= 0 && lines[i].trim() && !/^import/.test(lines[i])) break;
    }
    if (last < 0) { console.log('NO IMPORT SITE:', f); continue; }
    const rel = path.relative(path.dirname(f), 'src/components/shared/SearchableSelect').replace(/\\/g, '/');
    lines.splice(last + 1, 0, `import { SearchableSelect } from '${rel.startsWith('.') ? rel : './' + rel}';`);
    s = lines.join('\n');
  }
  fs.writeFileSync(f, s); touched++; list.push(f);
}
console.log('touched', touched); list.forEach(f => console.log(' ', f));
