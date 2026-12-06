const assert = require('node:assert/strict');
const puppeteer = require('puppeteer');

(async () => {
  const browser = await puppeteer.launch({ headless: true, executablePath: process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', args: ['--no-sandbox'] });
  let checks = 0;
  const check = (actual, expected, message) => { assert.deepEqual(actual, expected, message); checks++; };
  try {
    const page = await browser.newPage();
    await page.setRequestInterception(true);
    page.on('request', request => new URL(request.url()).hostname.endsWith('supabase.co') ? request.abort() : request.continue());
    await page.goto('http://127.0.0.1:5173/login');
    await page.waitForSelector('input[type="email"]');
    await page.evaluate(async () => {
      const urls = performance.getEntriesByType('resource').map(resource => resource.name);
      const load = async name => { const mod = await import(urls.find(url => url.includes('/' + name + '.js?'))); return mod.default ?? mod; };
      const React = await load('react');
      const dom = await load('react-dom_client');
      const router = await load('react-router-dom');
      const { supabase } = await import(urls.find(url => url.includes('/src/lib/supabase.ts')));
      const { useStore } = await import(urls.find(url => url.includes('/src/store/useStore.ts')));
      const { fetchPPMSchedules } = await import(urls.find(url => url.includes('/src/lib/db.ts')));
      window.deletionCalls = [];
      window.deleteError = null;
      window.confirmDeletion = false;
      window.confirmMessage = '';
      window.confirm = message => { window.confirmMessage = message; return window.confirmDeletion; };
      supabase.rpc = async (name, args) => {
        if (name !== 'delete_ppm_schedule') throw new Error('Unexpected RPC');
        window.deletionCalls.push(args.p_schedule_id);
        if (window.deleteError) return { error: { message: window.deleteError } };
        window.archived.add(args.p_schedule_id);
        return { data: null, error: null };
      };
      supabase.from = table => {
        if (table !== 'ppm_schedules') throw new Error('Unexpected table');
        let activeOnly = false;
        const query = { select() { return query; }, is(column, value) { activeOnly = column === 'deleted_at' && value === null; return query; }, order: async () => ({ data: window.scheduleRows.filter(row => !activeOnly || !window.archived.has(row.id)), error: null }) };
        return query;
      };
      window.refreshDeletedPPM = async () => useStore.setState({ ppmSchedules: await fetchPPMSchedules() });
      window.ppmDeletionStore = useStore;
      document.getElementById('root').style.display = 'none';
      const host = document.createElement('div');
      host.id = 'ppm-deletion-test';
      document.body.append(host);
      const root = dom.createRoot(host);
      let sequence = 0;
      window.mountPPMDeletion = async (role, site = 'alpha') => {
        window.archived = new Set();
        window.deleteError = null;
        const schedule = { id: 'schedule-a', siteId: site, title: 'Target maintenance', description: 'Fixture scope', status: 'due', nextDueDate: new Date().toISOString().slice(0, 10), frequencyMonths: 3, serviceHistory: ['2026-10-01'], completionPhotos: [], planDates: [], createdAt: '2026-10-01T00:00:00Z', updatedAt: '2026-10-01T00:00:00Z' };
        window.scheduleRows = [schedule, { ...schedule, id: 'untouched', title: 'Untouched maintenance' }].map(schedule => ({ id: schedule.id, site_id: site, title: schedule.title, description: schedule.description, status: schedule.status, frequency_months: schedule.frequencyMonths, next_due_date: schedule.nextDueDate, service_history: schedule.serviceHistory }));
        useStore.setState({ currentUser: { id: 'fixture-user', role, name: 'Fixture Staff', active: true, siteId: 'alpha', siteIds: ['alpha', 'beta'] }, activeSiteId: site, sites: [{ id: site, name: 'Fixture facility' }], users: [], vendors: [], assets: [], facilityVendorSLAs: [], ppmSchedules: [schedule, { ...schedule, id: 'untouched', title: 'Untouched maintenance' }] });
        const file = ['supervisor', 'admin'].includes(role) ? 'supervisor/PPMRegistry' : 'fm/FMPPM';
        const Component = (await import('/src/pages/' + file + '.tsx')).default;
        root.render(React.createElement(router.MemoryRouter, { key: ++sequence }, React.createElement(Component)));
      };
    });
    const mount = async (role, site) => { await page.evaluate(args => window.mountPPMDeletion(...args), [role, site]); await page.waitForFunction(() => document.querySelector('#ppm-deletion-test')?.textContent.includes('Target maintenance')); };
    const selector = '#ppm-deletion-test button[aria-label="Delete PPM schedule Target maintenance"]';
    await mount('facility_manager', 'alpha');
    await page.waitForSelector(selector);
    await page.click(selector);
    check(await page.evaluate(() => window.deletionCalls.length), 0, 'Cancelling confirmation never calls the API');
    check(await page.evaluate(() => window.confirmMessage.includes('history') && window.confirmMessage.includes('will not be cancelled')), true, 'Confirmation explains history/work-order retention');
    await page.evaluate(() => { window.confirmDeletion = true; window.deleteError = 'Permission denied fixture'; });
    await page.click(selector);
    await page.waitForSelector('#ppm-deletion-test [role="alert"]');
    check(await page.evaluate(() => window.ppmDeletionStore.getState().ppmSchedules.length), 2, 'Failed deletion keeps the schedule visible');
    await page.evaluate(() => { window.deleteError = null; });
    await page.click(selector);
    await page.waitForFunction(() => !document.querySelector('#ppm-deletion-test')?.textContent.includes('Target maintenance'));
    check(await page.evaluate(() => window.ppmDeletionStore.getState().ppmSchedules.map(schedule => schedule.id)), ['untouched'], 'Successful deletion only removes its target');
    await page.evaluate(() => window.refreshDeletedPPM());
    check(await page.evaluate(() => window.ppmDeletionStore.getState().ppmSchedules.map(schedule => schedule.id)), ['untouched'], 'Realtime/refetch excludes archived schedules');
    for (const role of ['supervisor', 'admin']) {
      await mount(role, role === 'supervisor' ? 'beta' : 'gamma');
      await page.waitForSelector(selector);
      check(await page.$(selector) !== null, true, role + ' has the deletion action in the registry');
    }
    for (const [role, site] of [['technician', 'alpha'], ['finance', 'alpha'], ['facility_manager', 'gamma']]) {
      await mount(role, site);
      await new Promise(resolve => setTimeout(resolve, 100));
      check(await page.$(selector), null, role + ' cannot delete an unauthorised schedule');
    }
    console.log(`PASS: ${checks} PPM deletion UI/API checks for confirmation, errors, success, refetch and role/facility controls. Mocked database only.`);
  } finally {
    await browser.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
