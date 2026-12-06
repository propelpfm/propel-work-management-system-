import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { CheckCircle, XCircle, AlertTriangle, FileText, Eye } from 'lucide-react';
import { useStore } from '../../store/useStore';
import { PriorityBadge, StatusBadge } from '../../components/shared/Badges';
import RequestReferences from '../../components/shared/RequestReferences';
import { formatCurrency, formatDate, getSlaStatus } from '../../utils/helpers';
import { SearchableSelect } from '../../components/shared/SearchableSelect';

export default function SupervisorApprovals() {
  const navigate = useNavigate();
  const { currentUser, requests, updateRequestStatus } = useStore();

  const [history, setHistory] = useState(false);
  const isPending = (status: string) => status === 'PO_GENERATED' || status === 'SUPERVISOR_APPROVAL';
  const queue = requests
    .filter(r => history || isPending(r.status))
    .sort((a, b) => history ? b.createdAt.localeCompare(a.createdAt) : 0);
  // Requests this supervisor already decided — visible history of approvals/rejections
  const mine = (a: { userId?: string; userName?: string; action?: string }) =>
    (a.userId === currentUser?.id || (!!a.userName && a.userName === currentUser?.name)) && /approv|reject/i.test(a.action ?? '');
  const decided = requests
    .filter(r => !['PO_GENERATED', 'SUPERVISOR_APPROVAL'].includes(r.status) && r.auditTrail?.some(mine))
    .map(r => ({ req: r, entry: [...(r.auditTrail ?? [])].reverse().find(mine)! }))
    .sort((a, b) => b.entry.timestamp.localeCompare(a.entry.timestamp))
    .slice(0, 15);

  const handleApprove = (e: React.MouseEvent, reqId: string) => {
    e.stopPropagation();
    const comment = window.prompt('Approval comment (optional):')?.trim();
    updateRequestStatus(reqId, 'PAYMENT_PENDING', currentUser!.id, 'Supervisor approved. Forwarded to Finance for payment processing.', comment || undefined);
  };

  const handleReject = (e: React.MouseEvent, reqId: string) => {
    e.stopPropagation();
    const comment = window.prompt('Enter rejection reason (required):');
    if (!comment?.trim()) return;
    updateRequestStatus(reqId, 'REJECTED', currentUser!.id, 'Request REJECTED by Supervisor.', comment);
  };

  return (
    <div className="space-y-5">
      <div className="flex items-end justify-between gap-3 flex-wrap">
        <div>
          <h1 className="page-title">Approval queue</h1>
          <p className="page-subtitle">{history ? `${queue.length} requests — full history` : `${queue.length} requests awaiting your decision`}</p>
        </div>
        <SearchableSelect className="select w-auto" value={history ? 'all' : 'pending'} onChange={e => setHistory(e.target.value === 'all')} aria-label="Queue filter">
          <option value="pending">Pending decision</option>
          <option value="all">All requests (history)</option>
        </SearchableSelect>
      </div>

      <div className="space-y-4">
        {queue.map(req => {
          const sla = getSlaStatus(req.slaDeadline, req.status);
          return (
            <div key={req.id} className={`card-hover p-5 border-l-4 ${req.priority === 'critical' ? 'border-l-red-500' : req.priority === 'high' ? 'border-l-orange-500' : req.priority === 'medium' ? 'border-l-amber-400' : 'border-l-slate-300'}`}>
              <div className="flex items-start justify-between gap-4">
                <div className="flex-1 min-w-0">
                  {/* Header row */}
                  <div className="flex items-center gap-2 mb-2 flex-wrap">
                    <RequestReferences request={req} />
                    <PriorityBadge priority={req.priority} />
                    <span className="text-xs text-slate-400">·</span>
                    <span className="text-xs text-slate-500">{req.siteName}</span>
                    {history && <StatusBadge status={req.status} />}
                    {req.isBudgetWarning && (
                      <span className="badge bg-red-100 text-red-700">
                        <AlertTriangle size={9} className="mr-0.5" /> Budget Warning
                      </span>
                    )}
                  </div>

                  {/* Description */}
                  <p className="text-sm text-slate-700 mb-3">{req.description}</p>

                  {/* Key details */}
                  <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
                    {req.vendorName && (
                      <div>
                        <p className="text-xs text-slate-400 uppercase tracking-wide font-semibold">Vendor</p>
                        <p className="text-sm font-semibold text-slate-700">{req.vendorName}</p>
                      </div>
                    )}
                    {req.invoiceAmount && (
                      <div>
                        <p className="text-xs text-slate-400 uppercase tracking-wide font-semibold">Invoice</p>
                        <p className="text-sm font-semibold text-slate-700">{formatCurrency(req.invoiceAmount)}</p>
                      </div>
                    )}
                    {req.purchaseOrder && (
                      <div>
                        <p className="text-xs text-slate-400 uppercase tracking-wide font-semibold">PO Number</p>
                        <div className="flex items-center gap-1">
                          <FileText size={12} className="text-brand-500" />
                          <p className="text-sm font-semibold text-brand-600">{req.purchaseOrder.poNumber}</p>
                        </div>
                      </div>
                    )}
                    <div>
                      <p className="text-xs text-slate-400 uppercase tracking-wide font-semibold">Service level</p>
                      <p className={`text-sm font-semibold ${sla.color}`}>{sla.label}</p>
                    </div>
                  </div>

                  {/* Submitted */}
                  <p className="text-xs text-slate-400 mt-3">Submitted {formatDate(req.createdAt)} by {req.submittedByName}</p>
                </div>

                {/* Action buttons */}
                <div className="flex flex-col gap-2 flex-shrink-0">
                  <button onClick={() => navigate(`/request/${req.id}`)} className="btn-secondary text-xs py-1.5">
                    <Eye size={13} /> View Full
                  </button>
                  {isPending(req.status) && <><button onClick={e => handleApprove(e, req.id)} className="btn-success text-xs py-1.5">
                    <CheckCircle size={13} /> Approve
                  </button>
                  <button onClick={e => handleReject(e, req.id)} className="btn-danger text-xs py-1.5">
                    <XCircle size={13} /> Reject
                  </button></>}
                </div>
              </div>
            </div>
          );
        })}

        {queue.length === 0 && (
          <div className="card p-16 flex flex-col items-center text-center">
            <div className="w-14 h-14 rounded-2xl bg-emerald-50 flex items-center justify-center mb-4">
              <CheckCircle size={26} className="text-emerald-500" />
            </div>
            <p className="text-base font-bold text-slate-700">All caught up!</p>
            <p className="text-slate-400 text-sm mt-1">No requests pending approval</p>
          </div>
        )}
      </div>

      {decided.length > 0 && (
        <div className="card overflow-hidden">
          <div className="p-5 border-b border-slate-100"><h2 className="font-bold">Your recent decisions</h2><p className="text-xs text-slate-500 mt-1">Requests you approved or rejected, with the comment recorded</p></div>
          <div className="tbl-wrap" tabIndex={0} role="region" aria-label="Recent approval decisions"><table className="w-full">
            <thead><tr className="border-b border-slate-100 text-left"><th className="table-header">Request</th><th className="table-header">Description</th><th className="table-header">Decision</th><th className="table-header">Comment</th><th className="table-header">When</th><th className="table-header"></th></tr></thead>
            <tbody>
              {decided.map(({ req, entry }) => (
                <tr key={req.id} className="table-row">
                  <td className="table-cell"><RequestReferences request={req} /></td>
                  <td className="table-cell text-sm max-w-64 truncate">{req.description}</td>
                  <td className="table-cell"><span className={`text-xs font-bold ${/reject/i.test(entry.action) ? 'text-red-600' : 'text-emerald-600'}`}>{/reject/i.test(entry.action) ? 'Rejected' : 'Approved'}</span></td>
                  <td className="table-cell text-xs text-slate-500 max-w-56 truncate">{entry.comment || '—'}</td>
                  <td className="table-cell text-xs text-slate-400">{formatDate(entry.timestamp)}</td>
                  <td className="table-cell"><button onClick={() => navigate(`/request/${req.id}`)} className="btn-icon w-7 h-7"><Eye size={13} /></button></td>
                </tr>
              ))}
            </tbody>
          </table></div>
        </div>
      )}
    </div>
  );
}
