import { useMemo, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, Download, Loader2, Plus, Send, Trash2 } from 'lucide-react';
import { useStore } from '../../store/useStore';
import { FORM_SCHEMA_MAP, type FormField } from '../../lib/formSchemas';
import { formDocument, downloadFormDocument, type ChecklistEntry, type FormValues } from '../../lib/formDocument';
import { submitForm } from '../../lib/formSubmissions';
import { ppmToday } from '../../lib/ppmMonitoring';
import { ROLE_LABELS } from '../../utils/helpers';
import DocPreview from '../../components/shared/DocPreview';
import { SearchableSelect } from '../../components/shared/SearchableSelect';

const watTime = () => new Intl.DateTimeFormat('en-GB', { timeZone: 'Africa/Lagos', hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date());

export default function FormFill() {
  const { key } = useParams();
  const navigate = useNavigate();
  const { currentUser, sites, activeSiteId } = useStore();
  const schema = FORM_SCHEMA_MAP.get(key ?? '');
  const site = sites.find(item => item.id === (activeSiteId ?? currentUser?.siteId));
  const canSubmit = ['admin', 'supervisor', 'facility_manager', 'technician'].includes(currentUser?.role ?? '');

  const prefill = (field: FormField): string => {
    switch (field.prefill) {
      case 'site': return site?.name ?? '';
      case 'address': return site?.address ?? '';
      case 'date': return ppmToday();
      case 'time': return watTime();
      case 'user': return currentUser?.name ?? '';
      case 'role': return currentUser ? ROLE_LABELS[currentUser.role] : '';
      default: return '';
    }
  };

  const [meta, setMeta] = useState<Record<string, string>>(() => Object.fromEntries((schema?.meta ?? []).map(field => [field.key, prefill(field)])));
  const [sections, setSections] = useState<FormValues['sections']>(() => Object.fromEntries((schema?.sections ?? []).map((section, index) => {
    if (section.kind === 'fields') return [index, Object.fromEntries(section.fields.map(field => [field.key, field.type === 'checkbox' ? 'no' : prefill(field)]))];
    if (section.kind === 'checklist') return [index, section.items.map((): ChecklistEntry => ({ mark: '', detail: '' }))];
    if (section.kind === 'rows') return [index, Array.from({ length: section.minRows ?? 1 }, () => ({}))];
    return [index, {}];
  })));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [done, setDone] = useState<{ id: string; html: string } | null>(null);
  const [preview, setPreview] = useState<string | null>(null);

  const values = useMemo<FormValues>(() => ({ meta, sections }), [meta, sections]);
  const html = useMemo(() => schema ? formDocument(schema, values, { submittedBy: currentUser?.name ?? '', submittedAt: new Date().toISOString() }) : '', [schema, values, currentUser]);

  if (!schema) return <div className="card p-10 text-center text-slate-500">Unknown form.</div>;

  const setField = (index: number, fieldKey: string, value: string) =>
    setSections(current => ({ ...current, [index]: { ...(current[index] as Record<string, string>), [fieldKey]: value } }));
  const setMark = (index: number, itemIndex: number, mark: ChecklistEntry['mark']) =>
    setSections(current => ({ ...current, [index]: (current[index] as ChecklistEntry[]).map((entry, i) => i === itemIndex ? { ...entry, mark: entry.mark === mark ? '' : mark } : entry) }));
  const setDetail = (index: number, itemIndex: number, detail: string) =>
    setSections(current => ({ ...current, [index]: (current[index] as ChecklistEntry[]).map((entry, i) => i === itemIndex ? { ...entry, detail } : entry) }));
  const setCell = (index: number, rowIndex: number, colKey: string, value: string) =>
    setSections(current => ({ ...current, [index]: (current[index] as Record<string, string>[]).map((row, i) => i === rowIndex ? { ...row, [colKey]: value } : row) }));
  const addRow = (index: number) => setSections(current => ({ ...current, [index]: [...(current[index] as Record<string, string>[]), {}] }));
  const removeRow = (index: number, rowIndex: number) =>
    setSections(current => ({ ...current, [index]: (current[index] as Record<string, string>[]).filter((_, i) => i !== rowIndex) }));

  const fieldInput = (field: FormField, value: string, onChange: (next: string) => void) => {
    if (field.type === 'textarea') return <textarea className="input mt-1" rows={3} value={value} placeholder={field.placeholder} onChange={e => onChange(e.target.value)} />;
    if (field.type === 'select') return <SearchableSelect className="select mt-1" value={value} onChange={e => onChange(e.target.value)}><option value="">Select…</option>{(field.options ?? []).map(option => <option key={option} value={option}>{option}</option>)}</SearchableSelect>;
    if (field.type === 'checkbox') return <label className="mt-1 flex items-center gap-2 text-sm"><input type="checkbox" checked={value === 'yes'} onChange={e => onChange(e.target.checked ? 'yes' : 'no')} /> Yes</label>;
    return <input className="input mt-1" type={field.type === 'number' ? 'number' : field.type === 'date' ? 'date' : field.type === 'time' ? 'time' : 'text'} value={value} placeholder={field.placeholder} onChange={e => onChange(e.target.value)} />;
  };

  const missing = () => {
    const requiredMeta = schema.meta.filter(field => field.required && !(meta[field.key] ?? '').trim()).map(field => field.label);
    const requiredSections = schema.sections.flatMap((section, index) => section.kind === 'fields'
      ? section.fields.filter(field => field.required && (field.type === 'checkbox' ? (sections[index] as Record<string, string>)[field.key] !== 'yes' : !((sections[index] as Record<string, string>)[field.key] ?? '').trim())).map(field => `${section.title}: ${field.label}`)
      : []);
    return [...requiredMeta, ...requiredSections];
  };

  const submit = async () => {
    const missingFields = missing();
    if (missingFields.length) { setError(`Complete: ${missingFields.join(', ')}`); return; }
    if (!site) { setError('No facility is selected for this form.'); return; }
    setBusy(true); setError('');
    try {
      const id = await submitForm(schema.key, site.id, values);
      setDone({ id, html: formDocument(schema, values, { submittedBy: currentUser?.name ?? '', submittedAt: new Date().toISOString() }) });
    } catch (err) {
      setError((err as Error)?.message || 'Submission failed — your entries are retained for retry.');
    } finally { setBusy(false); }
  };

  return (
    <div className="space-y-6 max-w-4xl">
      <div className="flex items-center gap-3">
        <button onClick={() => navigate('/forms')} className="btn-icon" aria-label="Back to forms"><ArrowLeft size={16} /></button>
        <div>
          <h1 className="page-title">{schema.title}</h1>
          <p className="page-subtitle">{schema.ref ? `${schema.ref} · ` : ''}Digitised company form — saved to {site?.name ?? 'your facility'} and downloadable on the company layout.</p>
        </div>
      </div>

      <div className="card p-5">
        <h2 className="font-black text-slate-900 mb-3">Details</h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {schema.meta.map(field => (
            <label key={field.key} className="block text-sm font-semibold">{field.label}{field.required ? ' *' : ''}{fieldInput(field, meta[field.key] ?? '', next => setMeta(current => ({ ...current, [field.key]: next })))}</label>
          ))}
        </div>
      </div>

      {schema.sections.map((section, index) => (
        <div key={index} className="card p-5 space-y-3">
          <h2 className="font-black text-slate-900">{section.title}</h2>
          {section.kind === 'note' && <p className="text-sm text-slate-600 whitespace-pre-wrap">{section.text}</p>}
          {section.kind === 'fields' && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {section.fields.map(field => (
                <label key={field.key} className={`block text-sm font-semibold${field.type === 'textarea' ? ' sm:col-span-2' : ''}`}>{field.label}{field.required ? ' *' : ''}{fieldInput(field, ((sections[index] as Record<string, string>)?.[field.key]) ?? '', next => setField(index, field.key, next))}</label>
              ))}
            </div>
          )}
          {section.kind === 'checklist' && (
            <div className="tbl-wrap" tabIndex={0} role="region" aria-label={section.title}>
              <table className="w-full">
                <thead><tr className="border-b border-slate-100"><th className="table-header">Item</th><th className="table-header w-20">Yes</th><th className="table-header w-20">No</th><th className="table-header w-56">{section.style === 'initials' ? 'Initials' : section.style === 'reading' ? 'Reading' : 'Notes'}</th></tr></thead>
                <tbody>
                  {section.items.map((item, itemIndex) => {
                    const entry = ((sections[index] as ChecklistEntry[]) ?? [])[itemIndex] ?? { mark: '', detail: '' };
                    return (
                      <tr key={itemIndex} className="table-row">
                        <td className="table-cell text-sm">{item}</td>
                        <td className="table-cell"><input type="radio" name={`s${index}-i${itemIndex}`} aria-label={`Yes: ${item}`} checked={entry.mark === 'yes'} onChange={() => setMark(index, itemIndex, 'yes')} onClick={() => entry.mark === 'yes' && setMark(index, itemIndex, '')} /></td>
                        <td className="table-cell"><input type="radio" name={`s${index}-i${itemIndex}`} aria-label={`No: ${item}`} checked={entry.mark === 'no'} onChange={() => setMark(index, itemIndex, 'no')} onClick={() => entry.mark === 'no' && setMark(index, itemIndex, '')} /></td>
                        <td className="table-cell"><input className="input py-1 text-sm" value={entry.detail} onChange={e => setDetail(index, itemIndex, e.target.value)} /></td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
          {section.kind === 'rows' && (
            <div className="space-y-2">
              <div className="tbl-wrap" tabIndex={0} role="region" aria-label={section.title}>
                <table className="w-full">
                  <thead><tr className="border-b border-slate-100">{section.columns.map(col => <th key={col.key} className="table-header">{col.label}</th>)}<th className="table-header w-10"></th></tr></thead>
                  <tbody>
                    {((sections[index] as Record<string, string>[]) ?? []).map((row, rowIndex) => (
                      <tr key={rowIndex} className="table-row">
                        {section.columns.map(col => (
                          <td key={col.key} className="table-cell">
                            {col.type === 'checkbox'
                              ? <input type="checkbox" aria-label={col.label} checked={row[col.key] === 'yes'} onChange={e => setCell(index, rowIndex, col.key, e.target.checked ? 'yes' : 'no')} />
                              : <input className="input py-1 text-sm" type={col.type === 'number' ? 'number' : col.type === 'date' ? 'date' : 'text'} value={row[col.key] ?? ''} onChange={e => setCell(index, rowIndex, col.key, e.target.value)} />}
                          </td>
                        ))}
                        <td className="table-cell"><button type="button" className="btn-icon" aria-label="Remove row" onClick={() => removeRow(index, rowIndex)}><Trash2 size={13} /></button></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <button type="button" className="btn-ghost text-xs" onClick={() => addRow(index)}><Plus size={13} />Add row</button>
            </div>
          )}
        </div>
      ))}

      <div className="card p-5">
        <h2 className="font-black text-slate-900 mb-2">Sign-off</h2>
        <p className="text-sm text-slate-600">Signature blocks appear on the generated document: {schema.signatures.map(sig => sig.label).join(' · ')}</p>
      </div>

      {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
      <div className="flex flex-wrap gap-2">
        <button type="button" className="btn-primary" disabled={busy || !canSubmit || Boolean(done)} onClick={() => void submit()}>{busy ? <Loader2 size={15} className="animate-spin" /> : <Send size={14} />}Submit form</button>
        <button type="button" className="btn-secondary" onClick={() => setPreview(done?.html ?? html)}>Preview document</button>
        <button type="button" className="btn-secondary" onClick={() => downloadFormDocument(done?.html ?? html, `${schema.key}-${ppmToday()}`)}><Download size={14} />Download</button>
      </div>
      {!canSubmit && <p className="text-xs text-slate-500">Your role can preview the document but cannot submit it to a facility.</p>}
      {done && <p role="status" className="text-sm text-emerald-700">Saved to the facility records — submission {done.id.slice(0, 8)}. The download above contains the submitted copy.</p>}
      {preview && <DocPreview html={preview} title={schema.title} onClose={() => setPreview(null)} />}
    </div>
  );
}
