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
    await page.evaluate(async () => {
      const urls = performance.getEntriesByType('resource').map(resource => resource.name);
      const load = async name => { const mod = await import(urls.find(url => url.includes('/' + name + '.js?'))); return mod.default ?? mod; };
      const React = await load('react');
      const dom = await load('react-dom_client');
      const router = await load('react-router-dom');
      const { supabase } = await import('/src/lib/supabase.ts');
      const { useStore } = await import(urls.find(url => url.includes('/src/store/useStore.ts')));
      const { AuthProvider, useAuth } = await import(urls.find(url => url.includes('/src/lib/AuthContext.tsx')));
      const SetPassword = (await import(urls.find(url => url.includes('/src/pages/SetPassword.tsx')))).default;
      window.passwordUpdates = [];
      window.recoveryError = 'Expired recovery session';
      window.resetOptions = null;
      const user = { id: 'test-auth', email: 'fixture@example.test' };
      supabase.auth.getUser = async () => ({ data: { user }, error: null });
      supabase.auth.onAuthStateChange = () => ({ data: { subscription: { unsubscribe() {} } } });
      supabase.auth.updateUser = async value => { window.passwordUpdates.push(value); return { error: window.recoveryError ? { message: window.recoveryError } : null }; };
      supabase.auth.resetPasswordForEmail = async (email, options) => { window.resetOptions = options; return { error: null }; };
      const query = { select() { return query; }, eq() { return query; }, maybeSingle: async () => ({ data: { id: 'fixture', auth_user_id: user.id, email: user.email, name: 'Fixture User', role: 'finance', active: true }, error: null }) };
      supabase.from = () => query;
      useStore.setState({ initSupabase: async () => {}, login() {}, logout() {} });
      function Test() {
        const auth = useAuth();
        window.testReset = () => auth.resetPassword(user.email);
        return React.createElement(SetPassword);
      }
      document.getElementById('root').style.display = 'none';
      const host = document.createElement('div');
      document.body.append(host);
      dom.createRoot(host).render(React.createElement(router.MemoryRouter, { initialEntries: ['/set-password'] }, React.createElement(AuthProvider, null, React.createElement(Test))));
    });
    await page.waitForSelector('#new-password');
    for (const [width, height] of [[320, 568], [375, 667], [390, 844], [430, 932], [844, 390], [1280, 900]]) {
      await page.setViewport({ width, height });
      const layout = await page.evaluate(() => {
        const screen = document.querySelector('.auth-screen');
        screen.scrollTop = 0;
        const form = document.querySelector('form');
        const result = { overflow: document.documentElement.scrollWidth > innerWidth, top: form.getBoundingClientRect().top, fontSize: parseFloat(getComputedStyle(document.querySelector('#new-password')).fontSize) };
        form.querySelector('button').scrollIntoView({ block: 'end' });
        const button = form.querySelector('button').getBoundingClientRect();
        return { ...result, accessibleAction: button.top >= 0 && button.bottom <= innerHeight + 1 };
      });
      assert.equal(layout.overflow, false, `Password form overflow at ${width}x${height}`);
      assert.ok(layout.top >= 0 && layout.accessibleAction, `Password form and action scroll into view at ${width}x${height}`);
      if (width < 1024) assert.ok(layout.fontSize >= 16, `Password input avoids small-text zoom at ${width}`);
    }
    await page.evaluate(() => window.testReset());
    assert.equal(await page.evaluate(() => window.resetOptions.redirectTo), 'http://127.0.0.1:5173/set-password', 'Recovery redirects to password form');
    await page.type('#new-password', 'Fixture-Password-123');
    await page.type('#confirm-password', 'Different-Fixture-123');
    await page.click('form button[type="submit"], form button.btn-primary');
    await page.waitForFunction(() => document.body.innerText.includes('Passwords do not match.'));
    assert.equal(await page.evaluate(() => window.passwordUpdates.length), 0, 'Mismatched passwords never call Auth update');
    await page.$eval('#confirm-password', input => { const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set; setter.call(input, ''); input.dispatchEvent(new Event('input', { bubbles: true })); });
    await page.type('#confirm-password', 'Fixture-Password-123');
    await page.click('form button.btn-primary');
    await page.waitForFunction(() => document.body.innerText.includes('Expired recovery session'));
    assert.equal(await page.$$eval('h1', nodes => nodes.some(node => node.textContent === 'Password updated')), false, 'Failed update must not show success');
    await page.evaluate(() => { window.recoveryError = null; });
    await page.click('form button.btn-primary');
    await page.waitForFunction(() => Array.from(document.querySelectorAll('h1')).some(node => node.textContent === 'Password updated'));
    assert.equal(await page.evaluate(() => window.passwordUpdates.at(-1).password), 'Fixture-Password-123', 'Save submits entered new password to Supabase Auth');
    console.log('PASS: recovery redirect, password confirmation, failed-save handling and successful-save UI. Auth mocked; no live password or email changed.');
  } finally {
    await browser.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
