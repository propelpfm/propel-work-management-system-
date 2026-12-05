import { lazy, Suspense, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Filter, Mail, Phone, ShieldCheck, UserCheck, Users, Wrench, UserCog, XCircle } from 'lucide-react';
import { useStore, reportSaveError } from '../../store/useStore';
import { ROLE_LABELS, formatDate, formatCurrency } from '../../utils/helpers';
import { assignActingFM, clearActingFM } from '../../lib/db';
import type { User, UserRole } from '../../types';
import AppOverlay from '../../components/shared/AppOverlay';
import { SearchableSelect } from '../../components/shared/SearchableSelect';

const TechnicianManagement = lazy(() => import('../fm/FMTechnicians'));

function isActingActive(u: User) {
  if (!u.actingForProfileId || !u.actingStart || !u.actingEnd) return false;
  const today = new Date().toISOString().slice(0, 10);
  return u.actingStart <= today && u.actingEnd >= today;
}

export default function PeopleRegistry() {
  const { currentUser, users, sites, requests, pettyCash, ppmSchedules, vendors, assets, facilityVendorSLAs } = useStore();
  const [roleFilter, setRoleFilter] = useState<UserRole | 'all'>('all');
  const [siteFilter, setSiteFilter] = useState('all');
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('active');
  const [params, setParams] = useSearchParams();
  const showTechnicians = params.get('manage') === 'technicians';
  const [assignFor, setAssignFor] = useState<User | null>(null);
  const canManage = currentUser?.role === 'admin' || currentUser?.role === 'ict_admin' || currentUser?.role === 'supervisor';
  const canManageTechnicians = currentUser?.role === 'admin' || currentUser?.role === 'supervisor';
  const filtered = useMemo(() => users.filter(user => {
    const siteIds = [...new Set([...(user.siteIds ?? []), ...(user.siteId ? [user.siteId] : [])])];
    const text = [user.name, user.email, user.phone, user.trade, user.department, ...siteIds.map(id => sites.find(site => site.id === id)?.name ?? id)].filter(Boolean).join(' ').toLowerCase();
    return (roleFilter === 'all' || user.role === roleFilter) &&
      (siteFilter === 'all' || (siteFilter === 'unassigned' ? !siteIds.length : siteIds.includes(siteFilter))) &&
      (statusFilter === 'all' || (statusFilter === 'inactive' ? user.active === false : user.active !== false)) && text.includes(search.trim().toLowerCase());
  }).sort((a, b) => a.name.localeCompare(b.name)), [users, sites, roleFilter, siteFilter, statusFilter, search]);

  const stats = [
    { label: 'Facility managers', value: users.filter(u => u.role === 'facility_manager').length, icon: <ShieldCheck size={14} /> },
    { label: 'Technicians', value: users.filter(u => u.role === 'technician').length, icon: <Wrench size={14} /> },
    { label: 'Supervisors', value: users.filter(u => u.role === 'supervisor').length, icon: <UserCheck size={14} /> },
    { label: 'Admins', value: users.filter(u => u.role === 'admin').length, icon: <Users size={14} /> },
  ];

  const buildHandover = (coveringFm: User) => {
    const siteIds = coveringFm.siteIds?.length ? coveringFm.siteIds : [coveringFm.siteId].filter(Boolean);
    const openRequests = requests.filter(r => siteIds.includes(r.siteId) && !['PAID', 'CLOSED', 'REJECTED'].includes(r.status));
    const float = pettyCash.filter(p => siteIds.includes(p.siteId) && p.status === 'approved')
      .reduce((sum, e) => sum + (e.type === 'top_up' ? e.amount : -e.amount), 0);
    const soon = new Date(Date.now() + 30 * 86400000).toISOString().slice(0, 10);
    const ppmDue = ppmSchedules.filter(p => siteIds.includes(p.siteId) && p.status !== 'completed' && p.nextDueDate <= soon);
    const slaSoon = new Date(Date.now() + 60 * 86400000).toISOString().slice(0, 10);
    const slaExpiring = facilityVendorSLAs.filter(s => siteIds.includes(s.siteId) && s.expiryDate && s.expiryDate <= slaSoon);
    const criticalAssets = assets.filter(a => siteIds.includes(a.siteId) && a.status === 'under_repair');
    return {
      generatedAt: new Date().toISOString(),
      sites: siteIds.map(id => sites.find(s => s.id === id)?.name ?? id),
      openRequests: openRequests.map(r => ({ number: r.requestNumber, description: r.description.slice(0, 80), status: r.status })),
      floatBalance: float,
      ppmDueIn30Days: ppmDue.map(p => ({ title: p.title, nextDueDate: p.nextDueDate })),
      slasExpiring: slaExpiring.map(s => ({ vendor: vendors.find(v => v.id === s.vendorId)?.name ?? s.vendorId, expiry: s.expiryDate })),
      criticalAssets: criticalAssets.map(a => a.name),
    };
  };

  return (
    <div className="space-y-6">
      <div className="dash-header">
        <div>
          <p className="text-white/50 text-xs font-bold uppercase tracking-widest mb-1">Directory</p>
          <h1 className="text-2xl font-black text-white tracking-tight">People · Staff directory</h1>
          <p className="text-white/60 text-sm mt-1">Staff and technicians across facilities, with roles, trades and assignments.</p>
        </div>
      </div>

      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">{stats.map(s => <div key={s.label} className="card p-4"><div className="flex items-center gap-2 text-brand-600 mb-2">{s.icon}<span className="text-[10px] font-bold uppercase text-slate-500">{s.label}</span></div><p className="text-2xl font-black text-slate-900">{s.value}</p></div>)}</div>

      {canManageTechnicians && <div className="space-y-4">
        <button className="btn-secondary" aria-expanded={showTechnicians} onClick={() => setParams(previous => { const next = new URLSearchParams(previous); if (showTechnicians) next.delete('manage'); else next.set('manage', 'technicians'); return next; })}><Wrench size={14} />{showTechnicians ? 'Hide technician management' : 'Manage technicians'}</button>
        {showTechnicians && <Suspense fallback={<p className="text-sm text-slate-500">Loading technician management…</p>}><TechnicianManagement /></Suspense>}
      </div>}

      <div className="card p-5">
        <div className="flex items-center justify-between flex-wrap gap-3 mb-4">
          <h2 className="font-black text-slate-900 flex items-center gap-2"><Users size={16} className="text-brand-600" />Registered staff · {filtered.length}</h2>
          <Filter size={14} className="text-slate-400" />
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3 mb-4">
          <label className="form-group"><span className="label">Search staff</span><input className="input" value={search} onChange={event => setSearch(event.target.value)} placeholder="Name, email, trade or facility" /></label>
          <label className="form-group"><span className="label">Role</span><SearchableSelect className="select" value={roleFilter} onChange={event => setRoleFilter(event.target.value as UserRole | 'all')}><option value="all">All roles</option>{Object.entries(ROLE_LABELS).map(([role, label]) => <option key={role} value={role}>{label}</option>)}</SearchableSelect></label>
          <label className="form-group"><span className="label">Facility</span><SearchableSelect className="select" value={siteFilter} onChange={event => setSiteFilter(event.target.value)}><option value="all">All facilities</option><option value="unassigned">No facility assigned</option>{sites.map(site => <option key={site.id} value={site.id}>{site.name}</option>)}</SearchableSelect></label>
          <label className="form-group"><span className="label">Account status</span><SearchableSelect className="select" value={statusFilter} onChange={event => setStatusFilter(event.target.value)}><option value="active">Active staff</option><option value="inactive">Inactive staff</option><option value="all">All staff</option></SearchableSelect></label>
        </div>
        {filtered.length === 0 ? <p className="text-sm text-slate-500">No staff match this filter.</p> : (
          <div className="divide-y divide-slate-100">
            {filtered.map(user => (
              <PersonRow
                key={user.id}
                user={user}
                sites={sites}
                users={users}
                canManage={canManage && user.active !== false}
                onAssignActing={() => setAssignFor(user)}
              />
            ))}
          </div>
        )}
      </div>

      {assignFor && (
        <ActingFMModal
          coveringFm={assignFor}
          users={users}
          buildHandover={buildHandover}
          onClose={() => setAssignFor(null)}
        />
      )}
    </div>
  );
}

