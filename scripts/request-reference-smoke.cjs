const assert = require('node:assert/strict');
const puppeteer = require('puppeteer');

(async () => {
  const browser = await puppeteer.launch({ headless: true, executablePath: process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', args: ['--no-sandbox'] });
  try {
    const page = await browser.newPage();
    await page.setRequestInterception(true);
    page.on('request', request => new URL(request.url()).hostname.endsWith('supabase.co') ? request.abort() : request.continue());
    await page.goto('http://127.0.0.1:5173/login');
    await page.waitForSelector('input[type="email"]');
    const result = await page.evaluate(async () => {
      const { useStore } = await import(performance.getEntriesByType('resource').map(resource => resource.name).find(url => url.includes('/src/store/useStore.ts')));
      const { supabase } = await import('/src/lib/supabase.ts');
      const actor = { id: 'fixture-procurement', name: 'Fixture Procurement', role: 'procurement', active: true };
      const po = { id: 'original-po', poNumber: 'PO-FIXTURE-0007', requestId: 'fixture-request', vendorId: 'vendor', description: 'Fixture scope', amount: 100, generatedBy: actor.name, generatedAt: '2026-11-01T12:00:00Z' };
      const request = { id: 'fixture-request', requestNumber: 'PRP-FIXTURE-0042', siteId: 'site', siteName: 'Fixture site', vendorId: 'vendor', description: 'Fixture scope', invoiceAmount: 100, status: 'PAYMENT_PENDING', purchaseOrder: po, auditTrail: [], updatedAt: '2026-11-01T12:00:00Z' };
      const originalRpc = supabase.rpc;
      const originalFrom = supabase.from;
      window.referenceFixture = { request, po, actor };
      let numberAllocations = 0;
      supabase.rpc = async name => {
        if (name === 'generate_po_number') { numberAllocations++; return { data: 'PO-DIFFERENT-9999', error: null }; }
        if (name === 'ensure_request_po') return { data: { id: request.id, request_number: request.requestNumber, site_id: request.siteId, site_name: request.siteName, status: request.status, purchase_order: po, audit_trail: [], updated_at: request.updatedAt }, error: null };
        throw new Error('Unexpected RPC');
      };
      supabase.from = () => ({ update: () => ({ eq: async () => ({ error: null }) }) });
      useStore.setState({ users: [actor], requests: [request], vendors: [] });
      await useStore.getState().generatePO(request.id, actor.id);
      const saved = useStore.getState().requests[0];
      supabase.rpc = originalRpc;
      supabase.from = originalFrom;
      return { requestNumber: saved.requestNumber, poNumber: saved.purchaseOrder.poNumber, status: saved.status, numberAllocations };
    });
    assert.equal(result.requestNumber, 'PRP-FIXTURE-0042', 'FM request reference must survive PO operations');
    assert.equal(result.poNumber, 'PO-FIXTURE-0007', 'Retry must not replace an existing PO number');
    assert.equal(result.status, 'PAYMENT_PENDING', 'Retry must not regress an approved request');
    assert.equal(result.numberAllocations, 0, 'Client must not allocate another PO number');
    await page.evaluate(async () => {
      const urls = performance.getEntriesByType('resource').map(resource => resource.name);
      const load = async name => { const mod = await import(urls.find(url => url.includes('/' + name + '.js?'))); return mod.default ?? mod; };
      const React = await load('react');
      const dom = await load('react-dom_client');
      const router = await load('react-router-dom');
      const { useStore } = await import(performance.getEntriesByType('resource').map(resource => resource.name).find(url => url.includes('/src/store/useStore.ts')));
      document.getElementById('root').style.display = 'none';
      const host = document.createElement('div');
      host.id = 'reference-test';
      document.body.append(host);
      const root = dom.createRoot(host);
      let sequence = 0;
      window.mountReferences = async (file, role, status) => {
        const { request, po, actor } = window.referenceFixture;
        const currentUser = { id: role, name: 'Fixture ' + role, role, active: true, siteId: 'site', siteIds: ['site'] };
        const trail = ['procurement', 'supervisor', 'finance'].map((userRole, index) => ({ id: 'history-' + index, requestId: request.id, userId: userRole, userName: 'Fixture ' + userRole, userRole, action: 'Recorded workflow action', timestamp: '2026-11-01T12:00:00Z' }));
        useStore.setState({ currentUser, activeSiteId: 'site', users: [actor, currentUser], sites: [{ id: 'site', name: 'Fixture site', monthlyBudget: 1000, currentMonthSpend: 0 }], requests: [{ ...request, status, priority: 'medium', submittedBy: currentUser.id, submittedByName: currentUser.name, auditTrail: trail, slaDeadline: '2027-01-01T12:00:00Z', createdAt: '2026-11-01T12:00:00Z', purchaseOrder: po }], vendors: [], checklists: [] });
        const Component = (await import('/src/pages/' + file + '.tsx')).default;
        const h = React.createElement;
        root.render(h(router.MemoryRouter, { key: ++sequence, initialEntries: [role === 'finance' ? '/finance/payments' : '/fixture'] }, h('div', { 'data-reference-view': file }, h(Component))));
      };
    });
    for (const [file, role, status] of [
      ['fm/FMRequests', 'facility_manager', 'PAYMENT_PENDING'],
      ['procurement/ProcurementQueue', 'procurement', 'PROCUREMENT_REVIEW'],
      ['supervisor/SupervisorApprovals', 'supervisor', 'PO_GENERATED'],
      ['finance/PaymentQueue', 'finance', 'PAYMENT_PENDING'],
      ['admin/AdminRequests', 'admin', 'PAYMENT_PENDING'],
      ['admin/AdminAuditLog', 'admin', 'PAYMENT_PENDING'],
    ]) {
      await page.evaluate(args => window.mountReferences(...args), [file, role, status]);
      await page.waitForFunction(file => { const text = document.querySelector(`[data-reference-view="${file}"]`)?.textContent ?? ''; return text.includes('Request ref:') && text.includes('PO number:') && text.includes('PRP-FIXTURE-0042') && text.includes('PO-FIXTURE-0007'); }, {}, file).catch(async error => { throw new Error(`${file}: ${await page.$eval('#reference-test', node => node.textContent.slice(0, 800))} (${error.message})`); });
      if (file === 'admin/AdminAuditLog') {
        assert.equal(await page.$$eval('#reference-test tbody tr', rows => rows.length === 3 && rows.every(row => row.textContent.includes('PRP-FIXTURE-0042') && row.textContent.includes('PO-FIXTURE-0007'))), true, 'Every audit actor displays both unchanged references');
      }
    }
    await page.evaluate(() => window.mountReferences('procurement/PurchaseOrders', 'procurement', 'PO_GENERATED'));
    await page.waitForSelector('[aria-label="Edit PO-FIXTURE-0007"]');
    await page.click('[aria-label="Edit PO-FIXTURE-0007"]');
    await page.waitForSelector('.app-overlay label input');
    assert.equal(await page.$eval('.app-overlay', overlay => overlay.parentElement === document.body), true, 'PO dialog is outside page layout containers');
    assert.equal(await page.$$eval('.app-overlay label', labels => labels.find(label => label.textContent.startsWith('PO number')).querySelector('input').readOnly), true, 'PO editing cannot renumber the issued document');
    console.log('PASS: repeated generation preserves identity and stage; FM, Procurement, Supervisor, Finance and Admin display the same two references; PO number is read-only. Database traffic blocked.');
  } finally {
    await browser.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
