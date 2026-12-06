const assert = require('node:assert/strict');
const puppeteer = require('puppeteer');

(async () => {
  const browser = await puppeteer.launch({ headless: true, executablePath: process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', args: ['--no-sandbox'] });
  let checks = 0;
  const check = (value, message) => { assert.ok(value, message); checks++; };
  try {
    const page = await browser.newPage();
    await page.setRequestInterception(true);
    page.on('request', request => new URL(request.url()).hostname.endsWith('supabase.co') ? request.abort() : request.continue());
    await page.goto('http://127.0.0.1:5173/login');
    await page.waitForSelector('input[type="email"]');
    await page.evaluate(async () => {
      const urls = performance.getEntriesByType('resource').map(resource => resource.name);
      const load = async name => { const mod = await import(urls.find(url => url.includes('/' + name + '.js?'))); return mod.default ?? mod; };
      const React = await load('react'), dom = await load('react-dom_client');
      const { useStore } = await import(urls.find(url => url.includes('/src/store/useStore.ts')));
      const { supabase } = await import(urls.find(url => url.includes('/src/lib/supabase.ts')));
      const Component = (await import('/src/pages/shared/FinanceAdminRequests.tsx')).default;
      window.requestStore = useStore;
      window.records = []; window.calls = []; window.uploads = []; window.failSave = false; window.zeroSave = false; window.failReview = false;
      const originalFrom = supabase.from.bind(supabase);
      supabase.from = table => table === 'finance_admin_requests' ? { select() { return this; }, order: async () => ({ data: window.records, error: null }) } : originalFrom(table);
      supabase.auth.getUser = async () => ({ data: { user: { id: 'finance-auth' } }, error: null });
      supabase.storage.from = bucket => ({
        upload: async (path, file) => { window.uploads.push({ bucket, path, name: file.name }); return { data: { path }, error: null }; },
        createSignedUrl: async (path, seconds) => { window.signed = { bucket, path, seconds }; return { data: { signedUrl: 'http://127.0.0.1:5173/private-invoice-fixture' }, error: null }; },
      });
      supabase.rpc = async (name, args) => {
        window.calls.push({ name, args });
        if (name === 'submit_finance_admin_request') {
          if (window.failSave) return { data: null, error: { message: 'Fixture request denied' } };
          if (window.zeroSave) return { data: null, error: null };
          const row = { id: args.p_id, request_number: 1, submitted_by: 'finance-auth', submitted_by_name: 'Finance fixture', description: args.p_description, additional_information: args.p_additional_information, category: args.p_category, amount: args.p_amount, vendor_name: args.p_vendor_id ? 'Supplier fixture' : null, attachment_path: args.p_attachment_path, status: 'pending', created_at: '2026-11-09T10:00:00Z', reviewed_at: null, review_note: '' };
          window.records = [row]; return { data: row, error: null };
        }
        if (name === 'review_finance_admin_request') {
          if (window.failReview) return { data: null, error: { message: 'Fixture review denied' } };
          window.records = window.records.map(row => row.id === args.p_id ? { ...row, status: args.p_decision, review_note: args.p_note, reviewed_by_name: 'Admin fixture', reviewed_at: '2026-11-09T11:00:00Z' } : row);
          return { data: window.records.find(row => row.id === args.p_id), error: null };
        }
        throw new Error('Unexpected RPC');
      };
      useStore.setState({ currentUser: { id: 'finance', role: 'finance', name: 'Finance fixture', active: true }, vendors: [{ id: 'supplier', name: 'Supplier fixture' }] });
      document.getElementById('root').style.display = 'none';
      const host = document.createElement('div'); host.id = 'finance-test'; document.body.append(host);
      dom.createRoot(host).render(React.createElement(Component));
    });
    const text = () => page.$eval('#finance-test', node => node.innerText);
    const fillLabel = async (label, value) => page.$$eval('#finance-test label', (nodes, { label, value }) => {
      const node = nodes.find(node => node.querySelector('span')?.textContent === label).querySelector('input,textarea');
      const prototype = node.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
      Object.getOwnPropertyDescriptor(prototype, 'value').set.call(node, value); node.dispatchEvent(new Event('input', { bubbles: true }));
    }, { label, value });
    const click = async label => page.$$eval('#finance-test button', (buttons, label) => buttons.find(button => button.textContent.trim() === label).click(), label);
    const waitText = async value => page.waitForFunction(value => document.querySelector('#finance-test').innerText.includes(value), {}, value);
    const confirmClick = async (label, accept) => {
      const done = new Promise((resolve, reject) => page.once('dialog', dialog => (accept ? dialog.accept() : dialog.dismiss()).then(resolve, reject)));
      await click(label); await done;
    };
    await waitText('No administrative requests');
    check(await page.$$eval('#finance-test button', buttons => !buttons.some(button => button.textContent.trim() === 'Approve')), 'Finance has no approval controls');
    check(await page.$$eval('#finance-test select', selects => [...selects[0].options].map(o => o.textContent).join('|') === 'Propel Expenses|Administrative Cost'), 'Only requested categories');
    await fillLabel('Short description', 'Stationery');
    await fillLabel('Additional information', 'For head office');
    await fillLabel('Invoice amount (NGN)', '3500.50');
    await page.evaluate(() => { window.failSave = true; });
    await click('Submit to Admin'); await waitText('Fixture request denied');
    check(await page.$eval('#finance-test input:not([type="number"]):not([type="file"])', input => input.value === 'Stationery'), 'Failed submission retains description');
    check((await page.$$('#finance-test article')).length === 0, 'No optimistic request on failure');
    await page.evaluate(() => { window.failSave = false; window.zeroSave = true; });
    await click('Submit to Admin'); await waitText('server did not confirm');
    await page.evaluate(() => { window.zeroSave = false; });
    await click('Submit to Admin'); await waitText('FAR-000001 submitted');
    const payload = await page.evaluate(() => window.calls.at(-1).args);
    check(payload.p_amount === 3500.5 && payload.p_attachment_path === null && payload.p_vendor_id === null, 'Amount with optional upload/vendor omitted');
    check(await page.evaluate(() => new Set(window.calls.map(call => call.args.p_id)).size === 1), 'Failed retries reuse request identity');
    check((await page.$$('#finance-test article')).length === 1, 'Saved request appears once');
    for (const width of [320,390,768,1280]) {
      await page.setViewport({ width, height: 900 });
      check(await page.$eval('#finance-test', node => node.scrollWidth <= window.innerWidth), `Fits ${width}px`);
    }
    await page.evaluate(() => window.requestStore.setState({ currentUser: { id: 'admin', role: 'admin', name: 'Admin fixture', active: true } }));
    await waitText('Finance administrative requests'); await waitText('Approve');
    check((await page.$$('#finance-test form')).length === 0, 'Admin cannot submit Finance requests');
    await click('Reject'); await waitText('Enter a reason');
    await confirmClick('Approve', false);
    check(await page.evaluate(() => window.records[0].status === 'pending'), 'Cancelled decision is unchanged');
    await fillLabel('Review note (required for rejection)', 'Budget approved');
    await page.evaluate(() => { window.failReview = true; });
    await confirmClick('Approve', true); await waitText('Fixture review denied');
    check(await page.$eval('#finance-test textarea', node => node.value === 'Budget approved'), 'Review failure retains note');
    await page.evaluate(() => { window.failReview = false; });
    await confirmClick('Approve', true); await waitText('Approved by Admin fixture');
    check(!(await text()).includes('Review note (required'), 'Reviewed requests have no decision controls');
    await page.evaluate(() => window.requestStore.setState({ currentUser: { id: 'finance', role: 'finance', name: 'Finance fixture', active: true } }));
    await waitText('Approved by Admin fixture');
    await fillLabel('Short description', 'Travel expense'); await fillLabel('Invoice amount (NGN)', '9000');
    await page.select('#finance-test form select', 'administrative_cost');
    await page.$$eval('#finance-test form select', nodes => { nodes[1].value = 'supplier'; nodes[1].dispatchEvent(new Event('change', { bubbles: true })); });
    await page.$eval('#finance-test input[type="file"]', input => { const dt = new DataTransfer(); dt.items.add(new File(['invoice'], 'invoice.pdf', { type: 'application/pdf' })); input.files = dt.files; input.dispatchEvent(new Event('change', { bubbles: true })); });
    await click('Submit to Admin'); await waitText('FAR-000001 submitted');
    check(await page.evaluate(() => window.uploads[0].bucket === 'finance-admin-invoices' && window.calls.at(-1).args.p_vendor_id === 'supplier' && window.calls.at(-1).args.p_attachment_path === window.uploads[0].path), 'Private upload and optional vendor');
    await click('Get private invoice link'); await waitText('Open invoice');
    check(await page.evaluate(() => window.signed.seconds === 60 && window.signed.bucket === 'finance-admin-invoices'), 'Short-lived private download link');
    await page.evaluate(() => window.requestStore.setState({ currentUser: { id: 'admin', role: 'admin', name: 'Admin fixture', active: true } }));
    await waitText('Review note (required');
    await fillLabel('Review note (required for rejection)', 'Please provide details');
    await confirmClick('Reject', true); await waitText('Rejected by Admin fixture');
    check((await text()).includes('Please provide details'), 'Rejection reason visible');
    await page.evaluate(() => window.requestStore.setState({ currentUser: { id: 'tech', role: 'technician', name: 'Tech fixture', active: true } }));
    await waitText('You do not have access');
    check(!(await text()).includes('Travel expense'), 'Account switch clears private records');
    console.log(`PASS: ${checks} Finance/Admin workflow and responsive checks. Mocked database and uploads only; no production writes.`);
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
