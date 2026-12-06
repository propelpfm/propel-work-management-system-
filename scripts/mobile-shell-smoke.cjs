const assert = require('node:assert/strict');
const puppeteer = require('puppeteer');

const viewports = [[320, 568], [360, 800], [375, 667], [390, 844], [393, 852], [402, 874], [412, 915], [414, 896], [430, 932], [440, 956], [768, 1024], [844, 390], [932, 430], [1024, 768], [1280, 900], [1440, 900]];
const roles = ['facility_manager', 'procurement', 'supervisor', 'finance', 'admin', 'ict_admin', 'technician'];

(async () => {
  const browser = await puppeteer.launch({ headless: true, executablePath: process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', args: ['--no-sandbox'] });
  let checks = 0;
  try {
    const page = await browser.newPage();
    await page.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true });
    await page.setRequestInterception(true);
    page.on('request', request => new URL(request.url()).hostname.endsWith('supabase.co') ? request.abort() : request.continue());
    await page.goto('http://127.0.0.1:5173/login');
    await page.waitForSelector('input[type="email"]');
    await page.evaluate(async () => {
      const urls = performance.getEntriesByType('resource').map(resource => resource.name);
      const load = async name => { const mod = await import(urls.find(url => url.includes('/' + name + '.js?'))); return mod.default ?? mod; };
      window.React = await load('react');
      const dom = await load('react-dom_client');
      window.router = await load('react-router-dom');
      window.store = (await import(urls.find(url => url.includes('/src/store/useStore.ts')))).useStore;
      const { supabase } = await import('/src/lib/supabase.ts');
      supabase.auth.getUser = async () => ({ data: { user: null }, error: null });
      supabase.auth.onAuthStateChange = () => ({ data: { subscription: { unsubscribe() {} } } });
      window.Provider = (await import('/src/lib/AuthContext.tsx')).AuthProvider;
      window.Layout = (await import('/src/components/layout/Layout.tsx')).default;
      window.Dashboard = (await import('/src/pages/fm/FMDashboard.tsx')).default;
      window.CreateRequest = (await import('/src/pages/fm/CreateRequest.tsx')).default;
      document.getElementById('root').style.display = 'none';
      const host = document.createElement('div'); document.body.append(host);
      window.root = dom.createRoot(host);
      window.root.render(window.React.createElement(window.Provider, null, window.React.createElement('span', { id: 'shell-ready' }, 'Ready')));
    });
    await page.waitForSelector('#shell-ready');
    await new Promise(resolve => setTimeout(resolve, 100));
    for (const role of roles) {
      await page.evaluate(role => {
        const user = { id: 'mobile-user', name: 'Mobile Interface Test', role, siteId: 'mobile-site', siteIds: ['mobile-site', 'second-site'], active: true };
        const site = { id: 'mobile-site', name: 'Facility with a deliberately long operational name', monthlyBudget: 1000000, currentMonthSpend: 0, status: 'healthy', address: 'Test address', fmId: user.id, createdAt: '2026-01-01T00:00:00Z' };
        window.store.setState({ currentUser: user, users: [user], activeSiteId: site.id, sites: [site, { ...site, id: 'second-site', name: 'Second facility' }], requests: [{ id: 'mobile-request', requestNumber: 'PRP-MOBILE-0001', siteId: site.id, siteName: site.name, submittedBy: user.id, description: 'Maintenance request with a very long descriptive title to exercise search result sizing', priority: 'high', status: 'PAYMENT_PENDING', invoiceAmount: 123456789.99, amountPaid: 0, auditTrail: [], createdAt: '2026-11-01T00:00:00Z', updatedAt: '2026-11-01T00:00:00Z' }] });
        const h = window.React.createElement;
        const base = role === 'facility_manager' ? '/fm' : role === 'ict_admin' ? '/ict' : '/' + role;
        window.root.render(h(window.Provider, null, h(window.router.MemoryRouter, { key: role, initialEntries: [base] }, h(window.router.Routes, null,
          h(window.router.Route, { element: h(window.Layout) }, h(window.router.Route, { path: '/fm/request/new', element: h(window.CreateRequest) }), h(window.router.Route, { path: '*', element: h(window.Dashboard) }))))));
      }, role);
      await page.waitForSelector('.app-topbar');
      for (const [width, height] of viewports) {
        await page.setViewport({ width, height, isMobile: true, hasTouch: true });
        await page.waitForFunction(() => document.querySelector('.app-sidebar')?.inert === (innerWidth <= 1023));
        await new Promise(resolve => setTimeout(resolve, 80));
        const layout = await page.evaluate(() => {
          const rect = element => { const r = element.getBoundingClientRect(); return { left: r.left, right: r.right, top: r.top, bottom: r.bottom, width: r.width, height: r.height }; };
          const header = document.querySelector('.app-topbar');
          return {
            overflow: document.documentElement.scrollWidth > innerWidth + 1,
            header: rect(header),
            controls: [...header.querySelectorAll('.topbar-icon')].filter(el => getComputedStyle(el).display !== 'none').map(rect),
            tabs: [...document.querySelectorAll('.app-tab')].map(rect),
            sidebarInert: document.querySelector('.app-sidebar').inert,
            main: rect(document.querySelector('.app-main')),
          };
        });
        assert.equal(layout.overflow, false, `${role}: page overflow ${width}x${height}`); checks++;
        assert.ok(layout.main.height > 100 && layout.main.right <= width + 1, `${role}: usable main area ${width}`); checks++;
        for (const control of layout.controls) {
          const minimum = width < 1024 ? 44 : 30;
          assert.ok(control.width >= minimum && control.height >= minimum && control.left >= 0 && control.right <= width && control.top >= 0, `${role}: visible ${minimum}px control at ${width}`); checks++;
        }
        if (width <= 640) {
          assert.ok(layout.header.height <= 120, `${role}: compact header at ${width}`); checks++;
          assert.equal(new Set(layout.tabs.map(tab => Math.round(tab.top))).size <= 1, true, `${role}: navigation must not wrap at ${width}`); checks++;
        }
        assert.equal(layout.sidebarInert, width <= 1023, `${role}: offscreen drawer cannot receive focus at ${width}`); checks++;
      }
      await page.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true });
      await page.waitForFunction(() => document.querySelector('.app-sidebar').getBoundingClientRect().right <= 1);
      if (role === 'facility_manager') await page.screenshot({ path: '/tmp/propel-mobile-fm-audit.png' });
      await page.tap('[aria-label="Open navigation"]');
      await page.waitForSelector('.app-sidebar.open');
      assert.equal(await page.evaluate(() => document.querySelector('.app-sidebar').contains(document.activeElement)), true); checks++;
      await page.keyboard.down('Shift');
      await page.keyboard.press('Tab');
      await page.keyboard.up('Shift');
      assert.equal(await page.evaluate(() => document.activeElement.textContent.trim()), 'Sign out'); checks++;
      await page.keyboard.press('Tab');
      assert.equal(await page.evaluate(() => document.activeElement.getAttribute('aria-label')), 'Close navigation'); checks++;
      await page.keyboard.press('Escape');
      await page.waitForFunction(() => !document.querySelector('.app-sidebar.open'));
      assert.equal(await page.evaluate(() => document.activeElement.getAttribute('aria-label')), 'Open navigation'); checks++;
      await page.click('[aria-label="Notifications"]');
      const panel = await page.waitForSelector('.notification-panel');
      const bounds = await panel.boundingBox();
      assert.ok(bounds.x >= 0 && bounds.x + bounds.width <= 390 && bounds.y + bounds.height <= 844); checks++;
      await page.click('.notification-panel > div button');
      await page.type('[aria-label="Global search"]', 'Maintenance');
      await page.waitForSelector('.search-results');
      assert.equal(await page.evaluate(() => { const r = document.querySelector('.search-results').getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth && r.bottom <= innerHeight; }), true); checks++;
      await page.click('[aria-label="Clear search"]');
      await page.click('[aria-label="Toggle theme"]');
      assert.equal(await page.evaluate(() => document.documentElement.classList.contains('dark')), true); checks++;
      await page.click('[aria-label="Toggle theme"]');
      if (role === 'facility_manager') {
        await page.tap('[aria-label="Open navigation"]');
        await page.click('.app-sidebar a[href="/fm/request/new"]');
        await page.waitForSelector('form');
        assert.equal(await page.evaluate(() => !document.querySelector('.app-sidebar.open')), true); checks++;
        assert.equal(await page.evaluate(() => { const nav = document.querySelector('.app-tabbar').getBoundingClientRect(), active = document.querySelector('.app-tab[aria-current="page"]').getBoundingClientRect(); return active.left >= nav.left && active.right <= nav.right; }), true); checks++;
      }
      console.log('PASS shell:', role);
    }
    console.log(`PASS: ${checks} full-shell layout/navigation/search/notification/theme assertions across seven roles and ${viewports.length} touch-emulated viewports. Supabase requests blocked.`);
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
