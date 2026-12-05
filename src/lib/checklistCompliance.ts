import type { Checklist, Site } from '../types';

export function groupChecklistCompliance(sites: Pick<Site, 'id' | 'name'>[], checklists: Checklist[]) {
  const groups = new Map(sites.map(site => [site.id, { siteId: site.id, siteName: site.name, checklists: [] as Checklist[] }]));
  for (const checklist of checklists) {
    if (!groups.has(checklist.siteId)) groups.set(checklist.siteId, { siteId: checklist.siteId, siteName: `Unlisted facility (${checklist.siteId || 'unassigned'})`, checklists: [] });
    groups.get(checklist.siteId)!.checklists.push(checklist);
  }
  return [...groups.values()].map(group => {
    const submitted = group.checklists.filter(checklist => checklist.submittedToAdmin).length;
    return {
      ...group,
      checklists: [...group.checklists].sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
      submitted,
      pending: group.checklists.length - submitted,
      rate: group.checklists.length ? Math.round(submitted / group.checklists.length * 100) : null,
    };
  }).sort((a, b) => a.siteName.localeCompare(b.siteName));
}
