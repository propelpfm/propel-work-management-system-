const assert = require('node:assert/strict');
const puppeteer = require('puppeteer');

(async () => {
  const browser = await puppeteer.launch({ headless: true, executablePath: process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', args: ['--no-sandbox'] });
  let checks = 0;
  const check = (value, expected, message) => { assert.deepEqual(value, expected, message); checks++; };
  try {
    const page = await browser.newPage();
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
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
      const { useStore } = await import(performance.getEntriesByType('resource').map(resource => resource.name).find(url => url.includes('/src/store/useStore.ts')));
      document.getElementById('root').style.display = 'none';
      const host = document.createElement('div');
      host.id = 'oversight-test';
      host.className = 'p-4';
      document.body.append(host);
      const root = dom.createRoot(host);
      const sites = ['Alpha', 'Beta', 'Gamma'].map(name => ({ id: name.toLowerCase(), name: name + ' facility', monthlyBudget: 10000, currentMonthSpend: 0, status: 'healthy' }));
      const users = [
        { id: 'tech-a', name: 'Technician Alice', email: 'technician.primary.facility.assignment@example.test', role: 'technician', siteId: 'alpha', siteIds: ['beta'], active: true, trade: 'Electrical' },
        { id: 'tech-b', name: 'Technician Bob', email: 'bob@example.test', role: 'technician', siteId: 'beta', active: true, trade: 'HVAC' },
        { id: 'tech-old', name: 'Technician Inactive', email: 'old@example.test', role: 'technician', siteId: 'gamma', active: false },
        { id: 'fm', name: 'Facility Manager', email: 'fm@example.test', role: 'facility_manager', siteId: 'alpha', active: true },
        { id: 'finance', name: 'Central Finance', email: 'fin@example.test', role: 'finance', active: true },
      ];
      const entry = (requestId, index, role = 'supervisor') => ({ id: 'event-' + index, requestId, userId: role, userName: role === 'finance' ? 'Finance Reviewer' : 'Supervisor Reviewer', userRole: role, department: role, action: 'Action ' + index, comment: 'Full decision comment ' + index, timestamp: '2026-11-01T12:00:00Z', tatHours: 4 });
      const request = (id, siteId, po, count = 1, role = 'supervisor') => ({ id, requestNumber: 'PRP-' + id, siteId, siteName: sites.find(site => site.id === siteId).name, status: 'PO_GENERATED', priority: 'medium', slaBreached: false, description: 'Fixture request', auditTrail: Array.from({ length: count }, (_, index) => entry(id, index, role)), purchaseOrder: po ? { poNumber: po } : undefined });
      const requests = [request('one', 'alpha', 'PO-SHARED', 105), request('two', 'alpha', 'PO-SHARED', 1, 'finance'), request('three', 'beta', 'PO-SHARED'), request('four', 'alpha', '')];
      const checklist = (id, siteId, submittedToAdmin, month) => ({ id, siteId, title: id === 'a-one' ? '<img src=x onerror=alert(1)> inspection' : 'Checklist ' + id, createdAt: month + '-01T12:00:00Z', submittedToAdmin, completedBy: submittedToAdmin ? 'tech-a' : undefined, items: [{ id: 'item', label: 'Safety check', checked: true, value: 'fail', flagged: true, comment: 'Follow up the defect' }] });
      const checklists = [checklist('a-one', 'alpha', true, '2026-11'), checklist('a-two', 'alpha', false, '2026-10'), checklist('b-one', 'beta', true, '2026-11'), checklist('old-site', 'removed-site', false, '2026-10')];
      useStore.setState({ sites, users, requests, checklists, treasury: [], pettyCash: [], ppmSchedules: [], vendors: [], assets: [], facilityVendorSLAs: [] });
      window.fixtureStore = useStore;
      window.fixtureChecklists = checklists;
      window.fixtureSites = sites;
      let sequence = 0;
      window.mountOversight = async (file, role = 'admin', path = '/admin') => {
        useStore.setState({ currentUser: { id: 'test-manager', name: 'Test Manager', role, active: true }, activeSiteId: 'alpha' });
        const Component = (await import('/src/pages/' + file + '.tsx')).default;
        const Tabs = (await import('/src/components/layout/PortalTabs.tsx')).default;
        const h = React.createElement;
        root.render(h(router.MemoryRouter, { key: ++sequence, initialEntries: [path] }, h('main', { className: 'space-y-4' }, h(Tabs), h(Component))));
      };
      window.testGroups = async () => (await import('/src/lib/checklistCompliance.ts')).groupChecklistCompliance(sites, checklists).map(group => ({ id: group.siteId, submitted: group.submitted, pending: group.pending, rate: group.rate }));
    });
    const mount = async (...args) => { await page.evaluate(args => window.mountOversight(...args), args); await page.waitForFunction(() => document.querySelector('#oversight-test main')); await new Promise(resolve => setTimeout(resolve, 100)); };
    const fill = async (selector, value) => { await page.click(selector, { clickCount: 3 }); await page.keyboard.press('Backspace'); if (value) await page.type(selector, value); };
    const assertResponsive = async () => {
      for (const width of [320, 390, 768, 1280]) {
        await page.setViewport({ width, height: 900 });
        check(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1), false, `No page overflow at ${width}px`);
      }
    };
    const groups = await page.evaluate(() => window.testGroups());
    check(groups.find(group => group.id === 'alpha'), { id: 'alpha', submitted: 1, pending: 1, rate: 50 }, 'Facility submission ratio');
    check(groups.find(group => group.id === 'gamma').rate, null, 'No records must not be reported as compliance');
    check(groups.find(group => group.id === 'removed-site').pending, 1, 'Unlisted facility history remains visible');

    await mount('admin/AdminAuditLog', 'admin', '/admin/audit');
    check(await page.$$eval('#oversight-test details > summary', nodes => nodes.filter(node => node.textContent.startsWith('PO number: PO-SHARED')).length), 2, 'Same PO stays separated across facilities');
    check(await page.$$eval('#oversight-test details > summary', nodes => nodes.some(node => node.textContent.includes('Awaiting PO · PRP-four'))), true, 'Requests without a PO remain visible');
    await page.$eval('#oversight-test details > summary', node => node.click());
    check(await page.$eval('#oversight-test details', node => node.open), true, 'PO opens on click');
    check(await page.$eval('#oversight-test details', node => node.querySelectorAll('tbody tr').length), 106, 'All grouped audit rows are retained, including beyond 100');
    check(await page.$eval('#oversight-test details', node => node.innerText.includes('Full decision comment 104')), true, 'Full audit comments remain visible');
    await assertResponsive();
    await fill('input[aria-label="Search audit history"]', 'PO-SHARED');
    check(await page.$$eval('#oversight-test details > summary', nodes => nodes.some(node => node.textContent.includes('Awaiting PO'))), false, 'PO-number search filters groups');
    await fill('input[aria-label="Search audit history"]', '');
    await page.$$eval('button', nodes => nodes.find(node => node.textContent === 'Finance').click());
    check(await page.$$eval('#oversight-test tbody tr', nodes => nodes.length), 1, 'Audit actor-role filter survives PO grouping');

    await mount('shared/ChecklistCompliance', 'supervisor', '/supervisor/checklist-compliance');
    check(await page.$eval('#oversight-test', node => node.innerText.includes('50% submission rate')), true, 'Supervisor can review facility compliance');
    check(await page.$eval('#oversight-test', node => node.innerText.includes('No checklist records')), true, 'Empty facility is explicit');
    check(await page.$$eval('#oversight-test button', nodes => nodes.some(node => /save|submit|approve/i.test(node.textContent))), false, 'Supervisor oversight exposes no submission/approval controls');
    await page.$eval('#oversight-test details > summary', node => node.click());
    await page.$eval('#oversight-test details details > summary', node => node.click());
    check(await page.$eval('#oversight-test', node => node.innerText.includes('Follow up the defect')), true, 'Checklist item evidence remains inspectable');
    await assertResponsive();
    await page.select('#oversight-test select', 'alpha');
    await fill('#oversight-test input[type="month"]', '');
    await page.$eval('#oversight-test input[type="month"]', input => { const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set; setter.call(input, '2026-11'); input.dispatchEvent(new Event('input', { bubbles: true })); });
    check(await page.$eval('#oversight-test', node => node.innerText.includes('100% submission rate')), true, 'Month filter uses selected record-creation month');
    check(await page.$$eval('#oversight-test nav a', nodes => nodes.some(node => node.getAttribute('href') === '/supervisor/checklist-compliance')), true, 'Supervisor has a compliance navigation entry');
    await mount('shared/ChecklistCompliance', 'ict_admin', '/ict');
    check(await page.$eval('#oversight-test', node => node.innerText.includes('not available for this role')), true, 'No new ICT access to operational checklists');

    await mount('shared/PeopleRegistry', 'admin', '/admin/people');
    check(await page.$eval('#oversight-test', node => node.innerText.includes('Technician Alice') && node.innerText.includes('Technician Bob')), true, 'Directory defaults to technicians across sites');
    check(await page.$$eval('#oversight-test nav a', nodes => nodes.some(node => node.getAttribute('href') === '/admin/technicians')), false, 'Separate Admin technicians link removed');
    check(await page.$$eval('#oversight-test select option', nodes => nodes.some(node => node.value === 'procurement') && nodes.some(node => node.value === 'ict_admin')), true, 'Directory role filter includes all staff roles');
    await page.select('#oversight-test select:nth-of-type(1)', 'technician');
    await page.evaluate(() => { const select = [...document.querySelectorAll('#oversight-test label')].find(label => label.textContent.startsWith('Facility')).querySelector('select'); select.value = 'beta'; select.dispatchEvent(new Event('change', { bubbles: true })); });
    check(await page.$eval('#oversight-test', node => node.innerText.includes('Technician Alice') && node.innerText.includes('Technician Bob') && !node.innerText.includes('Central Finance')), true, 'Facility filtering includes secondary assignments');
    await fill('#oversight-test input', 'Electrical');
    check(await page.$eval('#oversight-test', node => node.innerText.includes('Technician Alice') && !node.innerText.includes('Technician Bob')), true, 'Trade search filters the unified directory');
    await assertResponsive();
    await mount('shared/PeopleRegistry', 'admin', '/admin/people?manage=technicians');
    await page.waitForFunction(() => [...document.querySelectorAll('#oversight-test h1')].some(node => node.textContent === 'Technicians'));
    check(await page.$eval('#oversight-test', node => node.innerText.includes('Hide technician management')), true, 'Legacy redirect query opens technician tools in People');

    await mount('admin/AdminReports', 'admin', '/admin/reports');
    await page.evaluate(() => { URL.createObjectURL = blob => { window.reportBlob = blob; return 'blob:fixture'; }; URL.revokeObjectURL = () => {}; HTMLAnchorElement.prototype.click = () => {}; });
    await page.$$eval('#oversight-test button', nodes => nodes.find(node => node.textContent.includes('Download report')).click());
    const html = await page.evaluate(() => window.reportBlob.text());
    check(html.includes('Checklist compliance by facility') && html.includes('Alpha facility') && html.includes('Gamma facility'), true, 'Downloaded report includes facility compliance groups');
    check(html.includes('&lt;img') && !html.includes('<img'), true, 'Downloaded checklist titles are HTML escaped');
    check(errors, [], 'No browser render errors');
    console.log(`PASS: ${checks} oversight checks; browser fixtures and blocked database traffic. No production records changed.`);
  } finally {
    await browser.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
