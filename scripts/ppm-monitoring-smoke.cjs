const assert = require('node:assert/strict');
const puppeteer = require('puppeteer');

(async () => {
  const browser = await puppeteer.launch({ headless: true, executablePath: process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', args: ['--no-sandbox'] });
  let checks = 0;
  const check = (value, message) => { assert.ok(value, message); checks++; };
  try {
    const page = await browser.newPage();
    await page.emulateTimezone(process.env.PPM_TIMEZONE || 'Africa/Lagos');
    await page.setRequestInterception(true);
    page.on('request', request => new URL(request.url()).hostname.endsWith('supabase.co') ? request.abort() : request.continue());
    await page.goto('http://127.0.0.1:5173/login');
    await page.waitForSelector('input[type="email"]');
    await page.evaluate(async () => {
      const urls = performance.getEntriesByType('resource').map(resource => resource.name);
      const load = async name => { const mod = await import(urls.find(url => url.includes('/' + name + '.js?'))); return mod.default ?? mod; };
      const React = await load('react'), dom = await load('react-dom_client'), { MemoryRouter } = await load('react-router-dom');
      const { useStore } = await import(urls.find(url => url.includes('/src/store/useStore.ts')));
      const helpers = await import('/src/lib/ppmMonitoring.ts');
      const Supervisor = (await import('/src/pages/supervisor/SupervisorDashboard.tsx')).default;
      const Monitoring = (await import('/src/components/shared/PPMMonitoring.tsx')).default;
      const FM = (await import('/src/pages/fm/FMDashboard.tsx')).default;
      const Registry = (await import('/src/pages/supervisor/PPMRegistry.tsx')).default;
      const FMPPM = (await import('/src/pages/fm/FMPPM.tsx')).default;
      const RealDate = Date;
      window.clockMs = new RealDate('2026-01-01T23:59:00+01:00').getTime();
      window.Date = class extends RealDate { constructor(...args) { super(...(args.length ? args : [window.clockMs])); } static now() { return window.clockMs; } };
      window.ppmTimers = new Map();
      const interval = window.setInterval.bind(window), clear = window.clearInterval.bind(window);
      window.setInterval = (callback, delay, ...args) => { const id = interval(callback, delay, ...args); if (delay === 60000) window.ppmTimers.set(id, callback); return id; };
      window.clearInterval = id => { window.ppmTimers.delete(id); clear(id); };
      window.tick = () => window.ppmTimers.forEach(callback => callback());
      const base = { siteId: 'alpha', description: 'Maintenance scope', frequencyMonths: 3, status: 'scheduled', createdAt: '2025-01-01', updatedAt: '2025-01-01' };
      const schedules = [
        { id: 'overdue', title: 'Generator late', nextDueDate: '2025-12-31' },
        { id: 'today', title: 'Pump today', nextDueDate: '2026-01-01' },
        { id: 'tomorrow', title: 'Lift tomorrow', nextDueDate: '2026-01-02' },
        { id: 'threshold', title: 'Threshold task', nextDueDate: '2026-02-01' },
        { id: 'future', title: 'Future task', nextDueDate: '2026-03-01', status: 'overdue' },
        { id: 'done', title: 'Completed task', nextDueDate: '2025-12-01', status: 'completed', lastCompletedDate: '2025-12-01' },
        { id: 'deferred', title: 'Deferred task', nextDueDate: '2026-01-10', status: 'deferred', deferralReason: 'Access required' },
        { id: 'secondary', title: 'Secondary task', siteId: 'beta', nextDueDate: '2026-02-01' },
        { id: 'assigned', title: 'Direct responsibility', siteId: 'gamma', assignedTo: 'supervisor', nextDueDate: '2026-02-01' },
        { id: 'foreign', title: 'Not overseen', siteId: 'gamma', nextDueDate: '2026-02-01' },
        { id: 'missing', title: 'No due date', nextDueDate: '' },
      ].map(row => ({ ...base, ...row }));
      window.ppmStore = useStore; window.ppmHelpers = helpers;
      useStore.setState({ currentUser: { id: 'supervisor', role: 'supervisor', name: 'Fixture Supervisor', siteId: 'alpha', siteIds: ['alpha','beta'], active: true }, sites: ['alpha','beta','gamma'].map(id => ({ id, name: `${id} facility`, monthlyBudget: 10000 })), requests: [], users: [], assets: [], vendors: [], ppmSchedules: schedules, pettyCash: [], facilityVendorSLAs: [], checklists: [], checklistTemplates: [], getBudgetSummaries: () => [] });
      window.snapshot = JSON.stringify(schedules);
      document.getElementById('root').style.display = 'none';
      const host = document.createElement('div'); host.id = 'ppm-test'; document.body.append(host);
      const root = dom.createRoot(host);
      window.mountPPM = type => root.render(React.createElement(MemoryRouter, null, React.createElement(type === 'fm' ? FM : type === 'fm-schedules' ? FMPPM : type === 'registry' ? Registry : type === 'monitor' ? Monitoring : Supervisor, { key: type })));
      window.mountPPM('supervisor');
    });
    await page.waitForFunction(() => document.querySelector('#ppm-test').innerText.includes('Supervisor dashboard'));
    check(!(await page.$('[aria-label="PPM schedule monitoring"]')), 'Supervisor overview does not display the removed monitoring panel');
    check((await page.$eval('#ppm-test', node => node.innerText)).includes('Approval queue'), 'Supervisor overview retains its approval queue');
    await page.evaluate(() => window.mountPPM('monitor'));
    await page.waitForSelector('[data-ppm-id="overdue"]');
    const state = id => page.$eval(`[data-ppm-id="${id}"]`, node => node.dataset.ppmState);
    const rowText = id => page.$eval(`[data-ppm-id="${id}"]`, node => node.innerText);
    const filter = async label => page.$$eval('[aria-label="PPM status filters"] button', (buttons, label) => buttons.find(button => button.textContent.startsWith(label + ' ·')).click(), label);
    check(await state('overdue') === 'overdue' && (await rowText('overdue')).includes('1 day overdue'), 'Overdue date overrides stale stored status');
    check(await state('today') === 'due' && (await rowText('today')).includes('due today'), 'Due today is amber');
    check((await rowText('today')).includes('01 Jan 2026'), 'Date-only display does not shift to the preceding day');
    check((await rowText('tomorrow')).includes('due tomorrow'), 'Tomorrow countdown');
    check(await state('threshold') === 'scheduled', '31-day deadline starts green');
    check(await state('future') === 'scheduled', 'Future date overrides stale overdue status');
    check(await state('done') === 'completed' && !(await rowText('done')).includes('overdue'), 'Completed tasks never become overdue');
    check(await state('deferred') === 'deferred', 'Deferred status remains distinct');
    check(await state('missing') === 'unscheduled', 'Missing dates require attention, not green status');
    check(await page.$('[data-ppm-id="assigned"]'), 'Directly assigned responsibility included outside facility assignments');
    check(await page.$('[data-ppm-id="secondary"]'), 'Additional assigned facility included');
    check(!(await page.$('[data-ppm-id="foreign"]')), 'Other facility task excluded');
    check(await page.$eval('[data-ppm-id="overdue"]', node => node.classList.contains('border-red-500')), 'Red indicator');
    check(await page.$eval('[data-ppm-id="today"]', node => node.classList.contains('border-amber-500')), 'Amber indicator');
    check(await page.$eval('[data-ppm-id="threshold"]', node => node.classList.contains('border-emerald-500')), 'Green indicator');
    await filter('Completed');
    check((await page.$$('[data-ppm-id]')).length === 1 && await page.$('[data-ppm-id="done"]'), 'Completed filter');
    await filter('Due today');
    check((await page.$$('[data-ppm-id]')).length === 1 && await page.$('[data-ppm-id="today"]'), 'Due-today filter');
    await filter('All');
    await page.select('[aria-label="PPM facility"]', 'beta');
    check((await page.$$('[data-ppm-id]')).length === 1 && await page.$('[data-ppm-id="secondary"]'), 'Facility filter');
    await page.select('[aria-label="PPM facility"]', 'all');
    await page.evaluate(() => { window.clockMs += 120000; window.tick(); });
    await page.waitForFunction(() => document.querySelector('[data-ppm-id="today"]').dataset.ppmState === 'overdue');
    check(await state('threshold') === 'due', 'Minute timer crosses 31-to-30-day warning boundary');
    check((await rowText('tomorrow')).includes('due today'), 'Timer updates countdown after midnight');
    check(await page.$$eval('[aria-label="PPM status filters"] button', buttons => buttons.find(button => button.textContent.startsWith('Overdue ·')).textContent.includes('2')), 'Status totals update with clock');
    await page.evaluate(() => { window.clockMs += 86400000; window.dispatchEvent(new Event('focus')); });
    await page.waitForFunction(() => document.querySelector('[data-ppm-id="tomorrow"]').dataset.ppmState === 'overdue');
    check((await rowText('today')).includes('2 days overdue'), 'Tab-return refresh');
    check(await page.evaluate(() => JSON.stringify(window.ppmStore.getState().ppmSchedules) === window.snapshot), 'Monitoring never rewrites or duplicates maintenance records');
    await page.evaluate(() => { window.ppmStore.setState({ ppmSchedules: window.ppmStore.getState().ppmSchedules.map(row => row.id === 'overdue' ? { ...row, status: 'completed' } : row) }); });
    await page.waitForFunction(() => document.querySelector('[data-ppm-id="overdue"]').dataset.ppmState === 'completed');
    check(await state('overdue') === 'completed', 'Existing store subscription updates monitoring');
    for (const width of [320,390,768,1280]) {
      await page.setViewport({ width, height: 900 });
      check(await page.$eval('[aria-label="PPM schedule monitoring"]', node => node.scrollWidth <= window.innerWidth), `Monitoring fits ${width}px`);
    }
    await page.evaluate(() => { window.ppmStore.setState({ currentUser: { id: 'supervisor', role: 'supervisor', active: true, name: 'Global Supervisor' } }); });
    await page.waitForSelector('[data-ppm-id="foreign"]');
    check(await page.$('[data-ppm-id="foreign"]'), 'Unassigned supervisor retains existing global oversight');
    await page.evaluate(() => { window.ppmStore.setState({ currentUser: { id: 'fm', role: 'facility_manager', siteId: 'alpha', active: true }, activeSiteId: 'alpha' }); window.mountPPM('fm'); });
    await page.waitForSelector('[data-ppm-id="today"]');
    check(!(await page.$('[data-ppm-id="secondary"]')), 'FM panel remains selected-facility scoped');
    check(await state('today') === 'overdue', 'FM shares live status logic');
    check((await rowText('today')).includes('2 days overdue'), 'FM shares countdown logic');
    await page.evaluate(() => window.ppmStore.setState({ activeSiteId: 'beta' }));
    await page.waitForSelector('[data-ppm-id="secondary"]');
    check(!(await page.$('[data-ppm-id="today"]')), 'FM facility switching re-scopes panel');
    await page.evaluate(() => { window.ppmStore.setState({ currentUser: { id: 'supervisor', role: 'supervisor', name: 'Supervisor', siteIds: ['alpha'], active: true } }); window.mountPPM('registry'); });
    await page.waitForFunction(() => document.querySelector('#ppm-test').innerText.includes('PPM registry'));
    check(!(await page.$eval('#ppm-test', node => node.innerText)).includes('Secondary task'), 'Registry uses same oversight scope');
    check((await page.$eval('#ppm-test', node => node.innerText)).includes('2 days overdue'), 'Registry shares countdowns');
    const registryColours = await page.evaluate(() => ['today','threshold','future','done'].map(id => {
      const card = document.querySelector(`[data-ppm-registry-id="${id}"]`);
      if (!card) return null;
      const style = getComputedStyle(card), countdown = getComputedStyle(card.querySelector('[data-ppm-countdown]'));
      return { id, border: style.borderLeftColor, width: style.borderLeftWidth, text: countdown.color };
    }));
    check(registryColours.every(row => row && row.width === '5px'), 'Supervisor registry tasks have the same visible 5px status spine as FM cards');
    check(registryColours[0].border === 'rgb(239, 68, 68)' && registryColours[0].text === 'rgb(220, 38, 38)', 'Supervisor overdue border and countdown are red');
    check(registryColours[1].border === 'rgb(245, 158, 11)' && registryColours[1].text === 'rgb(217, 119, 6)', 'Supervisor approaching-due border and countdown are amber');
    check(registryColours[2].border === 'rgb(16, 185, 129)' && registryColours[3].border === 'rgb(16, 185, 129)', 'Supervisor scheduled and completed tasks are green');
    await page.evaluate(() => { window.savedRegistryClock = window.clockMs; window.clockMs = new Date('2026-02-01T12:00:00+01:00').getTime(); window.tick(); });
    await page.waitForFunction(() => document.querySelector('[data-ppm-registry-id="future"]').dataset.ppmState === 'due');
    check(await page.$eval('[data-ppm-registry-id="future"]', card => getComputedStyle(card).borderLeftColor === 'rgb(245, 158, 11)' && getComputedStyle(card.querySelector('[data-ppm-countdown]')).color === 'rgb(217, 119, 6)'), 'Supervisor registry colours update with the timer without refresh');
    await page.evaluate(() => { window.clockMs = window.savedRegistryClock; window.dispatchEvent(new Event('focus')); });
    await page.waitForFunction(() => document.querySelector('[data-ppm-registry-id="future"]').dataset.ppmState === 'scheduled');
    for (const width of [320,390,768,1280]) {
      await page.setViewport({ width, height: 900 });
      check(await page.$eval('#ppm-test', node => node.scrollWidth <= window.innerWidth), `Supervisor registry fits ${width}px`);
    }
    await page.evaluate(() => { window.ppmStore.setState({ currentUser: { id: 'fm', role: 'facility_manager', name: 'FM', siteId: 'alpha', active: true }, activeSiteId: 'alpha' }); window.mountPPM('fm-schedules'); });
    await page.waitForFunction(() => [...document.querySelectorAll('#ppm-test .card')].some(node => node.querySelector('p')?.textContent === 'Future task' && node.classList.contains('border-emerald-500')));
    const scheduledBefore = await page.$$eval('#ppm-test button.chip', buttons => buttons.find(button => button.textContent.startsWith('Scheduled ·')).textContent);
    await page.evaluate(() => { window.clockMs += 30 * 86400000; window.tick(); });
    await page.waitForFunction(() => [...document.querySelectorAll('#ppm-test .card')].some(node => node.querySelector('p')?.textContent === 'Future task' && node.classList.contains('border-amber-500')));
    check(await page.$$eval('#ppm-test .card', cards => cards.find(node => node.querySelector('p')?.textContent === 'Future task').innerText.includes('in 27 days')), 'Existing FM schedule rows refresh countdown and colour');
    check(await page.$$eval('#ppm-test button.chip', (buttons, before) => buttons.find(button => button.textContent.startsWith('Scheduled ·')).textContent !== before, scheduledBefore), 'Existing FM memoised filter totals refresh with clock');
    const helpers = await page.evaluate(() => {
      const h = window.ppmHelpers;
      return { beforeMidnight: h.countdown('2026-01-01', new Date('2026-01-01T22:59:59Z')), afterMidnight: h.countdown('2026-01-01', new Date('2026-01-01T23:00:00Z')), nigeriaDate: h.ppmToday(new Date('2026-01-01T23:00:00Z')), nigeriaDisplay: h.formatPPMDate('2026-01-01T23:00:00Z'), leap: h.daysUntil('2028-03-01', new Date(2028,1,28,12)), dst: h.daysUntil('2026-03-09', new Date(2026,2,7,12)), invalid: h.countdown('bad'), inactive: h.supervisedPPMSchedules(window.ppmStore.getState().ppmSchedules,{ id:'supervisor',role:'supervisor',active:false }).length, foreignRole: h.supervisedPPMSchedules(window.ppmStore.getState().ppmSchedules,{ id:'tech',role:'technician' }).length };
    });
    check(helpers.beforeMidnight === 'due today' && helpers.afterMidnight === '1 day overdue', 'Countdown changes precisely at Nigerian midnight, regardless of device timezone');
    check(helpers.nigeriaDate === '2026-01-02' && helpers.nigeriaDisplay === '02 Jan 2026', 'Nigerian date and timestamp display use WAT');
    check(helpers.leap === 2 && helpers.dst === 2, 'Calendar-day arithmetic across leap days and DST');
    check(helpers.invalid === 'Due date not set' && helpers.inactive === 0 && helpers.foreignRole === 0, 'Invalid dates and role guards');
    await page.evaluate(() => { window.ppmStore.setState({ ppmSchedules: [] }); window.mountPPM('monitor'); });
    await page.waitForFunction(() => document.querySelector('#ppm-test').innerText.includes('No PPM schedules in your oversight scope.'));
    check(true, 'Empty-state guidance');
    console.log(`PASS: ${checks} shared FM/Supervisor PPM monitoring, countdown rollover, scope, status, registry and responsive checks (${process.env.PPM_TIMEZONE || 'Africa/Lagos'}). Mocked store; Supabase requests blocked.`);
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
