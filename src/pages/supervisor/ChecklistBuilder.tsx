import { useMemo, useState, type FormEvent } from 'react';
import { ClipboardCheck, Lock, Plus, Save, ToggleLeft, Trash2 } from 'lucide-react';
import { useStore } from '../../store/useStore';
import { scheduleLabel } from '../../lib/checklists';
import { getUserSiteIds } from '../../utils/helpers';
import type { ChecklistTemplate, ChecklistTemplateZone, ChecklistTemplateItem } from '../../types';
import { SearchableSelect } from '../../components/shared/SearchableSelect';

const DEFAULT_ZONES: ChecklistTemplateZone[] = [
  { id: 'perimeter', name: 'Perimeter & access', icon: 'door', active: true, locked: true, items: [{ id: 'gate', name: 'Main gate and barrier', type: 'passfail', role: 'fm', locked: true }, { id: 'lights', name: 'External lighting', type: 'rating', role: 'fm', locked: true }] },
  { id: 'power', name: 'Power', icon: 'zap', active: true, locked: false, items: [{ id: 'genset', name: 'Generator status / diesel level', type: 'passfail', role: 'tech', locked: false }] },
  { id: 'water', name: 'Water systems', icon: 'droplet', active: true, locked: false, items: [] },
];
const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

export default function ChecklistBuilder() {
  const { currentUser, users, sites, checklistTemplates, activeSiteId } = useStore();
  const isFM = currentUser?.role === 'facility_manager';
  const fmSiteId = activeSiteId ?? currentUser?.siteId ?? '';
  const [pick, setPick] = useState<{ siteId: string; templateId: string; key: string } | null>(null);
  const validPick = pick && (!isFM || pick.siteId === fmSiteId) ? pick : null;
  const siteId = isFM ? fmSiteId : (validPick?.siteId ?? '');
  const siteTemplates = useMemo(() => checklistTemplates.filter(t => t.siteId === siteId), [checklistTemplates, siteId]);
  const templateId = validPick?.templateId ?? siteTemplates[0]?.id ?? 'new';
  const formKey = validPick?.key ?? `${siteId}:${templateId}`;
  const selectedTemplate = siteTemplates.find(t => t.id === templateId);
  const selectSite = (id: string) => {
    const first = checklistTemplates.find(t => t.siteId === id)?.id ?? 'new';
    setPick({ siteId: id, templateId: first, key: `${id}:${first}` });
  };
  const selectTemplate = (id: string) => setPick({ siteId, templateId: id, key: `${siteId}:${id}` });
  const authorised = currentUser?.active !== false && (isFM ? getUserSiteIds(currentUser, users).includes(siteId) : ['supervisor', 'admin', 'ict_admin'].includes(currentUser?.role ?? ''));
  if (!authorised) return <div className="card p-5">You do not have permission to manage checklist templates for this facility.</div>;
  return (
    <div className="space-y-6">
      <div className="dash-header"><div><p className="text-white/50 text-xs font-bold uppercase tracking-widest mb-1">Operations</p><h1 className="text-2xl font-black text-white tracking-tight">Checklist builder</h1><p className="text-white/60 text-sm mt-1">Configure zones, sub-zones, response types and staff assignments.</p></div></div>
      <div className="card p-5 grid grid-cols-1 md:grid-cols-2 gap-4">
        <div className="form-group"><label className="label">Facility</label>{isFM ? <input className="input" value={sites.find(s => s.id === siteId)?.name ?? 'Your facility'} disabled /> : <SearchableSelect className="select" aria-label="Facility" value={siteId} onChange={e => selectSite(e.target.value)} required><option value="">Select site</option>{sites.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}</SearchableSelect>}</div>
        <div className="form-group"><label className="label">Template</label><SearchableSelect className="select" aria-label="Template" value={templateId} onChange={e => selectTemplate(e.target.value)} disabled={!siteId}>{siteTemplates.map(t => <option key={t.id} value={t.id}>{t.title} — {scheduleLabel(t)}</option>)}{templateId !== 'new' && !selectedTemplate && <option value={templateId}>Saved template</option>}<option value="new">New template</option></SearchableSelect></div>
      </div>
      {siteId && <TemplateForm key={formKey} siteId={siteId} templateId={templateId} template={selectedTemplate} onCreated={id => setPick({ siteId, templateId: id, key: formKey })} />}
    </div>
  );
}