function PersonRow({ user, sites, users, canManage, onAssignActing }: { user: User; sites: { id: string; name: string }[]; users: User[]; canManage: boolean; onAssignActing: () => void }) {
  const siteNames = [...new Set([...(user.siteIds ?? []), ...(user.siteId ? [user.siteId] : [])])]
    .map(id => sites.find(s => s.id === id)?.name ?? id);
  const coveringFor = user.actingForProfileId ? users.find(u => u.id === user.actingForProfileId) : undefined;
  const acting = isActingActive(user);
  return (
    <div className="p-4 flex items-start justify-between flex-wrap gap-3">
      <div className="flex items-start gap-3 min-w-0">
        <div className="w-9 h-9 rounded-full bg-brand-50 text-brand-600 flex items-center justify-center font-bold text-xs">{user.name.split(' ').map(n => n[0]).join('').slice(0, 2).toUpperCase()}</div>
        <div>
          <p className="font-bold text-slate-800">{user.name}</p>
          <p className="text-xs text-slate-500 flex flex-wrap items-center gap-2 break-all"><Mail size={10} />{user.email}{user.phone && <><span className="text-slate-300">|</span><Phone size={10} />{user.phone}</>}</p>
          <div className="flex gap-2 mt-1 flex-wrap">
            <span className="badge bg-slate-100 text-slate-700">{ROLE_LABELS[user.role]}</span>
            {user.active === false && <span className="badge bg-red-50 text-red-700">Inactive</span>}
            {!siteNames.length && <span className="badge bg-slate-50 text-slate-500">No facility assigned</span>}
            {siteNames.map((name, index) => <span key={`${name}:${index}`} className="badge bg-emerald-50 text-emerald-700">{name}</span>)}
            {user.trade && <span className="badge bg-blue-50 text-blue-700 flex items-center gap-1"><Wrench size={10} />{user.trade}</span>}
            {coveringFor && (
              <span className={`badge ${acting ? 'bg-purple-100 text-purple-700' : 'bg-slate-100 text-slate-500'}`}>
                Acting for {coveringFor.name} · {user.actingStart ? formatDate(user.actingStart) : ''} → {user.actingEnd ? formatDate(user.actingEnd) : ''}
                {user.actingAcknowledgedAt ? ' · acknowledged' : ' · awaiting acknowledgement'}
              </span>
            )}
          </div>
        </div>
      </div>
      {canManage && user.role === 'facility_manager' && (
        <div className="flex gap-2">
          <button className="btn-ghost text-xs flex items-center gap-1" onClick={onAssignActing}><UserCog size={12} />{user.actingForProfileId ? 'Change acting FM' : 'Assign acting FM'}</button>
          {user.actingForProfileId && <button className="btn-ghost text-xs text-red-600" onClick={() => clearActingFM(user.id).catch(reportSaveError)}><XCircle size={12} />Clear</button>}
        </div>
      )}
    </div>
  );
}

