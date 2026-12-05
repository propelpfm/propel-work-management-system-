import type { FinAccount, MaintenanceRequest, Site, Vendor } from '../types';
import type { FacilityCategory, FacilityPayment } from './facilityBudget';
import { ppmToday } from './ppmMonitoring';

type Cell = string | number;
export interface ZohoExportInput {
  requests: MaintenanceRequest[];
  payments: FacilityPayment[];
  categories: FacilityCategory[];
  vendors: Vendor[];
  sites: Site[];
  accounts: FinAccount[];
  from?: string;
  to?: string;
}

const BILLABLE = ['PAYMENT_PENDING', 'ADMIN_APPROVED', 'PAID', 'CLOSED'];
export const ZOHO_BILL_HEADERS = ['Bill Date', 'Bill Number', 'Reference Number', 'Vendor Name', 'Due Date', 'Currency Code', 'Account', 'Description', 'Quantity', 'Rate', 'Total', 'Facility', 'Request Reference', 'Category'];
export const ZOHO_PAYMENT_HEADERS = ['Payment Number', 'Payment Date', 'Vendor Name', 'Payment Mode', 'Paid Through', 'Amount', 'Withholding Tax', 'Bill Number', 'Amount Applied to Bill', 'Reference Number', 'Currency Code', 'Facility', 'Description'];

const lagosDate = (value?: string) => (value ? (/^\d{4}-\d{2}-\d{2}$/.test(value) ? value : ppmToday(new Date(value))) : '');
const inRange = (date: string, from?: string, to?: string) => !!date && (!from || date >= from) && (!to || date <= to);
const money = (value: number) => Math.round(value * 100) / 100;

export const billNumber = (request: MaintenanceRequest) => request.purchaseOrder?.poNumber || request.requestNumber || request.id;

// One Zoho bill per approved PO for the full invoice amount; part payments are
// exported separately as payments applied to that bill, never as extra bills.
export function buildZohoExport({ requests, payments, categories, vendors, sites, accounts, from, to }: ZohoExportInput) {
  const vendorName = (request?: MaintenanceRequest) => (request ? vendors.find(v => v.id === (request.purchaseOrder?.vendorId || request.vendorId))?.name ?? request.oneTimeVendor?.name ?? '' : '');
  const siteName = (id?: string) => sites.find(s => s.id === id)?.name ?? '';
  const category = (id?: string) => categories.find(c => c.id === id);
  const accountName = (id?: string) => accounts.find(a => a.id === id)?.name ?? '';
  const requestById = new Map(requests.map(r => [r.id, r]));
  const billDate = (request: MaintenanceRequest) => lagosDate(request.purchaseOrder?.generatedAt) || lagosDate(request.createdAt);

  const bills: Cell[][] = requests
    .filter(r => BILLABLE.includes(r.status) && (r.invoiceAmount ?? 0) > 0 && inRange(billDate(r), from, to))
    .sort((a, b) => billDate(a).localeCompare(billDate(b)) || billNumber(a).localeCompare(billNumber(b)))
    .map(r => {
      const cat = category(r.budgetCategoryId);
      const total = money(r.invoiceAmount ?? 0);
      return [billDate(r), billNumber(r), billNumber(r), vendorName(r), billDate(r), 'NGN', accountName(cat?.account_id), r.purchaseOrder?.description || r.description, 1, total, total, siteName(r.siteId), r.requestNumber ?? '', cat?.name ?? r.category ?? ''];
    });

  const paymentRows: Cell[][] = payments
    .filter(p => requestById.has(p.request_id) && inRange(p.paid_on, from, to))
    .sort((a, b) => a.paid_on.localeCompare(b.paid_on) || a.id.localeCompare(b.id))
    .map(p => {
      const request = requestById.get(p.request_id)!;
      return [`FP-${p.id.slice(0, 8).toUpperCase()}`, p.paid_on, vendorName(request), 'Bank Transfer', 'Operating bank account', money(p.net_amount), money(p.tax_amount), billNumber(request), money(p.gross_amount), p.reference, 'NGN', siteName(p.site_id), `Payment against ${billNumber(request)}`];
    });

  return { bills, payments: paymentRows };
}
