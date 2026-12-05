import type { Asset, Site } from '../types';

function csvCell(value: unknown) {
  let text = String(value ?? '');
  if (typeof value === 'string' && /^[=+@-]/.test(text.split(String.fromCharCode(0)).join('').trimStart())) text = `'${text}`;
  return `"${text.replace(/"/g, '""')}"`;
}

export function assetRegistryCsv(assets: Asset[], site: Pick<Site, 'id' | 'name'>) {
  const rows: unknown[][] = [['Asset ID', 'Facility', 'Asset name', 'Category', 'Floor / level', 'Area / room', 'Purchase date', 'Installation date', 'Shelf life (months)', 'Status', 'Last repair date', 'Total repair cost (NGN)', 'Maintenance records', 'Maintenance history (JSON)']];
  for (const asset of assets.filter(item => item.siteId === site.id)) rows.push([
    asset.id, site.name, asset.name, asset.category, asset.floor, asset.location, asset.purchaseDate, asset.installationDate,
    asset.shelfLifeMonths, asset.status, asset.lastRepairDate, asset.totalRepairCost, asset.maintenanceHistory.length, JSON.stringify(asset.maintenanceHistory),
  ]);
  return '\uFEFF' + rows.map(row => row.map(csvCell).join(',')).join('\r\n');
}

export function downloadAssetRegistry(assets: Asset[], site: Pick<Site, 'id' | 'name'>, date: string) {
  const url = URL.createObjectURL(new Blob([assetRegistryCsv(assets, site)], { type: 'text/csv;charset=utf-8' }));
  const link = document.createElement('a');
  link.href = url; link.download = `asset-register-${site.id.replace(/[^a-z0-9_-]/gi, '_')}-${date}.csv`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