function TemplateForm({ siteId, templateId, template, onCreated }: { siteId: string; templateId: string; template?: ChecklistTemplate; onCreated: (id: string) => void }) {
  const { createChecklistTemplate, updateChecklistTemplate } = useStore();
  const [title, setTitle] = useState(template?.title ?? 'Daily walk');
  const [frequency, setFrequency] = useState<ChecklistTemplate['frequency']>(template?.frequency ?? 'daily');
  const [daysOfWeek, setDaysOfWeek] = useState<number[]>(template?.daysOfWeek ?? []);
  const [zones, setZones] = useState<ChecklistTemplateZone[]>(template?.zones ?? DEFAULT_ZONES);
  const [newZone, setNewZone] = useState('');
  const [draftItems, setDraftItems] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [saved, setSaved] = useState(false);
  const [zoneRemovalPending, setZoneRemovalPending] = useState(false);
  const changeZones = (change: (current: ChecklistTemplateZone[]) => ChecklistTemplateZone[]) => { setSaved(false); setZones(change); };
  const updateZone = (zoneId: string, patch: Partial<ChecklistTemplateZone>) => changeZones(current => current.map(zone => zone.id === zoneId ? { ...zone, ...patch } : zone));
  const updateItem = (zoneId: string, itemId: string, patch: Partial<ChecklistTemplateItem>) => changeZones(current => current.map(zone => zone.id === zoneId ? { ...zone, items: zone.items.map(item => item.id === itemId ? { ...item, ...patch } : item) } : zone));
  const removeZone = (zoneId: string) => {
    const zone = zones.find(zone => zone.id === zoneId);
    if (saving || !zone || !window.confirm(`Delete zone "${zone.name.trim() || 'Unnamed zone'}" and its ${zone.items.length} checklist item(s) from this template?\n\nThis removes them from future checklists only. Existing inspections and recorded answers will be retained. Unsaved entries in this zone will be discarded.\n\nClick Save template to apply this removal.${zones.length === 1 ? '\n\nThis is the last zone. Saving an empty template stops new checklist generation until you add a zone with items.' : ''}`)) return;
    changeZones(current => current.filter(zone => zone.id !== zoneId));
    setDraftItems(current => Object.fromEntries(Object.entries(current).filter(([id]) => id !== zoneId)));
    setError(''); setZoneRemovalPending(true);
  };
  const addZone = () => {
    const name = newZone.trim();
    if (!name) { setError('Enter a zone name.'); return; }
    if (zones.some(zone => zone.name.trim().toLowerCase() === name.toLowerCase())) { setError('A zone with this name already exists.'); return; }
    changeZones(current => [...current, { id: crypto.randomUUID(), name, active: true, items: [] }]);
    setNewZone(''); setError('');
  };
  const addItem = (zoneId: string, item: Omit<ChecklistTemplateItem, 'id'>) => {
    const zone = zones.find(zone => zone.id === zoneId);
    if (zone?.items.some(existing => existing.name.trim().toLowerCase() === item.name.trim().toLowerCase())) { setError('This zone already has a sub-zone/item with that name.'); return false; }
    changeZones(current => current.map(zone => zone.id === zoneId ? { ...zone, items: [...zone.items, { ...item, id: crypto.randomUUID(), name: item.name.trim() }] } : zone));
    setError(''); return true;
  };
  const save = async (event: FormEvent) => {
    event.preventDefault();
    if (saving || !siteId) return;
    setError(''); setSaved(false);
    if (newZone.trim() || Object.values(draftItems).some(name => name.trim())) { setError('Use Add zone or Add sub-zone / item for the pending entries before saving, or clear their name fields.'); return; }
    const cleanZones = zones.map(zone => ({ ...zone, name: zone.name.trim(), active: zone.active ?? true, items: zone.items.map(item => ({ ...item, name: item.name.trim(), unit: item.type === 'numeric' ? item.unit?.trim() || undefined : undefined })) }));
    if (!title.trim() || cleanZones.some(zone => !zone.name || zone.items.some(item => !item.name))) { setError('Template, zone and sub-zone names cannot be blank.'); return; }
    if (new Set(cleanZones.map(zone => zone.name.toLowerCase())).size !== cleanZones.length || cleanZones.some(zone => new Set(zone.items.map(item => item.name.toLowerCase())).size !== zone.items.length)) { setError('Use unique zone names and unique sub-zone/item names within each zone.'); return; }
    const payload = { siteId, title: title.trim(), frequency, daysOfWeek: frequency === 'daily' ? daysOfWeek : [], zones: cleanZones };
    setSaving(true);
    try {
      if (templateId !== 'new') await updateChecklistTemplate(templateId, payload);
      else { const id = crypto.randomUUID(); await createChecklistTemplate({ ...payload, id }); onCreated(id); }
      setTitle(payload.title); setZones(cleanZones); setSaved(true); setZoneRemovalPending(false);
    } catch (error) {
      setError(error instanceof Error ? error.message : 'Unable to save the checklist template. Please try again.');
    } finally { setSaving(false); }
  };
  const saveButton = <button type="submit" className="btn-primary" disabled={saving}><Save size={14} />{saving ? 'Saving…' : templateId === 'new' ? 'Create template' : 'Save template'}</button>;
  return (
    <form onSubmit={save} onChange={() => setSaved(false)} className="space-y-4">
      {error && <p role="alert" className="text-sm font-semibold text-red-600">{error}</p>}
      {saved && <p role="status" className="text-sm font-semibold text-emerald-700">Template saved. Existing inspections and recorded answers were not changed.</p>}
      {zoneRemovalPending && <p className="text-sm font-semibold text-amber-700">Zone removals are pending. Save the template to apply them. Existing inspections will not be changed.</p>}
      <fieldset disabled={saving} className="min-w-0 space-y-4 border-0 p-0 m-0">
        <div className="card p-5 space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="form-group"><label className="label" htmlFor="checklist-title">Template name</label><input id="checklist-title" className="input" value={title} onChange={e => setTitle(e.target.value)} required /></div>
            <div className="form-group"><label className="label" htmlFor="checklist-frequency">Frequency</label><SearchableSelect id="checklist-frequency" className="select" value={frequency} onChange={e => setFrequency(e.target.value as ChecklistTemplate['frequency'])}><option value="daily">Daily</option><option value="weekly">Weekly</option><option value="monthly">Monthly</option></SearchableSelect></div>
          </div>
          {frequency === 'daily' && <div className="form-group"><label className="label">Days of the week</label><div className="flex flex-wrap gap-2">{WEEKDAYS.map((label, day) => <button key={label} type="button" aria-pressed={daysOfWeek.includes(day)} onClick={() => { setSaved(false); setDaysOfWeek(current => current.includes(day) ? current.filter(d => d !== day) : [...current, day].sort((a, b) => a - b)); }} className={`px-3 py-1.5 rounded-lg border text-xs font-semibold ${daysOfWeek.includes(day) ? 'bg-brand-50 border-brand-300 text-brand-700' : 'bg-white border-slate-200 text-slate-500 hover:border-slate-300'}`}>{label}</button>)}</div><p className="text-xs text-slate-500 mt-1">{daysOfWeek.length === 0 ? 'No days selected — runs every day.' : 'Only generated on the selected days.'}</p></div>}
          <p className="text-xs text-slate-500">Changes apply to newly generated checklists. Existing inspections, including today's generated checklist, keep their original zones, items and answers.</p>
          {saveButton}
        </div>
        <div className="card p-5 space-y-4">
          <h2 className="font-black text-slate-900 flex items-center gap-2"><ClipboardCheck size={16} className="text-brand-600" />Zones and sub-zones</h2>
          <div className="flex flex-wrap items-end gap-2"><div className="form-group flex-1 min-w-0"><label className="label" htmlFor="new-zone-name">New zone name</label><input id="new-zone-name" className="input" value={newZone} onChange={e => setNewZone(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); addZone(); } }} placeholder="e.g. Reception or Server room" /></div><button type="button" className="btn-primary" onClick={addZone}><Plus size={14} />Add zone</button></div>
          <p className="text-xs text-slate-500">Edit zones and their sub-zones/items, then save the template. Any zone, including a predefined zone, can be deleted with confirmation. Its items are removed from future checklists only; existing inspections are retained.</p>
          {zones.length === 0 && <p className="text-sm text-slate-500">No zones in this template. New checklists will not be generated until you add an active zone with items.</p>}
          {zones.map(zone => <div key={zone.id} data-zone-id={zone.id} className="border border-slate-200 rounded-xl p-4 space-y-3">
            <div className="flex flex-wrap items-end justify-between gap-3">
              <div className="form-group w-full min-w-0"><label className="label flex items-center gap-2" htmlFor={`zone-${zone.id}-name`}>Zone name {zone.locked && <span className="text-xs font-normal text-slate-400">Predefined</span>}</label><input id={`zone-${zone.id}-name`} className="input font-bold" value={zone.name} onChange={e => updateZone(zone.id, { name: e.target.value })} required /></div>
              <label className="flex items-center gap-2 text-sm text-slate-600"><ToggleLeft size={16} /><input type="checkbox" checked={zone.active ?? true} onChange={() => !zone.locked && updateZone(zone.id, { active: !zone.active })} disabled={zone.locked} className="rounded" />Active</label>
              <button type="button" className="btn-secondary text-xs text-red-600" aria-label={`Delete zone ${zone.name.trim() || 'Unnamed zone'}`} onClick={() => removeZone(zone.id)}><Trash2 size={14} />Delete zone</button>
            </div>
            <div className="space-y-3">
              {zone.items.map(item => <div key={item.id} data-item-id={item.id} className="bg-slate-50 rounded-lg p-3 space-y-2">
                <div className="flex items-end gap-2"><div className="form-group flex-1 min-w-0"><label className="label flex items-center gap-2" htmlFor={`item-${item.id}-name`}>Sub-zone / checklist item {item.locked && <Lock size={12} className="text-slate-400" />}</label><input id={`item-${item.id}-name`} className="input" value={item.name} onChange={e => updateItem(zone.id, item.id, { name: e.target.value })} required /></div>{!item.locked && <button type="button" className="btn-secondary" aria-label={`Remove ${item.name}`} onClick={() => changeZones(current => current.map(z => z.id === zone.id ? { ...z, items: z.items.filter(i => i.id !== item.id) } : z))}><Trash2 size={14} className="text-red-500" /></button>}</div>
                <div className="grid grid-cols-1 md:grid-cols-3 gap-2"><div className="form-group"><label className="label" htmlFor={`item-${item.id}-type`}>Response type</label><SearchableSelect id={`item-${item.id}-type`} className="select" value={item.type} onChange={e => updateItem(zone.id, item.id, { type: e.target.value as ChecklistTemplateItem['type'] })}><option value="rating">Condition rating</option><option value="passfail">Pass / fail</option><option value="numeric">Numeric reading</option></SearchableSelect></div><div className="form-group"><label className="label" htmlFor={`item-${item.id}-role`}>Assigned staff</label><SearchableSelect id={`item-${item.id}-role`} className="select" value={item.role} onChange={e => updateItem(zone.id, item.id, { role: e.target.value as ChecklistTemplateItem['role'] })}><option value="fm">FM only</option><option value="tech">Technician only</option><option value="both">Both</option></SearchableSelect></div>{item.type === 'numeric' && <div className="form-group"><label className="label" htmlFor={`item-${item.id}-unit`}>Unit (optional)</label><input id={`item-${item.id}-unit`} className="input" value={item.unit ?? ''} onChange={e => updateItem(zone.id, item.id, { unit: e.target.value })} placeholder="e.g. litres or °C" /></div>}</div>
              </div>)}
              <NewItemForm key={zone.id} zoneId={zone.id} onAdd={item => addItem(zone.id, item)} onDraftChange={name => setDraftItems(current => ({ ...current, [zone.id]: name }))} />
            </div>
          </div>)}
          {saveButton}
        </div>
      </fieldset>
    </form>
  );
}

