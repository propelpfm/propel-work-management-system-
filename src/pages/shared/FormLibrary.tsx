import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Download, FileText, PenLine, Search } from 'lucide-react';
import { FORM_TEMPLATES, formUrl, type FormTemplate } from '../../lib/formTemplates';
import { FORM_SCHEMA_MAP } from '../../lib/formSchemas';
import { formDocument, downloadFormDocument, type FormValues } from '../../lib/formDocument';
import { fetchFormSubmissions, type FormSubmission } from '../../lib/formSubmissions';
import { useStore } from '../../store/useStore';
import { formatWATDateTime } from '../../utils/helpers';
import DocPreview from '../../components/shared/DocPreview';

const FORMAT_STYLE: Record<FormTemplate['format'], string> = {
  Word: 'bg-blue-50 text-blue-700',
  Excel: 'bg-emerald-50 text-emerald-700',
  PDF: 'bg-red-50 text-red-700',
};

export default function FormLibrary() {
  const navigate = useNavigate();
  const { currentUser, sites, activeSiteId } = useStore();
  const [query, setQuery] = useState('');
  const [submissions, setSubmissions] = useState<FormSubmission[]>([]);
  const [preview, setPreview] = useState<string | null>(null);
  const siteId = ['admin', 'supervisor', 'finance'].includes(currentUser?.role ?? '') ? undefined : (activeSiteId ?? currentUser?.siteId);

  useEffect(() => {
    let current = true;
    fetchFormSubmissions(siteId).then(rows => { if (current) setSubmissions(rows); }).catch(() => {});
    return () => { current = false; };
  }, [siteId]);

  const groups = useMemo(() => {
    const term = query.trim().toLowerCase();
    const matches = FORM_TEMPLATES.filter(item => !term || `${item.title} ${item.category}`.toLowerCase().includes(term));
    return Array.from(matches.reduce((map, item) => {
      const list = map.get(item.category) ?? [];
      list.push(item);
      return map.set(item.category, list);
    }, new Map<string, FormTemplate[]>()).entries());
  }, [query]);

  const submissionDoc = (sub: FormSubmission) => {
    const schema = FORM_SCHEMA_MAP.get(sub.template_key);
    return schema ? formDocument(schema, sub.payload as FormValues, { submittedBy: sub.submitted_by_name, submittedAt: sub.created_at }) : '';
  };

  return (
    <div className="space-y-6">
      <div className="dash-header">
        <div>
          <p className="text-white/50 text-xs font-bold uppercase tracking-widest mb-1">Company library</p>
          <h1 className="text-2xl font-black text-white tracking-tight">Forms &amp; templates</h1>
          <p className="text-white/60 text-sm mt-1 font-medium">Fill a form in-app to pre-fill your facility, date and name — or download the blank original.</p>
        </div>
      </div>

      <label className="relative block max-w-md">
        <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
        <input className="input pl-9" placeholder="Search forms…" value={query} onChange={event => setQuery(event.target.value)} />
      </label>

      {groups.length === 0 && <div className="card p-10 text-center text-slate-500">No forms match “{query}”.</div>}

      {groups.map(([category, items]) => (
        <section key={category} className="card overflow-hidden">
          <div className="p-4 border-b border-slate-100"><h2 className="font-black text-slate-900">{category}</h2></div>
          <div className="divide-y divide-slate-100">
            {items.map(item => (
              <div key={item.file} className="p-4 flex items-center gap-3 flex-wrap">
                <FileText size={18} className="text-brand-600 flex-shrink-0" />
                <div className="flex-1 min-w-0">
                  <p className="font-bold text-slate-800">{item.title}</p>
                  {(item.note || item.inAppNote) && <p className="text-xs text-slate-500 mt-0.5">{[item.note, item.inAppNote].filter(Boolean).join(' · ')}</p>}
                </div>
                <span className={`badge ${FORMAT_STYLE[item.format]}`}>{item.format}</span>
                {item.formKey && <button type="button" className="btn-primary text-xs py-1.5" onClick={() => navigate(`/forms/fill/${item.formKey}`)}><PenLine size={13} />Fill in</button>}
                <a href={formUrl(item)} download={item.file} className="btn-secondary text-xs py-1.5"><Download size={13} />Blank</a>
              </div>
            ))}
          </div>
        </section>
      ))}

      {submissions.length > 0 && (
        <section className="card overflow-hidden">
          <div className="p-4 border-b border-slate-100"><h2 className="font-black text-slate-900">Submitted forms</h2><p className="text-xs text-slate-500 mt-0.5">{siteId ? 'This facility' : 'All facilities'} · latest first</p></div>
          <div className="divide-y divide-slate-100">
            {submissions.map(sub => (
              <div key={sub.id} className="p-4 flex items-center gap-3 flex-wrap">
                <FileText size={16} className="text-slate-400 flex-shrink-0" />
                <div className="flex-1 min-w-0">
                  <p className="font-bold text-slate-800">{FORM_SCHEMA_MAP.get(sub.template_key)?.title ?? sub.template_key}</p>
                  <p className="text-xs text-slate-500">{sub.submitted_by_name} · {formatWATDateTime(sub.created_at)} · {sites.find(s => s.id === sub.site_id)?.name ?? sub.site_id}</p>
                </div>
                <button type="button" className="btn-secondary text-xs py-1.5" onClick={() => setPreview(submissionDoc(sub))}>Preview</button>
                <button type="button" className="btn-ghost text-xs py-1.5" onClick={() => downloadFormDocument(submissionDoc(sub), `${sub.template_key}-${sub.id.slice(0, 8)}`)}><Download size={13} /></button>
              </div>
            ))}
          </div>
        </section>
      )}
      {preview && <DocPreview html={preview} title="Submitted form" onClose={() => setPreview(null)} />}
    </div>
  );
}
