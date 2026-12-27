import assert from 'node:assert/strict';
import { once } from 'node:events';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { initSignIn, validateEmail, validateEmailAuth, validatePassword } from '../public/signin.js';
import { createApp } from '../src/server.js';

function createClassList() {
  const names = new Set();
  return {
    add: (...items) => items.forEach(item => names.add(item)),
    remove: (...items) => items.forEach(item => names.delete(item)),
    contains: item => names.has(item),
    toggle(item, force) {
      if (force === undefined) {
        if (names.has(item)) {
          names.delete(item);
          return false;
        }
        names.add(item);
        return true;
      }
      if (force) names.add(item);
      else names.delete(item);
      return Boolean(force);
    },
  };
}

function createFakeElement(tagName, id = '') {
  const attrs = new Map();
  const listeners = new Map();
  const element = {
    tagName,
    id,
    hidden: false,
    disabled: false,
    value: '',
    textContent: '',
    dataset: {},
    classList: createClassList(),
    setAttribute(name, value) {
      attrs.set(name, String(value));
    },
    getAttribute(name) {
      return attrs.has(name) ? attrs.get(name) : null;
    },
    removeAttribute(name) {
      attrs.delete(name);
    },
    addEventListener(type, handler) {
      const list = listeners.get(type) ?? [];
      list.push(handler);
      listeners.set(type, list);
    },
    async dispatch(type, extra = {}) {
      const event = {
        type,
        target: element,
        preventDefault() {
          event.defaultPrevented = true;
        },
        defaultPrevented: false,
        ...extra,
      };
      for (const handler of listeners.get(type) ?? []) {
        await handler(event);
      }
      return event;
    },
    focus() {
      if (element._doc) element._doc.activeElement = element;
    },
    querySelector() {
      return null;
    },
  };
  return element;
}

function createSignInDom() {
  const message = createFakeElement('p', 'signin-message');
  message.hidden = true;
  message.setAttribute('role', 'status');
  message.setAttribute('aria-live', 'polite');
  message.setAttribute('aria-atomic', 'true');

  const panel = createFakeElement('div', 'signin-panel');
  const form = createFakeElement('form');
  const emailInput = createFakeElement('input', 'signin-email');
  const passwordInput = createFakeElement('input', 'signin-password');
  const emailError = createFakeElement('p', 'email-error');
  const passwordError = createFakeElement('p', 'password-error');
  const submitButton = createFakeElement('button');

  emailError.hidden = true;
  emailError.setAttribute('role', 'alert');
  emailError.setAttribute('aria-live', 'assertive');
  passwordError.hidden = true;
  passwordError.setAttribute('role', 'alert');
  passwordError.setAttribute('aria-live', 'assertive');
  emailInput.setAttribute('aria-invalid', 'false');
  passwordInput.setAttribute('aria-invalid', 'false');
  passwordInput.setAttribute('aria-describedby', 'password-help');

  let byId = new Map();
  let html = '';
  const doc = {
    activeElement: null,
    getElementById: id => byId.get(id) ?? null,
  };
  for (const node of [panel, message, form, emailInput, passwordInput, emailError, passwordError, submitButton]) {
    node._doc = doc;
  }

  Object.defineProperty(panel, 'innerHTML', {
    get: () => html,
    set(value) {
      html = value;
      const routeMatch = /data-route="([^"]+)"/.exec(value);
      form.dataset.route = routeMatch ? routeMatch[1] : '';
      const buttonMatch = /<button[^>]*>([^<]+)<\/button>/.exec(value);
      submitButton.textContent = buttonMatch ? buttonMatch[1] : '';
      form.querySelector = selector => selector === 'button' ? submitButton : null;

      byId = new Map([
        ['signin-panel', panel],
        ['signin-message', message],
      ]);
      if (value.includes('id="signin-email"')) {
        byId.set('signin-email', emailInput);
        byId.set('signin-password', passwordInput);
        byId.set('email-error', emailError);
        byId.set('password-error', passwordError);
      }
    },
  });

  byId = new Map([
    ['signin-panel', panel],
    ['signin-message', message],
  ]);

  return { doc, panel, message, form, emailInput, passwordInput, emailError, passwordError, submitButton };
}

function jsonResponse(status, body) {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
  };
}