function ActingFMModal({ coveringFm, users, buildHandover, onClose }: { coveringFm: User; users: User[]; buildHandover: (u: User) => Record<string, unknown>; onClose: () => void }) {
  const [actingId, setActingId] = useState('');
  const [start, setStart] = useState('');
  const [end, setEnd] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const candidates = users.filter(u => u.role === 'facility_manager' && u.id !== coveringFm.id && u.active !== false);

  const submit = async () => {
    if (!actingId) { setError('Select the acting FM.'); return; }
    if (!start || !end) { setError('An acting FM needs both a start and end date.'); return; }
    if (new Date(end) <= new Date(start)) { setError('End date must be after the start date.'); return; }
    setSaving(true);
    try {
      await assignActingFM({ actingProfileId: actingId, coveringProfileId: coveringFm.id, start, end, handover: buildHandover(coveringFm) });
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setSaving(false);
    }
  };

  const handover = buildHandover(coveringFm);

  return (
    <AppOverlay aria-label={`Acting FM for ${coveringFm.name}`} className="flex items-center justify-center bg-black/40 backdrop-blur-sm p-4" onClick={onClose}>
      <div className="card w-full max-w-lg p-5 space-y-4" onClick={e => e.stopPropagation()}>
        <h2 className="font-black text-slate-900">Acting FM for {coveringFm.name}</h2>
        <p className="text-xs text-slate-500">Temporary coverage. Access to the covered facilities reverts automatically after the end date.</p>
        {error && <p className="text-xs text-red-600 font-semibold bg-red-50 border border-red-200 rounded-lg px-3 py-2">{error}</p>}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          <div className="form-group"><label className="label">Acting FM *</label><SearchableSelect className="select" value={actingId} onChange={e => setActingId(e.target.value)}><option value="">Select FM</option>{candidates.map(u => <option key={u.id} value={u.id}>{u.name}</option>)}</SearchableSelect></div>
          <div className="form-group"><label className="label">Start *</label><input type="date" className="input" value={start} onChange={e => setStart(e.target.value)} /></div>
          <div className="form-group"><label className="label">End *</label><input type="date" className="input" value={end} onChange={e => setEnd(e.target.value)} /></div>
        </div>

        {/* Handover pack preview (spec §5.8) */}
        <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 space-y-2">
          <p className="text-[10px] font-bold uppercase tracking-widest text-brand-600">Auto-generated handover pack</p>
          <div className="grid grid-cols-2 gap-x-4 gap-y-1 text-xs text-slate-600">
            <span>Sites covered: {(handover.sites as string[]).join(', ') || '—'}</span>
            <span>Open requests: {(handover.openRequests as unknown[]).length}</span>
            <span>Float balance: {formatCurrency(handover.floatBalance as number)}</span>
            <span>PPM due in 30 days: {(handover.ppmDueIn30Days as unknown[]).length}</span>
            <span>Agreements expiring: {(handover.slasExpiring as unknown[]).length}</span>
            <span>Assets under repair: {(handover.criticalAssets as unknown[]).length}</span>
          </div>
        </div>

        <div className="flex gap-3">
          <button className="btn-secondary flex-1" onClick={onClose}>Cancel</button>
          <button className="btn-primary flex-1" onClick={submit} disabled={saving}>{saving ? 'Assigning…' : 'Assign acting FM'}</button>
        </div>
      </div>
    </AppOverlay>
  );
}
