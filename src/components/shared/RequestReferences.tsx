import type { PurchaseOrder } from '../../types';

type References = { requestNumber: string; purchaseOrder?: Pick<PurchaseOrder, 'poNumber'> };

export default function RequestReferences({ request }: { request: References }) {
  return <div className="space-y-1 min-w-0 break-words">
    <div className="text-sm font-bold text-brand-600"><span className="text-xs font-medium text-slate-500">Request ref: </span>{request.requestNumber}</div>
    <div className="text-xs font-semibold text-slate-700"><span className="font-medium text-slate-500">PO number: </span>{request.purchaseOrder?.poNumber?.trim() || 'Not issued yet'}</div>
  </div>;
}
