const assert = require('node:assert/strict');
const puppeteer = require('puppeteer');

const widths = [320, 360, 375, 390, 414, 430, 768, 844, 1024, 1280, 1440];
const cases = [
  ['ict/IctDashboard', 'ict_admin', '/ict'],
  ['admin/AdminAnalytics', 'admin', '/admin'],
  ['admin/AdminRequests', 'admin', '/admin/requests'],
  ['admin/AdminAuditLog', 'admin', '/admin/audit'],
  ['admin/AdminSiteManagement', 'admin', '/admin/sites'],
  ['fm/FMDashboard', 'facility_manager', '/fm'],
  ['fm/CreateRequest', 'facility_manager', '/fm/request/new'],
  ['fm/FMRequests', 'facility_manager', '/fm/requests'],
  ['fm/FMVendors', 'facility_manager', '/fm/vendors'],
  ['fm/FMAssets', 'facility_manager', '/fm/assets'],
  ['fm/FMIncidents', 'facility_manager', '/fm/incidents'],
  ['fm/FMPPM', 'facility_manager', '/fm/ppm'],
  ['procurement/ProcurementDashboard', 'procurement', '/procurement'],
  ['procurement/ProcurementQueue', 'procurement', '/procurement/queue'],
  ['procurement/PurchaseOrders', 'procurement', '/procurement/pos'],
  ['procurement/VendorOnboarding', 'procurement', '/procurement/vendor-onboarding'],
  ['supervisor/SupervisorDashboard', 'supervisor', '/supervisor'],
  ['supervisor/SupervisorApprovals', 'supervisor', '/supervisor/approvals'],
  ['supervisor/PPMRegistry', 'supervisor', '/supervisor/ppm'],
  ['supervisor/ChecklistBuilder', 'supervisor', '/supervisor/checklist-builder'],
  ['finance/FinanceDashboard', 'finance', '/finance'],
  ['finance/PaymentQueue', 'finance', '/finance/payments'],
  ['finance/Reconciliation', 'finance', '/finance/recon'],
  ['finance/FinanceLedger', 'finance', '/finance/ledger'],
  ['technician/TechnicianTasks', 'technician', '/technician/tasks'],
  ['technician/TechnicianDashboard', 'technician', '/technician'],
  ['technician/TechnicianAssets', 'technician', '/technician/assets'],
  ['technician/JobCompletion', 'technician', '/technician/jobs'],
  ['fm/FMChecklists', 'facility_manager', '/fm/checklists'],
  ['fm/FMDailyWalk', 'facility_manager', '/fm/daily-walk'],
  ['fm/FMFacilityInfo', 'facility_manager', '/fm/facility'],
  ['fm/FMPettyCash', 'facility_manager', '/fm/petty-cash'],
  ['fm/FMSLA', 'facility_manager', '/fm/sla'],
  ['fm/FMTechnicians', 'facility_manager', '/fm/technicians'],
  ['admin/AdminReports', 'admin', '/admin/reports'],
  ['admin/AdminTreasury', 'admin', '/admin/treasury'],
  ['admin/AdminUsers', 'admin', '/admin/users'],
  ['admin/AdminVendors', 'admin', '/admin/vendors'],
  ['finance/FinancePettyCash', 'finance', '/finance/petty-cash'],
  ['finance/TreasuryLedger', 'finance', '/finance/treasury'],
  ['finance/FinImport', 'finance', '/finance/import'],
  ['finance/FinConnect', 'finance', '/finance/connect'],
  ['finance/FinanceLedger', 'finance', '/finance/ledger/reports'],
  ['finance/FinanceLedger', 'finance', '/finance/ledger/contacts'],
  ['finance/FinanceLedger', 'finance', '/finance/ledger/journals'],
  ['finance/FinanceLedger', 'finance', '/finance/ledger/lock'],
  ['finance/FinanceLedger', 'finance', '/finance/ledger/import'],
  ['supervisor/SiteRules', 'supervisor', '/supervisor/sites'],
  ['procurement/VendorScorecardPage', 'procurement', '/procurement/scorecard'],
  ['shared/FacilitiesManagement', 'admin', '/admin/facilities'],
  ['shared/PeopleRegistry', 'admin', '/admin/people'],
  ['shared/PeopleRegistry', 'supervisor', '/supervisor/people'],
  ['shared/ChecklistCompliance', 'supervisor', '/supervisor/checklist-compliance'],
  ['shared/SupportTickets', 'ict_admin', '/support'],
  ['shared/FormLibrary', 'facility_manager', '/forms'],
  ['shared/FormFill', 'facility_manager', '/forms/fill/permit-to-work'],
  ['shared/RequestDetail', 'finance', '/request/test-request'],
  ['fm/report/FMReport', 'facility_manager', '/fm/report'],
  ['technician/TechnicianChecklists', 'technician', '/technician/checklists'],
  ['shared/FinanceAdminRequests', 'finance', '/finance/administrative-requests'],
  ['shared/FinanceAdminRequests', 'admin', '/admin/administrative-requests'],
  ['finance/PaymentQueue', 'finance', '/finance/receipts'],
  ['supervisor/SiteRules', 'admin', '/admin/sites'],
  ['supervisor/PPMRegistry', 'admin', '/admin/ppm'],
  ['supervisor/ChecklistBuilder', 'admin', '/admin/checklist-builder'],
  ['shared/FacilitiesManagement', 'supervisor', '/supervisor/facilities'],
  ['admin/AdminUsers', 'ict_admin', '/ict/users'],
  ['shared/PeopleRegistry', 'ict_admin', '/ict/people'],
  ['shared/FacilitiesManagement', 'ict_admin', '/ict/facilities'],
  ['supervisor/SiteRules', 'ict_admin', '/ict/sites'],
  ['supervisor/ChecklistBuilder', 'ict_admin', '/ict/checklist-builder'],
];
const selectedCases = cases.filter(([file]) => !process.env.RESPONSIVE_FILTER || file.includes(process.env.RESPONSIVE_FILTER));

