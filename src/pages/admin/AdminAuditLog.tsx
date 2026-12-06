import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Search, ExternalLink, Shield } from 'lucide-react';
import { useStore } from '../../store/useStore';
import { RoleBadge } from '../../components/shared/Badges';
import RequestReferences from '../../components/shared/RequestReferences';
import { formatDate } from '../../utils/helpers';
import type { UserRole } from '../../types';
import { SearchableSelect } from '../../components/shared/SearchableSelect';

export default function AdminAuditLog() {
  const navigate = useNavigate();
  const { requests } = useStore();
  const [search, setSearch] = useState('');
  const [roleFilter, setRoleFilter] = useState<UserRole | 'all'>('all');
  const [siteFilter, setSiteFilter] = useState('all');
  const query = search.trim().toLowerCase();
  const allEntries = requests
    .flatMap(r => r.auditTrail.map(e => ({ ...e, requestId: r.id, requestNumber: r.requestNumber, siteId: r.siteId, siteName: r.siteName, poNumber: r.purchaseOrder?.poNumber?.trim() || '' })))
    .sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime());
  const facilities = [...new Map(allEntries.map(entry => [entry.siteId, entry.siteName])).entries()].sort(([, a], [, b]) => a.localeCompare(b));
  const filtered = allEntries.filter(entry =>
    (!query || [entry.userName, entry.action, entry.comment, entry.requestNumber, entry.poNumber].some(value => value?.toLowerCase().includes(query))) &&
    (roleFilter === 'all' || entry.userRole === roleFilter) && (siteFilter === 'all' || entry.siteId === siteFilter));

  // Compartmentalized: group entries under their facility for accountability
  const bySite = filtered.reduce<Record<string, typeof filtered>>((acc, entry) => {
    (acc[entry.siteId] ??= []).push(entry);
    return acc;
  }, {});
  const siteGroups = Object.entries(bySite).sort(([, a], [, b]) => a[0].siteName.localeCompare(b[0].siteName));
  const ROLE_OPTS: { value: UserRole | 'all'; label: string }[] = [
    { value: 'all', label: 'All Roles' },
    { value: 'facility_manager', label: 'FM' },
    { value: 'procurement', label: 'Procurement' },
    { value: 'supervisor', label: 'Supervisor' },
    { value: 'finance', label: 'Finance' },
    { value: 'admin', label: 'Admin' },
    { value: 'technician', label: 'Technician' },
  ];
  return (
    <div className="space-y-5">
      <div className="flex items-start justify-between flex-wrap gap-3">
        <div><h1 className="page-title">Audit view</h1><p className="page-subtitle">{allEntries.length} entries · Grouped by facility and purchase order · Expand a PO to review its history</p></div>
        <div className="flex items-center gap-2 px-3 py-2 bg-slate-900 text-slate-300 rounded-xl text-xs font-bold"><Shield size={12} className="text-emerald-400" />Request history</div>
      </div>

      {/* Filters */}
      <div className="card p-4 flex flex-wrap gap-3 items-center">
        <div className="relative flex-1 min-w-48">
          <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
          <input aria-label="Search audit history" value={search} onChange={event => setSearch(event.target.value)} placeholder="Search PO, request, user, action or comment..." className="input pl-9" />
        </div>
        <SearchableSelect aria-label="Audit facility" className="select w-44" value={siteFilter} onChange={event => setSiteFilter(event.target.value)}><option value="all">All facilities</option>{facilities.map(([id, name]) => <option key={id} value={id}>{name}</option>)}</SearchableSelect>
        <div className="flex flex-wrap gap-1.5">{ROLE_OPTS.map(option => <button key={option.value} onClick={() => setRoleFilter(option.value)} aria-pressed={roleFilter === option.value} className={`px-3 py-1.5 rounded-xl text-xs font-bold ${roleFilter === option.value ? 'bg-slate-900 text-white' : 'bg-slate-100 text-slate-600'}`}>{option.label}</button>)}</div>
      </div>

      {/* Log — grouped by facility */}
      <div className="space-y-4">
        {!siteGroups.length && <div className="card p-10 text-center text-sm text-slate-400">No audit entries match the current filters.</div>}
        {siteGroups.map(([siteId, entries]) => {
          const orders = new Map<string, typeof entries>();
          for (const entry of entries) {
            const key = entry.poNumber ? `po:${entry.poNumber.toLowerCase()}` : `request:${entry.requestId}`;
            const group = orders.get(key);
            if (group) group.push(entry);
            else orders.set(key, [entry]);
          }
          return <div key={siteId} className="card overflow-hidden">
            <div className="px-4 py-3 bg-slate-50 border-b border-slate-100"><h2 className="font-black text-slate-800 text-sm">{entries[0].siteName}</h2><p className="text-xs text-slate-500">{orders.size} PO / request groups · {entries.length} matching entries</p></div>
            {[...orders].map(([key, history]) => <details key={key} className="border-b border-slate-100 last:border-0">
              <summary className="cursor-pointer p-4 text-sm font-bold text-slate-800 break-words">{history[0].poNumber ? `PO number: ${history[0].poNumber}` : `Awaiting PO · ${history[0].requestNumber}`}<span className="block text-xs font-medium text-slate-600 mt-1">Request refs: {[...new Set(history.map(entry => entry.requestNumber))].join(' · ')}</span><span className="block text-xs font-medium text-slate-500 mt-1">{new Set(history.map(entry => entry.requestId)).size} request(s) · {history.length} matching entries · Latest {formatDate(history[0].timestamp)}</span></summary>
              <div className="overflow-x-auto">
                <table className="w-full min-w-[760px]"><thead><tr>{['Timestamp', 'User', 'Role', 'Request / PO references', 'Action', 'TAT', ''].map((label, index) => <th key={index} className="table-header">{label}</th>)}</tr></thead>
                  <tbody>{history.map(entry => <tr key={`${entry.requestId}:${entry.id}`} className="table-row">
                    <td className="table-cell text-xs text-slate-500 whitespace-nowrap">{formatDate(entry.timestamp)}</td>
                    <td className="table-cell"><div className="text-sm font-semibold text-slate-800">{entry.userName}</div><div className="text-xs text-slate-400">{entry.department}</div></td>
                    <td className="table-cell"><RoleBadge role={entry.userRole} /></td>
                    <td className="table-cell"><RequestReferences request={{ requestNumber: entry.requestNumber, purchaseOrder: entry.poNumber ? { poNumber: entry.poNumber } : undefined }} /></td>
                    <td className="table-cell min-w-48"><p className="text-sm text-slate-700 whitespace-pre-wrap">{entry.action}</p>{entry.comment && <p className="text-xs text-amber-700 whitespace-pre-wrap mt-1">{entry.comment}</p>}</td>
                    <td className="table-cell">{entry.tatHours && entry.tatHours > 0 ? <span className={`badge ${entry.tatHours < 24 ? 'bg-emerald-100 text-emerald-700' : entry.tatHours < 72 ? 'bg-amber-100 text-amber-700' : 'bg-red-100 text-red-700'}`}>{entry.tatHours}h</span> : <span className="text-xs text-slate-300">—</span>}</td>
                    <td className="table-cell"><button onClick={() => navigate(`/request/${entry.requestId}`)} aria-label={`Open ${entry.requestNumber}`} className="btn-icon w-7 h-7"><ExternalLink size={13} /></button></td>
                  </tr>)}</tbody>
                </table>
              </div>
            </details>)}
          </div>;
        })}
      </div>
    </div>
  );
}
