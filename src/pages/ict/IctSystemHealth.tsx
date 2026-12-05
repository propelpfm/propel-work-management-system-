import { useNavigate } from 'react-router-dom';
import { Activity, LifeBuoy, UserCheck, UserX } from 'lucide-react';
import { useStore } from '../../store/useStore';
import { ROLE_LABELS, formatDateTime } from '../../utils/helpers';
import StorageMonitor from './StorageMonitor';

export default function IctSystemHealth() {
  const navigate = useNavigate();
  const { currentUser, users, sites, supportTickets } = useStore();

  const active = users.filter(u => u.active !== false);
  const inactive = users.filter(u => u.active === false);
  const openTickets = supportTickets.filter(t => t.status === 'open' || t.status === 'in_progress');
  const blocking = openTickets.filter(t => t.priority === 'blocking' || t.priority === 'high');

  const stats = [
    { label: 'Active accounts', value: active.length, icon: <UserCheck size={15} /> },
    { label: 'Inactive accounts', value: inactive.length, icon: <UserX size={15} /> },
    { label: 'Open tickets', value: openTickets.length, icon: <LifeBuoy size={15} />, onClick: () => navigate('/support') },
    { label: 'High / blocking', value: blocking.length, icon: <Activity size={15} />, onClick: () => navigate('/support') },
  ];

  return (
    <div className="space-y-6">
      <div className="dash-header">
        <div>
          <p className="text-white/50 text-xs font-bold uppercase tracking-widest mb-1">ICT Administration</p>
          <h1 className="text-2xl font-black text-white tracking-tight">System health</h1>
          <p className="text-white/60 text-sm mt-1">{currentUser?.name} · platform capacity, accounts and the support queue.</p>
        </div>
      </div>

      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        {stats.map(s => (
          <button key={s.label} onClick={s.onClick} className="card p-4 text-left hover:border-brand-300 transition-colors">
            <div className="flex items-center gap-2 text-slate-400 mb-1">{s.icon}<span className="text-[11px] font-bold uppercase tracking-wide">{s.label}</span></div>
            <p className="text-2xl font-black text-slate-900">{s.value}</p>
          </button>
        ))}
      </div>

      <StorageMonitor />

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <div className="card p-5">
          <h2 className="font-black text-slate-900 mb-4">Accounts by role</h2>
          <div className="space-y-2">
            {(['facility_manager', 'procurement', 'supervisor', 'finance', 'technician', 'admin', 'ict_admin'] as const).map(role => (
              <div key={role} className="flex items-center justify-between">
                <span className="text-sm text-slate-600">{ROLE_LABELS[role]}</span>
                <span className="badge b-neu">{active.filter(u => u.role === role).length}</span>
              </div>
            ))}
            <div className="flex items-center justify-between pt-2 border-t border-slate-100">
              <span className="text-sm font-semibold text-slate-700">Facilities configured</span>
              <span className="badge b-neu">{sites.length}</span>
            </div>
          </div>
        </div>

        <div className="card p-5">
          <h2 className="font-black text-slate-900 mb-4">Ticket queue</h2>
          {openTickets.length === 0 ? (
            <p className="text-sm text-slate-400">No open tickets — the queue is clear.</p>
          ) : (
            <div className="divide-y divide-slate-100">
              {openTickets.slice(0, 8).map(t => (
                <button key={t.id} onClick={() => navigate('/support')} className="w-full text-left py-2.5 hover:bg-slate-50 -mx-2 px-2 rounded-lg transition-colors">
                  <p className="text-sm font-semibold text-slate-700 truncate">{t.subject}</p>
                  <p className="text-xs text-slate-400 mt-0.5">{t.priority} · {t.status.replace('_', ' ')} · {formatDateTime(t.createdAt)}</p>
                </button>
              ))}
              {openTickets.length > 8 && <p className="text-xs text-slate-400 pt-2">+{openTickets.length - 8} more — open Support tickets.</p>}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