(async () => {
  const browser = await puppeteer.launch({
    headless: true,
    executablePath: process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    args: ['--no-sandbox'],
  });
  let failures = 0;
  let interactions = 0;
  try {
    const page = await browser.newPage();
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    page.on('dialog', dialog => dialog.dismiss());
    await page.setRequestInterception(true);
    page.on('request', request => {
      const url = new URL(request.url());
      if (!url.hostname.endsWith('supabase.co')) return request.continue();
      if (request.method() === 'OPTIONS') return request.respond({ status: 204, headers: { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': request.headers()['access-control-request-headers'] || '*', 'Access-Control-Allow-Methods': 'GET, POST, PATCH, DELETE' } });
      const reads = {
        fm_reports: [],
        facility_budget_categories: [{ id: 'test-category', site_id: 'test-site', name: 'Maintenance and essential infrastructure servicing', active: true }],
        facility_budget_allocations: Array.from({ length: 12 }, (_, index) => ({ id: `allocation-${index}`, category_id: 'test-category', year: new Date().getFullYear(), month: index + 1, amount: 1000000 })),
        facility_budget_payments: [],
      };
      const table = url.pathname.split('/').at(-1);
      if (request.method() === 'GET' && Object.hasOwn(reads, table)) return request.respond({ status: 200, contentType: 'application/json', headers: { 'Access-Control-Allow-Origin': '*' }, body: JSON.stringify(reads[table]) });
      return request.abort();
    });
    await page.goto('http://127.0.0.1:5173/login');
    await page.waitForSelector('input[type="email"]');
    for (const width of widths) {
      await page.setViewport({ width, height: 900 });
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false, `Login overflow at ${width}`);
      assert.equal(await page.evaluate(() => Array.from(document.querySelectorAll('h2')).some(el => el.textContent.includes('Our vision') && el.getBoundingClientRect().width > 0)), true);
    }
    for (const [width, height] of [[320, 568], [390, 844], [844, 390]]) {
      await page.setViewport({ width, height });
      const login = await page.evaluate(() => {
        const screen = document.querySelector('.auth-login');
        screen.scrollTop = 0;
        const email = document.querySelector('input[type="email"]');
        const title = [...document.querySelectorAll('h2')].find(element => element.textContent.includes('Our vision'));
        const priority = innerWidth >= 768 || email.getBoundingClientRect().top < title.getBoundingClientRect().top;
        const formTop = document.querySelector('form').getBoundingClientRect().top;
        const submit = document.querySelector('form button[type="submit"]') || document.querySelector('form button.btn-primary');
        submit.scrollIntoView({ block: 'end' });
        const r = submit.getBoundingClientRect();
        return { priority, formTop, actionVisible: r.top >= 0 && r.bottom <= innerHeight + 1 };
      });
      assert.ok(login.priority && login.formTop >= 0 && login.actionVisible, `Login is prioritised and scrollable at ${width}x${height}`);
    }
    await page.evaluate(async () => {
      const urls = performance.getEntriesByType('resource').map(resource => resource.name);
      const load = async name => {
        const url = urls.find(value => value.includes('/' + name + '.js?'));
        if (!url) throw new Error('Missing module: ' + name);
        const mod = await import(url);
        return mod.default ?? mod;
      };
      window.testReact = await load('react');
      const dom = await load('react-dom_client');
      window.testRouter = await load('react-router-dom');
      window.testStore = (await import(performance.getEntriesByType('resource').map(resource => resource.name).find(url => url.includes('/src/store/useStore.ts')))).useStore;
      document.getElementById('root').style.display = 'none';
      const host = document.createElement('div');
      document.body.append(host);
      window.testRoot = dom.createRoot(host);
    });
    for (const [file, role, path] of selectedCases) {
      const errorStart = errors.length;
      await page.evaluate(async ({ file, role, path }) => {
        const user = { id: 'responsive-test', name: 'Responsive Test', role, siteId: 'test-site', siteIds: ['test-site'], active: true };
        const site = { id: 'test-site', name: 'Test facility with a longer name', monthlyBudget: 100000, currentMonthSpend: 0, status: 'healthy', address: 'Test address', fmId: user.id, contactName: 'Test contact', contactPhone: '', contactEmail: '', size: '', floors: '', units: '', scope: '', siteType: 'Full commercial building — multiple floors', pettyCashEnabled: false, floatLimit: 0, slaExpiryDate: '2027-12-31', createdAt: '2026-01-01T00:00:00Z' };
        const request = { id: 'test-request', requestNumber: 'PRP-TEST-0001', siteId: site.id, siteName: site.name, submittedBy: user.id, submittedByName: user.name, description: 'Repair air conditioning with supporting documentation and a deliberately longer description', priority: 'high', status: 'PAYMENT_PENDING', invoiceAmount: 123456789.99, amountPaid: 40000, internalNote: 'Pay the first instalment after approval.', slaDeadline: '2027-01-01T00:00:00Z', slaBreached: false, createdAt: '2026-11-01T00:00:00Z', updatedAt: '2026-11-01T00:00:00Z', auditTrail: [{ id: 'decision', requestId: 'test-request', userId: user.id, userName: user.name, userRole: role, action: 'Supervisor approved request', comment: 'Approved first instalment', timestamp: '2026-11-01T00:00:00Z' }] };
        const mock = await import('/src/data/mockData.ts');
        request.purchaseOrder = { ...mock.MOCK_REQUESTS.find(item => item.purchaseOrder).purchaseOrder, id: 'test-po', poNumber: 'PO-TEST-0001', requestId: request.id };
        window.testStore.setState({ currentUser: user, activeSiteId: site.id, sites: [site], users: [user, ...mock.MOCK_USERS.filter(item => item.id !== user.id).map(item => ({ ...item, siteId: site.id }))], vendors: mock.MOCK_VENDORS, assets: mock.MOCK_ASSETS.map(item => ({ ...item, siteId: site.id })), checklists: mock.MOCK_CHECKLISTS.map(item => ({ ...item, siteId: site.id })), treasury: mock.MOCK_TREASURY.map(item => ({ ...item, siteId: site.id })), ppmSchedules: [{ id: 'test-ppm', siteId: site.id, title: 'Generator servicing with a deliberately long maintenance description', description: 'Routine servicing and electrical inspection', frequencyMonths: 3, nextDueDate: '2027-01-01', lastDoneDate: '2026-10-01', status: 'scheduled', assignedTo: user.id, createdAt: '2026-01-01', updatedAt: '2026-01-01' }], requests: [request, { ...request, id: 'queued-request', requestNumber: 'PRP-TEST-0002', status: 'PO_GENERATED' }, { ...request, id: 'paid-request', requestNumber: 'PRP-TEST-0003', status: 'PAID', amountPaid: request.invoiceAmount, paidAt: '2026-11-02T00:00:00Z' }] });
        const Component = (await import('/src/pages/' + file + '.tsx')).default;
        const Tabs = (await import('/src/components/layout/PortalTabs.tsx')).default;
        const Header = (await import('/src/components/layout/TopBar.tsx')).default;
        const h = window.testReact.createElement;
        window.mountResponsivePage = (key = '') => window.testRoot.render(h(window.testRouter.MemoryRouter, { key: file + path + key, initialEntries: [path] }, h(window.testRouter.Routes, null,
          h(window.testRouter.Route, { path: file === 'shared/RequestDetail' ? '/request/:id' : file === 'finance/FinanceLedger' ? '/finance/ledger/*' : '*', element: h('div', { className: 'app-shell' }, h('div', { className: 'app-content' }, h(Header, { darkMode: false, onToggleTheme: () => {}, onOpenMenu: () => {} }), h(Tabs), h('main', { className: 'app-main' }, h(Component)))) }))));
        window.mountResponsivePage();
      }, { file, role, path });
      await page.waitForFunction(() => document.querySelector('.app-main')?.innerText.length > 10).catch(error => { throw new Error(file + ': ' + (errors.slice(errorStart).join('; ') || error.message)); });
      for (const width of widths) {
        await page.setViewport({ width, height: 900 });
        await new Promise(resolve => setTimeout(resolve, 200));
        const result = await page.evaluate(() => {
          const main = document.querySelector('.app-main');
          return {
            overflow: document.documentElement.scrollWidth > innerWidth || main.scrollWidth > main.clientWidth + 1,
            offenders: Array.from(main.querySelectorAll('*')).filter(el => {
              const rect = el.getBoundingClientRect();
              return rect.right > main.getBoundingClientRect().right + 1 && getComputedStyle(el).position !== 'fixed';
            }).slice(0, 6).map(el => el.tagName + '.' + el.className),
          };
        });
        if (result.overflow) { failures++; console.error('FAIL', file, width, result.offenders); }
      }
      const actions = await page.evaluate(() => [...new Set([...document.querySelectorAll('.app-main button')].filter(button => !button.disabled && button.getClientRects().length).map(button => (button.textContent.trim() || button.getAttribute('title') || button.getAttribute('aria-label') || '').replace(/\s+/g, ' ')).filter(label => /^(Add|New|Edit|Create|Record|View|Manage|Log|Set|Adjust|Allocate|Assign)\b/i.test(label)))].slice(0, 5));
      for (const [index, action] of actions.entries()) {
        await page.evaluate(index => window.mountResponsivePage('action-' + index), index);
        await new Promise(resolve => setTimeout(resolve, 150));
        const clicked = await page.evaluate(action => {
          const button = [...document.querySelectorAll('.app-main button')].find(button => !button.disabled && (button.textContent.trim() || button.getAttribute('title') || button.getAttribute('aria-label') || '').replace(/\s+/g, ' ') === action);
          if (!button) return false;
          button.click(); return true;
        }, action);
        if (!clicked) continue;
        interactions++;
        for (const [width, height] of [[320, 568], [390, 844], [844, 390], [1280, 900]]) {
          await page.setViewport({ width, height });
          await new Promise(resolve => setTimeout(resolve, 100));
          const problems = await page.evaluate(() => {
            const main = document.querySelector('.app-main');
            const issues = [];
            if (document.documentElement.scrollWidth > innerWidth + 1 || main.scrollWidth > main.clientWidth + 1) issues.push('Page horizontal overflow');
            for (const overlay of document.querySelectorAll('.app-overlay')) if (overlay.parentElement !== document.body) issues.push('Overlay must be portalled outside page layout');
            for (const panel of document.querySelectorAll('.app-overlay > form, .app-overlay > .card')) {
              const r = panel.getBoundingClientRect();
              if (r.left < -1 || r.right > innerWidth + 1 || r.top < -1 || r.bottom > innerHeight + 1) issues.push(`Dialog outside viewport: ${JSON.stringify({ x: r.x, y: r.y, width: r.width, height: r.height, maxHeight: getComputedStyle(panel).maxHeight, margin: getComputedStyle(panel.parentElement).margin, overlay: panel.parentElement.getBoundingClientRect().toJSON() })}`);
            }
            return issues;
          });
          if (problems.length) { failures++; console.error('FAIL interaction', file, action, `${width}x${height}`, problems); }
        }
      }
      if (errors.length > errorStart) { failures++; console.error('Render errors:', file, errors.slice(errorStart)); }
      console.log('Checked', file);
    }
    if (!process.env.RESPONSIVE_FILTER) for (const component of ['DocPreview', 'Lightbox']) {
      await page.evaluate(async component => {
        const Component = (await import('/src/components/shared/' + component + '.tsx')).default;
        const props = component === 'DocPreview' ? { title: 'Purchase order and invoice documentation with a deliberately long descriptive title', html: '<html><body><h1>Local preview fixture</h1></body></html>' } : { alt: 'Large attachment preview', src: 'data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="1600" height="1200"><rect width="1600" height="1200" fill="#6b7c34"/></svg>') };
        window.previewClosed = false;
        const h = window.testReact.createElement;
        window.testRoot.render(h('main', { className: 'app-main' }, h(Component, { ...props, onClose: () => { window.previewClosed = true; window.testRoot.render(h('p', null, 'Closed')); } })));
      }, component);
      await page.waitForSelector('[role="dialog"]');
      for (const [width, height] of [[320, 568], [390, 844], [844, 390], [1280, 900]]) {
        await page.setViewport({ width, height });
        await new Promise(resolve => setTimeout(resolve, 150));
        const outside = await page.evaluate(() => [...document.querySelectorAll('[role="dialog"] button, [role="dialog"] iframe, [role="dialog"] img')].some(element => { const r = element.getBoundingClientRect(); return r.left < -1 || r.right > innerWidth + 1 || r.top < -1 || r.bottom > innerHeight + 1; }));
        if (outside) { failures++; console.error('FAIL preview', component, width, height); }
      }
      const close = await page.$('[role="dialog"] button[aria-label="Close"]') || (await page.$$('[role="dialog"] button')).at(-1);
      await close.click();
      assert.equal(await page.evaluate(() => window.previewClosed), true, component + ' closes');
      console.log('Checked shared', component);
    }
    assert.equal(failures, 0, `${failures} responsive checks failed`);
    console.log(`PASS: login and ${selectedCases.length} page layouts at ${widths.join(', ')}px; ${interactions} opened action states at phone/landscape/desktop sizes. Database requests blocked.`);
  } finally {
    await browser.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
