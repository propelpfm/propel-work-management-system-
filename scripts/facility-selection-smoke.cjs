const assert = require('node:assert/strict');
const puppeteer = require('puppeteer');

(async () => {
  const browser = await puppeteer.launch({ headless: true, executablePath: process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', args: ['--no-sandbox'] });
  let checks = 0;
  const check = (actual, expected, message) => { assert.deepEqual(actual, expected, message); checks++; };
  try {
    const page = await browser.newPage();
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
      const { supabase } = await import(urls.find(url => url.includes('/src/lib/supabase.ts')));
      const { useStore } = await import(urls.find(url => url.includes('/src/store/useStore.ts')));
      const { AuthProvider, useAuth } = await import(urls.find(url => url.includes('/src/lib/AuthContext.tsx')));
      const TopBar = (await import('/src/components/layout/TopBar.tsx')).default;
      window.selectionStore = useStore;
      window.selectionProfile = { id: 'fixture-fm', auth_user_id: 'fixture-auth', email: 'fixture-fm@example.test', name: 'Fixture FM', role: 'facility_manager', site_id: 'alpha', site_ids: ['alpha', 'beta'], active: true };
      window.initializations = 0;
      supabase.auth.getUser = async () => ({ data: { user: { id: 'fixture-auth', email: 'fixture-fm@example.test' } }, error: null });
      supabase.auth.onAuthStateChange = callback => { window.emitSelectionAuth = (event, user = { id: window.selectionProfile.auth_user_id, email: window.selectionProfile.email }) => callback(event, user ? { user } : null); return { data: { subscription: { unsubscribe() {} } } }; };
      supabase.auth.signOut = async () => ({ error: null });
      supabase.from = table => {
        const query = { select() { return query; }, eq() { return query; }, order() { return query; }, limit() { return query; }, maybeSingle: async () => ({ data: { ...window.selectionProfile }, error: null }), then(resolve) { return Promise.resolve({ data: table === 'profiles' ? [window.selectionProfile] : [], error: null }).then(resolve); } };
        return query;
      };
      supabase.channel = () => { const channel = { on() { return channel; }, subscribe() { return channel; }, unsubscribe() {} }; return channel; };
      supabase.removeChannel = async () => 'ok';
      useStore.setState({ currentUser: null, activeSiteId: null, users: [{ id: 'fixture-fm', email: 'fixture-fm@example.test', name: 'Fixture FM', role: 'facility_manager', siteId: 'alpha', siteIds: ['alpha', 'beta'], active: true }], sites: ['alpha', 'beta', 'gamma'].map(id => ({ id, name: 'Facility ' + id })), requests: [], initSupabase: async id => { window.initializations++; useStore.getState().login(id); } });
      function Test() {
        const auth = useAuth();
        return React.createElement(React.Fragment, null, React.createElement('output', { id: 'selection-profile' }, auth.appUser?.name ?? 'signed out'), React.createElement(TopBar, { darkMode: false, onToggleTheme() {}, onOpenMenu() {} }));
      }
      document.getElementById('root').style.display = 'none';
      const host = document.createElement('div');
      host.id = 'selection-test';
      document.body.append(host);
      dom.createRoot(host).render(React.createElement(router.MemoryRouter, null, React.createElement(AuthProvider, null, React.createElement(Test))));
    });
    const active = () => page.evaluate(() => window.selectionStore.getState().activeSiteId);
    const refresh = async (event, patch = {}) => {
      const marker = 'Refresh ' + Date.now() + Math.random();
      await page.evaluate(({ event, patch, marker }) => { Object.assign(window.selectionProfile, patch, { name: marker }); window.emitSelectionAuth(event); }, { event, patch, marker });
      await page.waitForFunction(marker => document.getElementById('selection-profile')?.textContent === marker, {}, marker);
    };
    await page.waitForSelector('#selection-test select[aria-label="Switch facility"]');
    check(await active(), 'alpha', 'First login selects the primary facility');
    const initializations = await page.evaluate(() => window.initializations);
    await page.select('#selection-test select[aria-label="Switch facility"]', 'beta');
    check(await active(), 'beta', 'FM can select the second assigned facility');
    const otherTab = await browser.newPage();
    await otherTab.bringToFront();
    await page.bringToFront();
    await otherTab.close();
    await refresh('SIGNED_IN');
    check(await active(), 'beta', 'Returning to the tab must not reset the selected facility');
    check(await page.$eval('#selection-test select[aria-label="Switch facility"]', select => select.value), 'beta', 'Facility switcher stays on the selected facility');
    await refresh('TOKEN_REFRESHED');
    check(await active(), 'beta', 'Token refresh preserves the selected facility');
    await refresh('USER_UPDATED', { site_id: 'gamma', site_ids: ['beta', 'gamma'] });
    check(await active(), 'beta', 'Changing the primary facility does not override a still-authorised selection');
    await refresh('SIGNED_IN', { site_id: 'gamma', site_ids: ['gamma'] });
    check(await active(), 'gamma', 'Revoked facility access falls back to an authorised facility');
    check(await page.evaluate(() => window.selectionStore.getState().currentUser.siteIds), ['gamma'], 'Fresh profile assignments are not overwritten by cached users');
    await page.evaluate(() => window.selectionStore.getState().setActiveSiteId('foreign-facility'));
    check(await active(), 'gamma', 'Unassigned facility selection is rejected');
    await refresh('SIGNED_IN', { site_id: 'alpha', site_ids: ['alpha', 'beta'] });
    await page.select('#selection-test select[aria-label="Switch facility"]', 'beta');
    await page.evaluate(() => window.selectionStore.getState().login('fixture-fm'));
    check(await active(), 'beta', 'Workspace login/hydration preserves the selected facility for the same user');
    check(await page.evaluate(() => window.initializations), initializations, 'Session refresh does not reinitialize the whole workspace');
    await refresh('SIGNED_IN', { id: 'other-fm', auth_user_id: 'other-auth', email: 'other@example.test', site_id: 'gamma', site_ids: ['gamma', 'beta'] });
    check(await active(), 'gamma', 'A different account starts at its own primary facility even if it shares the previous selection');
    await page.evaluate(() => window.emitSelectionAuth('SIGNED_OUT', null));
    await page.waitForFunction(() => document.getElementById('selection-profile')?.textContent === 'signed out');
    check(await active(), null, 'Sign-out clears the facility selection');
    await page.evaluate(() => window.selectionStore.getState().setActiveSiteId('beta'));
    check(await active(), null, 'Signed-out sessions cannot select a facility');
    const coverage = await page.evaluate(async () => {
      const urls = performance.getEntriesByType('resource').map(resource => resource.name);
      const { getUserSiteIds, resolveActiveSiteId } = await import(urls.find(url => url.includes('/src/utils/helpers.ts')));
      const user = { id: 'acting-user', role: 'facility_manager', siteId: 'alpha', siteIds: ['beta', 'alpha'], active: true };
      const covered = { id: 'covered-user', role: 'facility_manager', siteId: 'gamma', actingForProfileId: user.id, actingStart: '2000-01-01', actingEnd: '2099-12-31' };
      return { ids: getUserSiteIds(user, [covered]), active: resolveActiveSiteId(user, user, 'gamma', [covered]), expired: resolveActiveSiteId(user, user, 'gamma', [{ ...covered, actingEnd: '2000-01-02' }]), noPrimary: resolveActiveSiteId({ ...user, siteId: undefined }, null, null) };
    });
    check(coverage.ids, ['alpha', 'beta', 'gamma'], 'Primary, additional and currently covered facilities are combined without duplicates');
    check(coverage.active, 'gamma', 'A still-valid acting assignment preserves the selected covered facility');
    check(coverage.expired, 'alpha', 'Expired acting coverage cannot retain a stale selection');
    check(coverage.noPrimary, 'beta', 'Profiles without a primary facility default to their first assignment');
    console.log(`PASS: ${checks} facility-selection checks across tab return, auth refresh, assignment changes, acting coverage, account switching and logout. Auth/database mocked; no production records changed.`);
  } finally {
    await browser.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
