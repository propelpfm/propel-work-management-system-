const assert = require('node:assert/strict');
const puppeteer = require('puppeteer');

(async () => {
  const browser = await puppeteer.launch({ headless: true, executablePath: process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', args: ['--no-sandbox'] });
  let checks = 0, uploads = 0, registrations = 0, signAttempts = 0;
  const check = (value, label) => { assert.ok(value, label); checks++; };
  const docs = [], versions = [], errors = [];
  const source = { id: 'incident-test', site_id: 'test-site', reported_by: 'fm-test', title: 'Water leak', description: 'Pipework failed near the plant room.', category: 'Water leak / flood', severity: 'high', status: 'open', attachments: [], occurred_at: '2026-11-13T09:00:00+00:00', created_at: '2026-11-13T09:10:00+00:00', updated_at: '2026-11-13T10:00:00+00:00' };
  try {
    const page = await browser.newPage();
    page.on('pageerror', error => errors.push(error.message));
    await page.setRequestInterception(true);
    page.on('request', async request => {
      const url = new URL(request.url());
      if (['localhost', '127.0.0.1'].includes(url.hostname) || ['data:', 'blob:'].includes(url.protocol)) return request.continue();
      if (!url.hostname.endsWith('supabase.co')) return request.abort();
      const headers = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': request.headers()['access-control-request-headers'] || '*', 'Access-Control-Allow-Methods': 'GET, POST, PATCH, DELETE' };
      const reply = (body, status = 200) => request.respond({ status, headers, contentType: 'application/json', body: JSON.stringify(body) });
      if (request.method() === 'OPTIONS') return request.respond({ status: 204, headers });
      const name = url.pathname.split('/').pop();
      if (url.pathname.includes('/storage/v1/object/') && !url.pathname.includes('/sign/') && request.method() === 'POST') { uploads++; return reply({ Key: 'asset-documents/test-asset/fm-test/mock.pdf', Id: 'object-test' }); }
      if (url.pathname.includes('/storage/v1/object/sign/')) return reply({ signedURL: '/object/sign/asset-documents/test-asset/fm-test/mock.pdf?token=fixture' });
      if (name === 'asset_documents') return reply(docs);
      if (name === 'register_asset_document') {
        const body = JSON.parse(request.postData()); registrations++;
        if (registrations === 1) return reply({ message: 'Registration temporarily unavailable', code: 'P0001' }, 400);
        if (!docs.length) docs.push({ id: 'doc-test', asset_id: body.p_asset_id, storage_path: body.p_path, name: body.p_name, mime_type: 'application/pdf', byte_size: 100, created_by: 'fm-test', created_at: source.created_at });
        return reply(docs[0]);
      }
      if (name === 'incidents') return reply(source);
      if (name === 'incident_report_versions') return reply(versions);
      if (name === 'sign_incident_report') {
        const body = JSON.parse(request.postData()); signAttempts++;
        if (signAttempts === 1) return reply({ message: 'The incident changed. Refresh and review the latest report before signing', code: 'P0001' }, 400);
        check(!Object.keys(body).some(key => /signer|actor|user_id/.test(key)), 'Signing RPC does not submit a client-chosen identity');
        check(body.p_expected_updated_at === source.updated_at, 'Signing is bound to the reviewed source revision');
        if (!versions.length) versions.push({ id: '00000000-0000-4000-8000-000000000111', incident_id: source.id, version: 1, created_at: source.updated_at, payload: { incident: { ...source }, site_name: 'Test facility', site_address: 'Test address', reporter_name: 'Actual FM' }, incident_report_signatures: [] });
        if (body.p_slot === 'supervisor') check(body.p_expected_version_id === versions[0].id, 'Supervisor co-signature targets the existing preparer-signed version');
        versions[0].incident_report_signatures.push({ id: 'signature-' + body.p_slot, version_id: versions[0].id, slot: body.p_slot, signer_id: body.p_slot === 'supervisor' ? 'super-test' : 'fm-test', signer_name: body.p_slot === 'supervisor' ? 'Actual Supervisor' : 'Actual FM', signer_role: body.p_slot === 'supervisor' ? 'supervisor' : 'facility_manager', method: body.p_method, image_data: body.p_image_data, signed_at: source.updated_at });
        return reply(versions[0].id);
      }
      if (name === 'fm_reports') return reply([]);
      return request.abort();
    });
    await page.goto('http://127.0.0.1:5173/login');
    await page.waitForSelector('input[type="email"]');
    await page.evaluate(async () => {
      const resources = performance.getEntriesByType('resource').map(value => value.name);
      const load = async name => { const value = await import(resources.find(url => url.includes('/' + name + '.js?'))); return value.default ?? value; };
      const React = await load('react'), dom = await load('react-dom_client'), router = await load('react-router-dom');
      const store = (await import(resources.find(url => url.includes('/src/store/useStore.ts')))).useStore;
      document.getElementById('root').style.display = 'none';
      const host = document.createElement('div'); document.body.append(host); const root = dom.createRoot(host);
      const h = React.createElement;
      const year = Number((await import('/src/lib/ppmMonitoring.ts')).ppmToday().slice(0, 4));
      const site = { id: 'test-site', name: 'Test facility', address: 'Test address', monthlyBudget: 0, currentMonthSpend: 0, pettyCashEnabled: false, floatLimit: 0, status: 'healthy', createdAt: '2026-01-01' };
      const fm = { id: 'fm-test', name: 'Actual FM', role: 'facility_manager', siteId: site.id, siteIds: [site.id], active: true };
      const supervisor = { id: 'super-test', name: 'Actual Supervisor', role: 'supervisor', siteId: site.id, siteIds: [site.id], active: true };
      const asset = { id: 'test-asset', siteId: site.id, name: 'Generator with a longer equipment title', category: 'Generator', floor: 'Ground floor', location: 'Plant room', installationDate: '2026-01-01', lastRepairDate: '', totalRepairCost: 0, maintenanceHistory: [], status: 'operational' };
      const incident = { id: 'incident-test', siteId: site.id, reportedBy: fm.id, title: 'Water leak', description: 'Pipework failed near the plant room.', category: 'Water leak / flood', severity: 'high', status: 'open', attachments: [], occurredAt: '2026-11-13T09:00:00+00:00', createdAt: '2026-11-13T09:10:00+00:00', updatedAt: '2026-11-13T10:00:00+00:00' };
      store.setState({ currentUser: fm, activeSiteId: site.id, sites: [site], users: [fm, supervisor], assets: [asset], incidents: [incident, { ...incident, id: 'foreign', siteId: 'other', title: 'Foreign incident' }], ppmSchedules: [{ id: 'ppm-test', siteId: site.id, title: 'Generator servicing', description: 'Routine service', status: 'scheduled', frequencyMonths: 3, nextDueDate: `${year}-12-01`, serviceHistory: [`${year}-01-02`], planDates: [`${year}-12-01`], createdAt: '2026-01-01', updatedAt: '2026-01-01' }], vendors: [{ id: 'vendor-test', name: 'Test vendor' }], facilityVendorSLAs: [{ id: 'sla-test', siteId: site.id, vendorId: 'vendor-test', category: 'Lift maintenance', startDate: '2026-01-01', expiryDate: '2026-12-01' }] });
      window.operationStore = store;
      window.mountOperation = async (file, role = 'facility_manager') => {
        store.setState({ currentUser: role === 'supervisor' ? supervisor : fm });
        const Component = (await import('/src/pages/' + file + '.tsx')).default;
        root.render(h(router.MemoryRouter, { key: file + role, initialEntries: [role === 'supervisor' ? '/supervisor/incidents' : '/fm'] }, h('main', { className: 'app-main', style: { height: '100dvh', overflowY: 'auto' } }, h(Component))));
      };
    });
    const pause = () => new Promise(resolve => setTimeout(resolve, 100));
    const mount = async (file, role) => { await page.evaluate((file, role) => window.mountOperation(file, role), file, role); await pause(); };
    const click = async text => { await page.evaluate(text => { const button = [...document.querySelectorAll('.app-main button')].find(item => item.textContent.trim() === text); if (!button) throw new Error('Button not found: ' + text); if (button.disabled) throw new Error('Button disabled: ' + text); button.click(); }, text); await pause(); };
    const openDetails = async text => { await page.evaluate(text => { const summary = [...document.querySelectorAll('.app-main summary')].find(item => item.textContent.includes(text)); if (!summary) throw new Error('Summary not found: ' + text); summary.click(); }, text); await pause(); };
    const layout = async label => { for (const [width, height] of [[320, 568], [390, 844], [844, 390], [1440, 900]]) { await page.setViewport({ width, height }); await pause(); check(await page.evaluate(() => { const main = document.querySelector('.app-main'); return document.documentElement.scrollWidth <= innerWidth && main.scrollWidth <= main.clientWidth + 1; }), `${label} fits ${width}x${height}`); } };
    await mount('fm/FMAssets'); await openDetails('Asset documents');
    await page.waitForFunction(() => document.querySelector('.app-main').innerText.includes('No documents attached'));
    await page.evaluate(() => { const input = document.querySelector('.app-main input[type="file"]'); const transfer = new DataTransfer(); transfer.items.add(new File(['%PDF-1.4 fixture'], 'Manual.pdf', { type: 'application/pdf' })); input.files = transfer.files; input.dispatchEvent(new Event('change', { bubbles: true })); });
    await click('Attach document');
    await page.waitForFunction(() => document.querySelector('[role="alert"]')?.textContent.includes('Registration temporarily unavailable'));
    check(uploads === 1 && registrations === 1, 'Failed metadata registration retains the upload');
    await click('Attach document'); await page.waitForFunction(() => document.querySelector('.app-main').innerText.includes('Manual.pdf') && !document.querySelector('[role="alert"]'));
    check(uploads === 1 && registrations === 2, 'Retry links the same uploaded file without uploading again');
    await layout('Asset documents');
    await mount('fm/FMIncidents'); await openDetails('Report, signatures');
    await page.waitForSelector('canvas');
    const draw = async () => { await page.$eval('canvas', canvas => canvas.scrollIntoView({ block: 'center' })); const box = await (await page.$('canvas')).boundingBox(); await page.mouse.move(box.x + 12, box.y + 20); await page.mouse.down(); await page.mouse.move(box.x + 80, box.y + 45, { steps: 8 }); await page.mouse.up(); };
    await draw();
    await page.click('.app-main input[type="checkbox"]'); await click('Sign incident report');
    await page.waitForFunction(() => document.querySelector('[role="alert"]')?.textContent.includes('incident changed'));
    check(await page.evaluate(() => document.querySelector('input[type="checkbox"]').checked), 'Failed signature retains confirmation and drawing for a safe retry');
    await click('Sign incident report'); await page.waitForFunction(() => document.querySelector('.app-main').innerText.includes('Actual FM · facility manager'));
    check(versions[0].incident_report_signatures[0].method === 'drawn', 'Mouse/finger drawing is recorded as drawn');
    await mount('fm/FMIncidents', 'supervisor');
    check(!await page.evaluate(() => document.querySelector('.app-main').innerText.includes('Foreign incident')), 'Supervisor incident list respects assigned facilities');
    check(!await page.evaluate(() => [...document.querySelectorAll('.app-main button')].some(button => button.textContent.trim() === 'Log incident')), 'Supervisor review does not expose FM incident-creation controls');
    await openDetails('Report, signatures'); await page.waitForSelector('canvas');
    await page.evaluate(async () => { const canvas = document.createElement('canvas'); canvas.width = 300; canvas.height = 100; const ctx = canvas.getContext('2d'); ctx.beginPath(); ctx.moveTo(20, 20); ctx.lineTo(180, 70); ctx.stroke(); const blob = await new Promise(resolve => canvas.toBlob(resolve)); const transfer = new DataTransfer(); transfer.items.add(new File([blob], 'Signature.png', { type: 'image/png' })); const input = document.querySelector('.app-main input[type="file"]'); input.files = transfer.files; input.dispatchEvent(new Event('change', { bubbles: true })); });
    await page.click('.app-main input[type="checkbox"]');
    await page.waitForFunction(() => [...document.querySelectorAll('.app-main button')].some(button => button.textContent.trim() === 'Co-sign incident report' && !button.disabled));
    await layout('Supervisor signing form'); await click('Co-sign incident report');
    await page.waitForFunction(() => document.querySelector('.app-main').innerText.includes('Actual Supervisor · supervisor'));
    check(versions[0].incident_report_signatures.length === 2 && versions[0].incident_report_signatures[1].method === 'uploaded', 'Uploaded Supervisor signature is added to the same report version');
    await click('Preview / Save PDF'); await page.waitForSelector('iframe');
    check(await page.evaluate(() => { const html = document.querySelector('iframe').srcdoc; return html.includes('Propel Properties') && html.includes('Actual Supervisor') && html.includes('Supervisor co-signed') && !document.querySelector('.app-main').contains(document.querySelector('iframe')); }), 'Letterheaded signed preview is portalled outside the page');
    await mount('fm/FMPPM'); await click('Year overview');
    check(await page.evaluate(() => document.querySelectorAll('[aria-label*="recorded visits. Show details"]').length) === 12, 'PPM overview shows all 12 months');
    check(await page.evaluate(() => document.querySelector('.app-main').innerText.includes('Generator servicing')), 'Existing PPM schedule remains visible with the overview');
    await page.evaluate(() => [...document.querySelectorAll('button[aria-label*="recorded visits. Show details"]')].find(button => button.getAttribute('aria-label').startsWith('December ')).click());
    await layout('Expanded PPM year and month details');
    await mount('fm/report/FMReport');
    await page.waitForFunction(() => [...document.querySelectorAll('.app-main button')].some(button => button.textContent.trim() === 'SLAs'));
    await click('SLAs'); check(await page.evaluate(() => document.querySelector('.app-main').innerText.includes('Test vendor') && document.querySelector('.app-main').innerText.includes('Lift maintenance')), 'New client report imports the selected facility agreement snapshot');
    await layout('Client SLA table');
    check(errors.length === 0, 'No browser runtime errors: ' + errors.join('; '));
    console.log(`PASS: ${checks} asset attachment/retry, incident draw/upload/co-signature/letterhead, PPM overview and client SLA UI checks. All Supabase traffic mocked; no production writes.`);
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