function NewItemForm({ zoneId, onAdd, onDraftChange }: { zoneId: string; onAdd: (item: Omit<ChecklistTemplateItem, 'id'>) => boolean; onDraftChange: (name: string) => void }) {
  const [name, setName] = useState('');
  const [type, setType] = useState<ChecklistTemplateItem['type']>('passfail');
  const [role, setRole] = useState<ChecklistTemplateItem['role']>('fm');
  const [unit, setUnit] = useState('');
  const add = () => { if (name.trim() && onAdd({ name: name.trim(), type, role, unit: type === 'numeric' ? unit.trim() || undefined : undefined })) { setName(''); setUnit(''); onDraftChange(''); } };
  return <div id={`new-item-${zoneId}`} className="space-y-2 border-t border-slate-200 pt-3">
    <label className="label" htmlFor={`new-item-${zoneId}-name`}>New sub-zone / item</label><input id={`new-item-${zoneId}-name`} className="input" value={name} onChange={e => { setName(e.target.value); onDraftChange(e.target.value); }} onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); add(); } }} placeholder="Custom item name" />
    <div className="grid grid-cols-1 md:grid-cols-3 gap-2"><SearchableSelect className="select" aria-label="New item response type" value={type} onChange={e => setType(e.target.value as ChecklistTemplateItem['type'])}><option value="rating">Condition rating</option><option value="passfail">Pass / fail</option><option value="numeric">Numeric reading</option></SearchableSelect><SearchableSelect className="select" aria-label="New item assigned staff" value={role} onChange={e => setRole(e.target.value as ChecklistTemplateItem['role'])}><option value="fm">FM only</option><option value="tech">Technician only</option><option value="both">Both</option></SearchableSelect>{type === 'numeric' && <input className="input" aria-label="New item unit" value={unit} onChange={e => setUnit(e.target.value)} placeholder="Unit (optional)" />}</div>
    <button type="button" onClick={add} className="btn-primary text-xs" disabled={!name.trim()}><Plus size={12} />Add sub-zone / item</button>
  </div>;
}
