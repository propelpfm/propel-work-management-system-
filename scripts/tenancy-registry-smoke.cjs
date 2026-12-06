const assert = require('node:assert/strict');
const puppeteer = require('puppeteer');

(async () => {
  const browser = await puppeteer.launch({ headless: true, executablePath: process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', args: ['--no-sandbox'] });
  let checks = 0, creates = 0, patches = 0, notes = 0, tenantPatches = 0;
  const check = (value, label) => { assert.ok(value, label); checks++; };
  const tenantId = '10000000-0000-4000-8000-000000000001', unitId = '20000000-0000-4000-8000-000000000001';
  const units = [{ id: unitId, site_id: 'alpha', label: 'A-101', unit_type: 'Studio', floor: 'First floor', market_rent: 12000, current_tenant_id: tenantId, revision: 1, change_note: '', created_at: '2026-11-13T10:00:00Z', updated_at: '2026-11-13T10:00:00Z' }];
  const noteIds = [], recordedNotes = [], errors = [];
  try {
    const page = await browser.newPage(); page.on('pageerror', err => errors.push(err.message)); page.on('dialog', dialog => dialog.dismiss());
    await page.emulateTimezone(process.env.TENANCY_TIMEZONE || 'Africa/Lagos');
    await page.setRequestInterception(true);
    page.on('request', request => {
      const url = new URL(request.url());
      if (['127.0.0.1', 'localhost'].includes(url.hostname) || ['data:', 'blob:'].includes(url.protocol)) return request.continue();
      if (!url.hostname.endsWith('supabase.co')) return request.abort();
      const headers = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': request.headers()['access-control-request-headers'] || '*', 'Access-Control-Allow-Methods': 'GET, POST, PATCH' };
      const reply = (body, status = 200) => request.respond({ status, headers, contentType: 'application/json', body: JSON.stringify(body) });
      if (request.method() === 'OPTIONS') return request.respond({ status: 204, headers });
      const name = url.pathname.split('/').pop();
      if (name === 'property_units') {
        if (request.method() === 'GET') return reply(url.searchParams.has('id') ? units.find(unit => unit.id === url.searchParams.get('id').slice(3)) ?? null : units);
        const body = JSON.parse(request.postData());
        if (request.method() === 'POST') { creates++; if (creates === 1) return reply({ message: 'Temporary save failure', code: 'P0001' }, 400); units.push({ ...body, revision: 1, created_at: '2026-11-13T10:00:00Z', updated_at: '2026-11-13T10:00:00Z' }); return reply(units.at(-1)); }
        patches++; if (patches === 1) return reply(null);
        const unit = units.find(unit => unit.id === body.id); Object.assign(unit, body, { revision: unit.revision + 1 }); return reply(unit);
      }
      if (name === 'tenants' && request.method() === 'PATCH') { tenantPatches++; if (tenantPatches === 1 || tenantPatches === 4) return reply({ message: tenantPatches === 1 ? 'Tenant save rejected' : 'Tenant form save rejected', code: 'P0001' }, 400); return reply(tenantPatches === 2 ? null : { id: tenantId, updated_at: '2026-11-13T12:00:00Z' }); }
      if (name === 'fetch_tenancy_activity') return reply([...recordedNotes, { id: 'event-fixture', site_id: 'alpha', entity_type: 'unit', entity_id: unitId, action: 'updated', actor_name: 'Actual Admin', actor_role: 'admin', before_data: { label: 'A-100', tenant_name: 'Previous Tenant' }, after_data: { label: 'A-101', tenant_name: 'Current Tenant' }, note: 'Move-in recorded', created_at: '2026-11-13T10:00:00Z' }]);
      if (name === 'add_tenancy_note') { const body = JSON.parse(request.postData()); notes++; noteIds.push(body.p_note_id); if (notes === 1) return reply({ message: 'Temporary note failure', code: 'P0001' }, 400); recordedNotes.push({ id: body.p_note_id, entity_type: body.p_entity_type, entity_id: body.p_entity_id, action: 'note', actor_name: 'Actual Admin', actor_role: 'admin', note: body.p_note, created_at: '2026-11-13T12:00:00Z' }); return reply(body.p_note_id); }
      return request.abort();
    });
    await page.goto('http://127.0.0.1:5173/login'); await page.waitForSelector('input[type="email"]');
    await page.evaluate(async ({ tenantId }) => {
      const resources = performance.getEntriesByType('resource').map(value => value.name);
      const load = async name => { const mod = await import(resources.find(url => url.includes('/' + name + '.js?'))); return mod.default ?? mod; };
      const React = await load('react'), dom = await load('react-dom_client'), router = await load('react-router-dom');
      const store = (await import(resources.find(url => url.includes('/src/store/useStore.ts')))).useStore;
      document.getElementById('root').style.display = 'none'; const host = document.createElement('div'); document.body.append(host); const root = dom.createRoot(host);
      const site = { id: 'alpha', name: 'Alpha Property', address: 'Lagos address', status: 'healthy' };
      const admin = { id: 'admin', name: 'Actual Admin', role: 'admin', active: true, siteIds: [] };
      const fm = { id: 'fm', name: 'Actual FM', role: 'facility_manager', active: true, siteId: 'alpha', siteIds: ['alpha'] };
      store.setState({ currentUser: admin, sites: [site], users: [admin, fm], tenants: [{ id: tenantId, siteId: 'alpha', name: 'Current Tenant', unit: 'Legacy A', email: 'tenant@example.test', phone: '08000000000', monthlyRent: 5000, status: 'overdue', leaseExpiry: '2027-01-01', createdAt: '2026-01-01', updatedAt: '2026-01-01' }] });
      const Component = (await import('/src/components/shared/TenancyRegister.tsx')).default;
      const h = React.createElement;
      window.mountTenancy = role => { store.setState({ currentUser: role === 'admin' ? admin : fm }); root.render(h(router.MemoryRouter, { key: role }, h('main', { className: 'app-main', style: { height: '100dvh', overflowY: 'auto' } }, h(Component, { siteId: 'alpha' })))); };
      window.tenancyStore = store; window.mountTenancy('admin');
    }, { tenantId });
    const pause = () => new Promise(resolve => setTimeout(resolve, 120));
    const click = async text => { await page.evaluate(text => { const button = [...document.querySelectorAll('button')].find(item => item.getClientRects().length && item.textContent.trim() === text); if (!button || button.disabled) throw new Error('Unavailable: ' + text); button.click(); }, text); await pause(); };
    const fill = async (label, value) => { await page.evaluate((label, value) => { const row = [...document.querySelectorAll('form label')].find(item => item.textContent.startsWith(label)); const control = row.querySelector('input,select,textarea'); const prototype = control instanceof HTMLSelectElement ? HTMLSelectElement.prototype : control instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype; Object.getOwnPropertyDescriptor(prototype, 'value').set.call(control, value); control.dispatchEvent(new Event(control instanceof HTMLSelectElement ? 'change' : 'input', { bubbles: true })); }, label, value); await pause(); };
    const layout = async label => { for (const [width, height] of [[320,568],[390,844],[844,390],[1440,900]]) { await page.setViewport({ width, height }); await pause(); check(await page.evaluate(() => { const panel = document.querySelector('[role="dialog"]')?.firstElementChild; const box = panel?.getBoundingClientRect(); return document.documentElement.scrollWidth <= innerWidth && (!box || (box.left >= -1 && box.right <= innerWidth + 1 && box.top >= -1 && box.bottom <= innerHeight + 1)); }), label + ' fits ' + width); } };
    await page.waitForFunction(() => document.querySelector('.app-main').innerText.includes('A-101')); await layout('Unit register');
    await click('Register unit'); await fill('Unit label', 'B-202'); await fill('Unit type', 'Office'); await fill('Monthly market rent', '0'); await layout('Unit registration form');
    await click('Save unit'); await page.waitForFunction(() => document.querySelector('form [role="alert"]')?.textContent.includes('Temporary save failure'));
    check(await page.$('.app-main form') !== null, 'Failed registration retains the editor'); await click('Save unit'); await page.waitForFunction(() => !document.querySelector('.app-main form'));
    check(creates === 2 && units.length === 2 && units[1].current_tenant_id === null, 'Retry creates one vacant unit with an explicit zero market rent');
    await click('Edit unit'); await fill('Monthly market rent', '15000'); await fill('Reason for change', 'Market review'); await click('Save unit');
    await page.waitForFunction(() => document.querySelector('form [role="alert"]')?.textContent.includes('changed'));
    check(units[0].market_rent === 12000, 'Zero-row update is not treated as success'); await click('Save unit'); await page.waitForFunction(() => !document.querySelector('.app-main form'));
    check(await page.evaluate(() => window.tenancyStore.getState().tenants[0].monthlyRent) === 5000, 'Unit edits leave agreed rent untouched');
    await click('Current Tenant'); await page.waitForSelector('[role="dialog"]'); await layout('Tenant profile');
    check(await page.evaluate(() => document.querySelector('[role="dialog"]').innerText.includes('overdue')), 'Occupied tenant retains independent overdue payment status');
    await page.evaluate(() => { const input = document.querySelector('[role="dialog"] textarea'); Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value').set.call(input,'Renewal discussed'); input.dispatchEvent(new Event('input',{bubbles:true})); });
    await click('Record note'); await page.waitForFunction(() => document.querySelector('[role="dialog"] [role="alert"]')?.textContent.includes('Temporary note failure')); await click('Record note');
    await page.waitForFunction(() => [...document.querySelectorAll('[role="dialog"] article')].some(row => row.textContent.includes('Renewal discussed')));
    check(noteIds.length === 2 && noteIds[0] === noteIds[1], 'Note retry reuses its idempotency ID and the saved note is visible'); await page.keyboard.press('Escape');
    const editTenant = () => page.evaluate(async id => { try { await window.tenancyStore.getState().updateTenant(id, { monthlyRent: 5500 }); return 'success'; } catch (error) { return error.message; } }, tenantId);
    check((await editTenant()).includes('Tenant save rejected') && await page.evaluate(() => window.tenancyStore.getState().tenants[0].monthlyRent === 5000), 'Rejected profile edit does not change local billing state');
    check((await editTenant()) !== 'success' && await page.evaluate(() => window.tenancyStore.getState().tenants[0].monthlyRent === 5000), 'Zero-row tenant edit is not reported as saved');
    check((await editTenant()) === 'success' && await page.evaluate(() => window.tenancyStore.getState().tenants[0].monthlyRent === 5500 && window.tenancyStore.getState().tenants[0].updatedAt === '2026-11-13T12:00:00Z'), 'Only acknowledged tenant changes update local profile state');
    await page.evaluate(() => window.mountTenancy('facility_manager')); await page.waitForFunction(() => document.querySelector('.app-main').innerText.includes('A-101'));
    check(await page.evaluate(() => ![...document.querySelectorAll('.app-main button')].some(button => /Register unit|Edit unit/.test(button.textContent))), 'FM unit register is read only');
    await click('View unit'); await page.waitForSelector('[role="dialog"]'); check(await page.evaluate(() => !document.querySelector('[role="dialog"] textarea')), 'Read-only viewers cannot add notes');
    await page.evaluate(() => [...document.querySelectorAll('[role="dialog"] button')].find(button => button.textContent === 'Refresh history').focus()); await page.keyboard.press('Tab');
    check(await page.evaluate(() => document.activeElement.tagName === 'SUMMARY'), 'Keyboard users can inspect recorded fields');
    await layout('Unit history');
    check(await page.evaluate(() => { const panel = document.querySelector('[role="dialog"]').firstElementChild; panel.scrollTop = panel.scrollHeight; const box = panel.querySelector('button').getBoundingClientRect(); return box.top >= 0 && box.bottom <= innerHeight; }), 'Close remains accessible when profile content scrolls');
    check(errors.length === 0, 'No runtime errors: ' + errors.join('; '));
    console.log(`PASS: ${checks} tenancy register, profile, failure/retry, billing preservation and responsive UI checks. All Supabase traffic mocked.`);
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