test('validateEmailAuth validates email format and password length boundaries', () => {
  assert.equal(validateEmail(''), 'Enter your email address.');
  assert.equal(validateEmail('   '), 'Enter your email address.');
  assert.equal(validateEmail('not-an-email'), 'Enter a valid email address, such as you@example.com.');
  assert.equal(validateEmail('missing@domain'), 'Enter a valid email address, such as you@example.com.');
  assert.equal(validateEmail('a'.repeat(245) + '@example.com'), 'Enter an email address of 254 characters or fewer.');
  assert.equal(validateEmail('  reviewer@example.com  '), '');

  assert.equal(validatePassword(''), 'Enter your password.');
  assert.equal(validatePassword('123456789'), 'Password must be at least 10 characters long.');
  assert.equal(validatePassword('x'.repeat(129)), 'Password must be 128 characters or fewer.');
  assert.equal(validatePassword('1234567890'), '');
  assert.equal(validatePassword('x'.repeat(128)), '');
  assert.equal(validatePassword(' 23456789 '), '');

  assert.deepEqual(validateEmailAuth('bad', 'short'), {
    email: 'Enter a valid email address, such as you@example.com.',
    password: 'Password must be at least 10 characters long.',
  });
});

test('invalid email and short password show inline errors, associate fields, and focus first invalid input', async () => {
  const html = readFileSync(new URL('../public/signin.html', import.meta.url), 'utf8');
  assert.match(html, /id="signin-message"[^>]*aria-live="polite"[^>]*aria-atomic="true"/);

  const dom = createSignInDom();
  const requests = [];
  await initSignIn({
    doc: dom.doc,
    loc: { pathname: '/login/email', search: '', replace() {} },
    fetchFn: async url => {
      requests.push(url);
      return jsonResponse(200, { draftMode: 'mock', googleAvailable: false });
    },
  });

  dom.emailInput.value = 'invalid-email';
  dom.passwordInput.value = 'short';
  await dom.panel.dispatch('submit', { target: dom.form });

  assert.deepEqual(requests, ['/api/auth/options']);
  assert.equal(dom.emailInput.getAttribute('aria-invalid'), 'true');
  assert.equal(dom.emailInput.getAttribute('aria-describedby'), 'email-error');
  assert.equal(dom.emailError.hidden, false);
  assert.equal(dom.emailError.textContent, 'Enter a valid email address, such as you@example.com.');

  assert.equal(dom.passwordInput.getAttribute('aria-invalid'), 'true');
  assert.equal(dom.passwordInput.getAttribute('aria-describedby'), 'password-help password-error');
  assert.equal(dom.passwordError.hidden, false);
  assert.equal(dom.passwordError.textContent, 'Password must be at least 10 characters long.');
  assert.equal(dom.doc.activeElement, dom.emailInput);

  dom.emailInput.value = 'reviewer@example.com';
  await dom.emailInput.dispatch('input');
  assert.equal(dom.emailInput.getAttribute('aria-invalid'), 'false');
  assert.equal(dom.emailInput.getAttribute('aria-describedby'), null);
  assert.equal(dom.emailError.hidden, true);

  // When only password is invalid, password input gets focus
  await dom.panel.dispatch('submit', { target: dom.form });
  assert.equal(dom.doc.activeElement, dom.passwordInput);
});

