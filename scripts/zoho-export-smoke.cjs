const assert = require('node:assert/strict');
const puppeteer = require('puppeteer');

const parse = text => text.replace(/^\uFEFF/, '').split('\n').map(line => [...line.matchAll(/"((?:[^"]|"")*)"/g)].map(match => match[1].replace(/""/g, '"')));

(async () => {
  const browser = await puppeteer.launch({ headless: true, executablePath: process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', args: ['--no-sandbox'] });
  let checks = 0;
  const check = (value, message) => { assert.ok(value, message); checks++; };
  try {
    const page = await browser.newPage();
    await page.emulateTimezone(process.env.ZOHO_TIMEZONE || 'America/Los_Angeles');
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
      const Component = (await import('/src/pages/finance/FinImport.tsx')).default;
      const fixtures = {
        facility_budget_categories: [{ id: 'cat', site_id: 'osd', name: 'HVAC', active: true, account_id: 'acc_6030' }],
        facility_budget_allocations: [],
        facility_budget_payments: [
          { id: 'aaaaaaaa-1111-4000-8000-000000000001', request_id: 'r1', category_id: 'cat', site_id: 'osd', paid_on: '2026-10-20', gross_amount: '400000', tax_amount: '20000', net_amount: '380000', reference: 'TRF-001', recorded_by: 'fin' },
          { id: 'bbbbbbbb-2222-4000-8000-000000000002', request_id: 'r1', category_id: 'cat', site_id: 'osd', paid_on: '2026-11-05', gross_amount: '325000', tax_amount: '16250', net_amount: '308750', reference: 'TRF-002, "split"', recorded_by: 'fin' },
          { id: 'cccccccc-3333-4000-8000-000000000003', request_id: 'r2', category_id: 'cat', site_id: 'osd', paid_on: '2026-11-03', gross_amount: '50000', tax_amount: '0', net_amount: '50000', reference: 'TRF-003', recorded_by: 'fin' },
        ],
      };
      const query = data => { const result = Promise.resolve({ data, error: null }); return { select() { return this; }, order() { return result; }, then: (ok, fail) => result.then(ok, fail) }; };
      const originalFrom = supabase.from.bind(supabase);
      supabase.from = table => (table in fixtures ? query(fixtures[table]) : originalFrom(table));
      window.csv = [];
      URL.createObjectURL = blob => { window.csv.push(blob.text()); return 'blob:fixture'; };
      URL.revokeObjectURL = () => {};
      HTMLAnchorElement.prototype.click = function () { window.lastName = this.download; };
      const base = { siteId: 'osd', status: 'PAYMENT_PENDING', priority: 'medium', createdAt: '2026-10-01T10:00:00Z', auditTrail: [] };
      useStore.setState({
        currentUser: { id: 'fin', role: 'finance', name: 'Finance fixture', active: true },
        sites: [{ id: 'osd', name: 'OSD Operation' }],
        vendors: [{ id: 'v1', name: 'Sembory Building Consult' }, { id: 'v2', name: 'Segun Ameh' }],
        finAccounts: [{ id: 'acc_6030', code: '6030', name: 'Repairs and maintenance', type: 'Expense' }],
        finJournalEntries: [], finJournalLines: [], finDocuments: [],
        requests: [
          { ...base, id: 'r1', requestNumber: 'PRP-OSD-1026-0001', description: 'AC servicing', invoiceAmount: 800000, budgetCategoryId: 'cat', vendorId: 'v1', purchaseOrder: { id: 'po1', poNumber: 'OSD-PO-00146', requestId: 'r1', vendorId: 'v1', description: 'AC servicing, "full scope"', amount: 800000, generatedBy: 'Proc', generatedAt: '2026-10-17T23:30:00Z' } },
          { ...base, id: 'r2', status: 'PAID', requestNumber: 'PRP-OSD-1026-0002', description: 'Plumbing', invoiceAmount: 50000, budgetCategoryId: 'cat', vendorId: 'v2' },
          { ...base, id: 'r3', status: 'PROCUREMENT_REVIEW', requestNumber: 'PRP-OSD-1026-0003', description: 'Not approved', invoiceAmount: 9000, vendorId: 'v2' },
          { ...base, id: 'r4', status: 'REJECTED', requestNumber: 'PRP-OSD-1026-0004', description: 'Rejected', invoiceAmount: 7000, vendorId: 'v2' },
        ],
      });
      document.getElementById('root').style.display = 'none';
      const host = document.createElement('div'); host.id = 'zoho-test'; document.body.append(host);
      dom.createRoot(host).render(React.createElement(Component));
    });
    const button = async prefix => page.waitForFunction(prefix => [...document.querySelectorAll('#zoho-test button')].find(b => b.textContent.startsWith(prefix) && !b.disabled), {}, prefix);
    const download = async prefix => {
      await button(prefix);
      const before = await page.evaluate(() => window.csv.length);
      await page.$$eval('#zoho-test button', (buttons, prefix) => buttons.find(b => b.textContent.startsWith(prefix)).click(), prefix);
      await page.waitForFunction(count => window.csv.length > count, {}, before);
      return { rows: parse(await page.evaluate(() => window.csv[window.csv.length - 1])), name: await page.evaluate(() => window.lastName) };
    };
    await page.waitForFunction(() => document.querySelector('#zoho-test').innerText.includes('Export for Zoho Books'));
    const bills = await download('1. Bills');
    const header = bills.rows[0], col = name => header.indexOf(name);
    check(bills.name.startsWith('zoho-bills-'), 'Bills file is named for Zoho');
    check(bills.rows.length === 3, 'Only approved/paid POs become bills; unapproved and rejected requests excluded');
    const b1 = bills.rows.find(r => r[col('Bill Number')] === 'OSD-PO-00146');
    check(b1 && b1[col('Total')] === '800000' && b1[col('Vendor Name')] === 'Sembory Building Consult', 'Part-paid PO is one bill for its full amount');
    check(b1[col('Bill Date')] === '2026-10-18', 'Bill date is the PO issue date in Nigeria time, regardless of device timezone');
    check(b1[col('Description')] === 'AC servicing, "full scope"' && b1[col('Account')] === 'Repairs and maintenance', 'Quoted descriptions and mapped GL account export correctly');
    check(bills.rows.some(r => r[col('Bill Number')] === 'PRP-OSD-1026-0002'), 'Bills without a PO fall back to the request reference');

    const payments = await download('2. Payments made');
    const ph = payments.rows[0], pc = name => ph.indexOf(name);
    check(payments.rows.length === 4, 'Every instalment exports as a payment');
    const p1 = payments.rows.filter(r => r[pc('Bill Number')] === 'OSD-PO-00146');
    check(p1.length === 2, 'Both part payments are applied to the same bill');
    check(p1[0][pc('Amount')] === '380000' && p1[0][pc('Withholding Tax')] === '20000' && p1[0][pc('Amount Applied to Bill')] === '400000', 'Payment shows cash paid, WHT and gross applied to the bill');
    check(p1.reduce((s, r) => s + Number(r[pc('Amount Applied to Bill')]), 0) === 725000, 'Applied payments leave the correct bill balance');
    check(p1[1][pc('Reference Number')] === 'TRF-002, "split"', 'Bank references with commas and quotes survive CSV export');
    check(!bills.rows.some(r => ['TRF-001', 'TRF-002, "split"'].includes(r[col('Reference Number')])), 'Part payments never appear in the bills file');

    await page.$eval('#zoho-from', el => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, '2026-11-01'); el.dispatchEvent(new Event('input', { bubbles: true })); });
    await page.waitForFunction(() => [...document.querySelectorAll('#zoho-test button')].some(b => b.textContent.startsWith('2. Payments made (2)')));
    const filtered = await download('2. Payments made');
    check(filtered.rows.length === 3 && !filtered.rows.some(r => r.includes('TRF-001')), 'Date range exports only new payments to avoid duplicates');
    check(filtered.name.includes('2026-11-01'), 'File name records the export range');
    const filteredBills = await download('1. Bills');
    check(filteredBills.rows.length === 1, 'Bills already exported in an earlier range are excluded');

    const guidance = await page.$eval('[aria-label="Before importing into Zoho"]', node => node.innerText);
    check(['Import order', 'Withholding tax', 'Location', 'Existing Zoho records are not changed'].every(text => guidance.includes(text)), 'Accountant guidance covers import order, WHT, location and existing records');
    for (const width of [320, 390, 768, 1280]) {
      await page.setViewport({ width, height: 900 });
      check(await page.$eval('[aria-label="Zoho Books export"]', node => node.scrollWidth <= window.innerWidth), `Zoho export fits ${width}px`);
    }
    console.log(`PASS: ${checks} Zoho bill/payment export checks (${process.env.ZOHO_TIMEZONE || 'America/Los_Angeles'}). Mocked data; Supabase requests blocked.`);
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
