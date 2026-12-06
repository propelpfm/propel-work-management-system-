import type { FinAccount, FinAccountType } from '../types';

export const importAccountTypes: FinAccountType[] = ['Cash','Bank','Accounts Receivable','Other Current Asset','Fixed Asset','Accounts Payable','Other Current Liability','Long Term Liability','Equity','Income','Other Income','Cost of Goods Sold','Expense','Other Expense'];
export const importAccountType = (raw:string) => importAccountTypes.find(type=>type.toLowerCase()===raw.trim().toLowerCase());

export function exactImportAccount(raw: string, accounts: Pick<FinAccount, 'id' | 'code' | 'name'>[]) {
  const value=raw.trim().toLowerCase();
  if (!value) return undefined;
  const code=accounts.filter(a=>a.code.toLowerCase()===value);
  if (code.length===1) return code[0].id;
  const matches=accounts.filter(a=>a.name.toLowerCase()===value||`${a.code} ${a.name}`.toLowerCase()===value);
  return matches.length===1 ? matches[0].id : undefined;
}

export function importMoney(raw: string) {
  if (!raw.trim()) return 0;
  if (!/^(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d{1,2})?$/.test(raw.trim())) return NaN;
  const value=Number(raw.replace(/,/g,''));
  return Number.isSafeInteger(Math.round(value*100)) ? value : NaN;
}

export function validImportDate(date: string) {
  return /^\d{4}-\d{2}-\d{2}$/.test(date) && !Number.isNaN(Date.parse(date)) && new Date(date).toISOString().slice(0,10)===date;
}