test('server auth validation matches client rules for email and password length', async t => {
  const app = createApp({ generateDraft: null });
  app.listen(0, '127.0.0.1');
  await once(app, 'listening');
  t.after(() => new Promise(resolve => app.close(resolve)));
  const origin = 'http://127.0.0.1:' + app.address().port;
  const post = (path, body) => fetch(origin + path, {
    method: 'POST',
    headers: { Origin: origin, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });

  const badEmail = await post('/api/auth/register', { email: 'not-valid', password: 'ValidPassword123' });
  assert.equal(badEmail.status, 400);
  assert.equal((await badEmail.json()).error, 'Enter a valid email address.');

  const shortPassword = await post('/api/auth/login', { email: 'reviewer@example.invalid', password: 'short' });
  assert.equal(shortPassword.status, 400);
  assert.equal((await shortPassword.json()).error, 'Password must be between 10 and 128 characters.');

  const longPassword = await post('/api/auth/register', { email: 'reviewer@example.invalid', password: 'x'.repeat(129) });
  assert.equal(longPassword.status, 400);
  assert.equal((await longPassword.json()).error, 'Password must be between 10 and 128 characters.');
});

test('failed login shows loading state, blocks duplicate submits, preserves email, clears password, and focuses password', async () => {
  const dom = createSignInDom();
  const authRequests = [];
  let resolveLogin;

  await initSignIn({
    doc: dom.doc,
    loc: { pathname: '/login/email', search: '', replace() { throw new Error('Should not redirect'); } },
    fetchFn: (url, options) => {
      if (url === '/api/auth/options') return Promise.resolve(jsonResponse(200, { draftMode: 'mock', googleAvailable: false }));
      authRequests.push({ url, body: JSON.parse(options.body) });
      return new Promise(resolve => { resolveLogin = resolve; });
    },
  });

  dom.emailInput.value = '  reviewer@example.com  ';
  dom.passwordInput.value = 'WrongPassword123';
  const pending = dom.panel.dispatch('submit', { target: dom.form });

  assert.equal(dom.form.getAttribute('aria-busy'), 'true');
  assert.equal(dom.submitButton.disabled, true);
  assert.equal(dom.submitButton.getAttribute('aria-busy'), 'true');
  assert.equal(dom.submitButton.textContent, 'Signing in…');
  assert.equal(dom.emailInput.disabled, true);
  assert.equal(dom.passwordInput.disabled, true);
  assert.equal(dom.message.textContent, 'Signing in…');
  assert.equal(dom.message.getAttribute('role'), 'status');
  assert.equal(dom.message.getAttribute('aria-live'), 'polite');
  assert.equal(dom.message.classList.contains('error'), false);

  await dom.panel.dispatch('submit', { target: dom.form });
  assert.equal(authRequests.length, 1);
  assert.deepEqual(authRequests[0], {
    url: '/api/auth/login',
    body: { email: 'reviewer@example.com', password: 'WrongPassword123' },
  });

  resolveLogin(jsonResponse(401, { error: 'Email or password is incorrect.' }));
  await pending;

  assert.equal(dom.form.getAttribute('aria-busy'), null);
  assert.equal(dom.submitButton.disabled, false);
  assert.equal(dom.submitButton.textContent, 'Sign in');
  assert.equal(dom.emailInput.disabled, false);
  assert.equal(dom.passwordInput.disabled, false);
  assert.equal(dom.emailInput.value, '  reviewer@example.com  ');
  assert.equal(dom.passwordInput.value, '');
  assert.equal(dom.doc.activeElement, dom.passwordInput);
  assert.equal(dom.message.textContent, 'Email or password is incorrect.');
  assert.equal(dom.message.getAttribute('role'), 'alert');
  assert.equal(dom.message.getAttribute('aria-live'), 'assertive');
  assert.equal(dom.message.classList.contains('error'), true);
});

test('failed registration preserves email, clears password, and successful login redirects cleanly', async () => {
  const registerDom = createSignInDom();
  await initSignIn({
    doc: registerDom.doc,
    loc: { pathname: '/register', search: '', replace() { throw new Error('Should not redirect'); } },
    fetchFn: async url => url === '/api/auth/options'
      ? jsonResponse(200, { draftMode: 'mock', googleAvailable: false })
      : jsonResponse(409, { error: 'Use the email sign-in page for this account.' }),
  });

  registerDom.emailInput.value = 'existing@example.com';
  registerDom.passwordInput.value = 'ValidPassword123';
  await registerDom.panel.dispatch('submit', { target: registerDom.form });

  assert.equal(registerDom.emailInput.value, 'existing@example.com');
  assert.equal(registerDom.passwordInput.value, '');
  assert.equal(registerDom.submitButton.textContent, 'Create account');
  assert.equal(registerDom.submitButton.disabled, false);
  assert.equal(registerDom.doc.activeElement, registerDom.passwordInput);
  assert.equal(registerDom.message.textContent, 'Use the email sign-in page for this account.');

  const loginDom = createSignInDom();
  const redirects = [];
  await initSignIn({
    doc: loginDom.doc,
    loc: { pathname: '/login/email', search: '', replace: target => redirects.push(target) },
    fetchFn: async url => url === '/api/auth/options'
      ? jsonResponse(200, { draftMode: 'live', googleAvailable: true })
      : jsonResponse(200, {}),
  });

  loginDom.emailInput.value = 'reviewer@example.com';
  loginDom.passwordInput.value = 'ValidPassword123';
  await loginDom.panel.dispatch('submit', { target: loginDom.form });
  assert.deepEqual(redirects, ['/']);
  assert.equal(loginDom.message.hidden, true);
});

test('expired session shows clear message while ordinary sign-out stays neutral and never replays reviews', async () => {
  const expiredDom = createSignInDom();
  await initSignIn({
    doc: expiredDom.doc,
    loc: { pathname: '/login', search: '?reason=expired', replace() {} },
    fetchFn: async () => jsonResponse(200, { draftMode: 'mock', googleAvailable: false }),
  });
  assert.equal(expiredDom.message.hidden, false);
  assert.equal(expiredDom.message.textContent, 'Your session expired. Sign in again.');
  assert.equal(expiredDom.message.getAttribute('role'), 'alert');
  assert.equal(expiredDom.message.getAttribute('aria-live'), 'assertive');
  assert.equal(expiredDom.message.classList.contains('error'), true);

  const expiredEmailDom = createSignInDom();
  await initSignIn({
    doc: expiredEmailDom.doc,
    loc: { pathname: '/login/email', search: '?reason=expired', replace() {} },
    fetchFn: async () => jsonResponse(200, { draftMode: 'mock', googleAvailable: false }),
  });
  assert.equal(expiredEmailDom.message.textContent, 'Your session expired. Sign in again.');

  const signOutDom = createSignInDom();
  await initSignIn({
    doc: signOutDom.doc,
    loc: { pathname: '/login', search: '', replace() {} },
    fetchFn: async () => jsonResponse(200, { draftMode: 'mock', googleAvailable: false }),
  });
  assert.equal(signOutDom.message.hidden, true);
  assert.equal(signOutDom.message.textContent, '');

  const appSource = readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');
  assert.match(appSource, /if \(response\.status === 401\) \{\r?\n\s*location\.replace\('\/login\?reason=expired'\);/);
  assert.match(appSource, /await post\('\/api\/auth\/logout'\);\r?\n\s*location\.replace\('\/login'\);/);
  assert.doesNotMatch(appSource, /localStorage|sessionStorage/);
});

test('Google sign-in explains unavailable and provider error states with email and mock demo paths', async () => {
  const unavailableDom = createSignInDom();
  const demoRedirects = [];
  await initSignIn({
    doc: unavailableDom.doc,
    loc: { pathname: '/login/google', search: '?error=unavailable', replace: target => demoRedirects.push(target) },
    fetchFn: async url => url === '/api/auth/options'
      ? jsonResponse(200, { draftMode: 'mock', googleAvailable: false })
      : (assert.equal(url, '/api/auth/demo'), jsonResponse(200, {})),
  });
  assert.match(unavailableDom.panel.innerHTML, /unavailable because OAuth credentials are not configured/i);
  assert.match(unavailableDom.panel.innerHTML, /href="\/login\/email"/);
  assert.match(unavailableDom.panel.innerHTML, /data-route="\/api\/auth\/demo"/);
  assert.match(unavailableDom.panel.innerHTML, /Start mock demo/);
  assert.doesNotMatch(unavailableDom.panel.innerHTML, /href="\/auth\/google\/start"/);
  assert.equal(unavailableDom.message.hidden, false);
  assert.equal(unavailableDom.message.getAttribute('role'), 'alert');
  assert.match(unavailableDom.message.textContent, /not configured on this server/i);

  await unavailableDom.panel.dispatch('submit', { target: unavailableDom.form });
  assert.deepEqual(demoRedirects, ['/']);

  const providerErrorDom = createSignInDom();
  await initSignIn({
    doc: providerErrorDom.doc,
    loc: { pathname: '/login/google', search: '?error=sign-in', replace() {} },
    fetchFn: async () => jsonResponse(200, { draftMode: 'mock', googleAvailable: true }),
  });
  assert.match(providerErrorDom.panel.innerHTML, /href="\/auth\/google\/start"/);
  assert.match(providerErrorDom.panel.innerHTML, /href="\/login\/email"/);
  assert.match(providerErrorDom.panel.innerHTML, /data-route="\/api\/auth\/demo"/);
  assert.equal(providerErrorDom.message.hidden, false);
  assert.equal(providerErrorDom.message.getAttribute('role'), 'alert');
  assert.match(providerErrorDom.message.textContent, /Google sign-in could not be completed/);
});

test('server reports unavailable Google sign-in and redirects provider errors safely', async t => {
  const prevId = process.env.GOOGLE_CLIENT_ID;
  const prevSecret = process.env.GOOGLE_CLIENT_SECRET;
  delete process.env.GOOGLE_CLIENT_ID;
  delete process.env.GOOGLE_CLIENT_SECRET;
  t.after(() => {
    if (prevId === undefined) delete process.env.GOOGLE_CLIENT_ID;
    else process.env.GOOGLE_CLIENT_ID = prevId;
    if (prevSecret === undefined) delete process.env.GOOGLE_CLIENT_SECRET;
    else process.env.GOOGLE_CLIENT_SECRET = prevSecret;
  });

  const app = createApp({ generateDraft: null });
  app.listen(0, '127.0.0.1');
  await once(app, 'listening');
  t.after(() => new Promise(resolve => app.close(resolve)));
  const origin = 'http://127.0.0.1:' + app.address().port;

  const options = await fetch(origin + '/api/auth/options').then(response => response.json());
  assert.equal(options.googleAvailable, false);
  assert.equal(options.draftMode, 'mock');

  const start = await fetch(origin + '/auth/google/start', { redirect: 'manual' });
  assert.equal(start.status, 303);
  assert.equal(start.headers.get('location'), '/login/google?error=unavailable');

  const callback = await fetch(origin + '/auth/google/callback?state=invalid', { redirect: 'manual' });
  assert.equal(callback.status, 303);
  assert.equal(callback.headers.get('location'), '/login/google?error=sign-in');
});
