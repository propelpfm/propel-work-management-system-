import { useState } from 'react';
import { useStore } from '../../store/useStore';
import { groupChecklistCompliance } from '../../lib/checklistCompliance';
import { formatDate } from '../../utils/helpers';
import { SearchableSelect } from '../../components/shared/SearchableSelect';

export default function ChecklistCompliance({ compact = false }: { compact?: boolean }) {
  const { currentUser, sites, checklists, users } = useStore();
  const [siteFilter, setSiteFilter] = useState('all');
  const [month, setMonth] = useState('');
  if (!currentUser || !['admin', 'supervisor'].includes(currentUser.role)) return <p className="text-sm text-slate-500">Checklist oversight is not available for this role.</p>;
  const records = checklists.filter(checklist => !month || checklist.createdAt.slice(0, 7) === month);
  const facilities = groupChecklistCompliance(sites, checklists);
  const groups = groupChecklistCompliance(facilities.map(group => ({ id: group.siteId, name: group.siteName })), records).filter(group => siteFilter === 'all' || group.siteId === siteFilter);
  const total = groups.reduce((sum, group) => sum + group.checklists.length, 0);
  const submitted = groups.reduce((sum, group) => sum + group.submitted, 0);
  return (
    <div className="space-y-4">
      <p className="text-xs text-slate-500">Submission rate = submitted forms ÷ recorded forms. This is not a scheduled-inspection coverage or pass rate. Facilities with no records are shown separately.</p>
      {!compact && <div className="flex flex-wrap gap-3 items-end">
        <label className="form-group w-full sm:flex-1 sm:min-w-48"><span className="label">Facility</span><SearchableSelect className="select" value={siteFilter} onChange={event => setSiteFilter(event.target.value)}><option value="all">All facilities</option>{facilities.map(group => <option key={group.siteId} value={group.siteId}>{group.siteName}</option>)}</SearchableSelect></label>
        <label className="form-group"><span className="label">Record creation month</span><input type="month" className="input" value={month} onChange={event => setMonth(event.target.value)} /></label>
        {month && <button className="btn-secondary" onClick={() => setMonth('')}>All dates</button>}
      </div>}
      {!compact && <p className="text-sm font-semibold text-slate-600">{submitted} submitted · {total - submitted} pending · {total ? `${Math.round(submitted / total * 100)}% submission rate` : 'No checklist records'}</p>}
      {groups.length === 0 && <p className="text-sm text-slate-500">No facilities available.</p>}
      {groups.map(group => (
        <details key={group.siteId} className="rounded-xl border border-slate-200 overflow-hidden">
          <summary className="cursor-pointer p-4 bg-slate-50 text-sm font-bold text-slate-800 break-words">
            {group.siteName}<span className="block mt-1 text-xs font-medium text-slate-500">{group.submitted} submitted · {group.pending} pending · {group.rate === null ? 'No checklist records' : `${group.rate}% submission rate`}</span>
          </summary>
          <div className="p-4 space-y-3">
            {group.checklists.length === 0 && <p className="text-sm text-slate-500">No checklist records for this facility in the selected period.</p>}
            {group.checklists.map(checklist => (
              <details key={checklist.id} className="border-b border-slate-100 pb-3">
                <summary className="cursor-pointer text-sm font-semibold text-slate-700 break-words">{checklist.title}<span className="block text-xs font-normal text-slate-500 mt-1">{checklist.submittedToAdmin ? 'Submitted' : 'Pending'} · Created {formatDate(checklist.createdAt)}{checklist.completedBy ? ` · ${users.find(user => user.id === checklist.completedBy)?.name ?? checklist.completedBy}` : ''}{checklist.completedAt ? ` · Completed ${formatDate(checklist.completedAt)}` : ''}</span></summary>
                <ul className="mt-3 space-y-2">
                  {checklist.items.map(item => <li key={item.id} className="text-sm text-slate-600 break-words"><span className="font-semibold">{item.label}:</span> {item.value !== undefined ? String(item.value) : item.checked ? 'Checked' : 'Not checked'}{item.unit ? ` ${item.unit}` : ''}{item.flagged && <span className="text-red-600 font-bold"> · Flagged</span>}{item.comment && <p className="text-xs text-slate-500 mt-1">{item.comment}</p>}</li>)}
                  {!checklist.items.length && <li className="text-sm text-slate-500">No checklist items recorded.</li>}
                </ul>
              </details>
            ))}
          </div>
        </details>
      ))}
    </div>
  );
}
