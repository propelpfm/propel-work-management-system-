const assert = require('node:assert/strict');
const puppeteer = require('puppeteer');

(async () => {
  const browser = await puppeteer.launch({ headless: true, executablePath: process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', args: ['--no-sandbox'] });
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
      const { supabase } = await import('/src/lib/supabase.ts');
      const { useStore } = await import(urls.find(url => url.includes('/src/store/useStore.ts')));
      window.rows = [{ id: 'old', profile_id: 'staff-one', title: 'Earlier approval', body: 'Already in your inbox', created_at: '2026-01-01T00:00:00Z', link: '/request/old', read_at: null }];
      window.marked = [];
      window.channels = [];
      supabase.from = table => {
        if (table !== 'notifications') throw Error('Unexpected table: ' + table);
        const query = {
          select() { return query; },
          eq(column, value) { if (query.patch) { window.marked.push(value); window.rows = window.rows.map(row => row.id === value ? { ...row, ...query.patch } : row); return Promise.resolve({ error: null }); } query.profileId = value; return query; },
          order() { return query; },
          limit() { return Promise.resolve({ data: window.rows.filter(row => row.profile_id === query.profileId), error: null }); },
          update(patch) { query.patch = patch; return query; },
        };
        return query;
      };
      supabase.channel = name => {
        const channel = { name, active: true, on(type, filter, callback) { channel.filter = filter; channel.callback = callback; return channel; }, subscribe(callback) { queueMicrotask(() => callback('SUBSCRIBED')); return channel; } };
        window.channels.push(channel);
        return channel;
      };
      supabase.removeChannel = async channel => { channel.active = false; };
      const TopBar = (await import('/src/components/layout/TopBar.tsx')).default;
      document.getElementById('root').style.display = 'none';
      const host = document.createElement('div');
      document.body.append(host);
      const root = dom.createRoot(host);
      const Path = () => React.createElement('output', { id: 'test-path' }, router.useLocation().pathname);
      window.mount = id => {
        useStore.setState({ currentUser: { id, name: 'Test staff', role: 'finance' }, requests: [], sites: [], users: [] });
        root.render(React.createElement(router.MemoryRouter, null, React.createElement(TopBar, { key: id, darkMode: false, onToggleTheme() {}, onOpenMenu() {} }), React.createElement(Path), React.createElement('input', { id: 'work-field' })));
      };
      window.emit = (id, profile = 'staff-one') => {
        const row = { id, profile_id: profile, title: 'Approval required ' + id, body: 'Please review the request', link: '/request/' + id, created_at: new Date().toISOString(), read_at: null };
        if (!window.rows.some(item => item.id === id)) window.rows.push(row);
        window.channels.filter(channel => channel.active && channel.filter.filter === 'profile_id=eq.' + profile).forEach(channel => channel.callback({ eventType: 'INSERT', new: row }));
      };
      window.mount('staff-one');
    });
    await page.waitForSelector('[aria-label="Notifications"]');
    assert.equal(await page.$eval('.notification-popups', el => el.children.length), 0, 'Old inbox must not create pop-ups');
    await page.focus('#work-field');
    await page.evaluate(() => { window.emit('new'); window.emit('new'); });
    await page.waitForSelector('.notification-popup');
    assert.equal(await page.$$eval('.notification-popup', nodes => nodes.length), 1, 'Duplicate inserts must not create duplicate pop-ups');
    assert.equal(await page.evaluate(() => document.activeElement.id), 'work-field', 'Pop-ups must not steal form focus');
    await page.click('.notification-popup-dismiss');
    await page.evaluate(() => window.emit('new'));
    assert.equal(await page.$$eval('.notification-popup', nodes => nodes.length), 0, 'Dismissed duplicate must stay dismissed');
    await page.click('[aria-label="Notifications"]');
    assert.match(await page.$eval('.notification-panel', el => el.textContent), /Approval required new/, 'Dismissed alert remains in bell');
    await page.evaluate(() => { window.emit('next'); window.emit('third'); window.emit('fourth'); window.emit('fifth'); });
    await page.waitForFunction(() => document.querySelectorAll('.notification-popup').length === 3);
    await page.click('.notification-popup-open');
    await page.waitForFunction(() => document.getElementById('test-path').textContent === '/request/fifth');
    assert.equal(await page.evaluate(() => window.marked.includes('fifth')), true, 'Opening persists read state');
    for (const width of [320, 390, 768, 1280]) {
      await page.setViewport({ width, height: 900 });
      assert.equal(await page.$eval('.notification-popups', el => el.getBoundingClientRect().right > innerWidth), false, 'Pop-ups must fit viewport');
    }
    await page.evaluate(() => window.mount('staff-two'));
    await page.waitForFunction(() => window.channels.some(channel => channel.active && channel.filter.filter === 'profile_id=eq.staff-two'));
    assert.equal(await page.$$eval('.notification-popup', nodes => nodes.length), 0, 'Account switch clears pop-ups');
    await page.evaluate(() => window.emit('private', 'staff-one'));
    assert.equal(await page.$$eval('.notification-popup', nodes => nodes.length), 0, 'Other account alerts must not appear');
    await page.evaluate(() => window.mount('staff-one'));
    await page.waitForFunction(() => window.channels.some(channel => channel.active && channel.filter.filter === 'profile_id=eq.staff-one'));
    await page.evaluate(() => window.emit('new'));
    assert.equal(await page.$$eval('.notification-popup', nodes => nodes.length), 0, 'Remount preserves duplicate prevention');
    assert.deepEqual(errors, []);
    console.log('PASS: silent initial load, live pop-ups, duplicate prevention, focus preservation, dismissal, bell history, three-alert limit, navigation, persistent read state, responsive sizing and account isolation. Supabase traffic blocked.');
  } finally {
    await browser.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
