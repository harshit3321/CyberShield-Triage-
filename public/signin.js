const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const back = '<a class="back-link" href="/login">Back to sign-in options</a>';

export function validateEmail(value) {
  const email = typeof value === 'string' ? value.trim() : '';
  if (!email) return 'Enter your email address.';
  if (email.length > 254) return 'Enter an email address of 254 characters or fewer.';
  if (!emailPattern.test(email)) return 'Enter a valid email address, such as you@example.com.';
  return '';
}

export function validatePassword(value) {
  const password = typeof value === 'string' ? value : '';
  if (!password) return 'Enter your password.';
  if (password.length < 10) return 'Password must be at least 10 characters long.';
  if (password.length > 128) return 'Password must be 128 characters or fewer.';
  return '';
}

export function validateEmailAuth(email, password) {
  return {
    email: validateEmail(email),
    password: validatePassword(password),
  };
}

function loadingTextForRoute(route) {
  if (route === '/api/auth/register') return 'Creating account…';
  if (route === '/api/auth/login') return 'Signing in…';
  return 'Starting demo session…';
}

function fallbackErrorForRoute(route) {
  if (route === '/api/auth/register') return 'Unable to create your account. Please try again.';
  if (route === '/api/auth/login') return 'Unable to sign in. Please try again.';
  return 'Unable to start the demo session. Please try again.';
}

function emailForm(registering) {
  return `
    ${back}
    <h2 id="signin-title">${registering ? 'Create an email account' : 'Sign in with email'}</h2>
    <p>Your account and saved tickets are available in this workspace.</p>
    <form data-route="${registering ? '/api/auth/register' : '/api/auth/login'}" class="signin-form" novalidate>
      <label for="signin-email">Email address</label>
      <input id="signin-email" name="email" type="email" required maxlength="254" autocomplete="username" placeholder="you@example.com" aria-invalid="false">
      <p id="email-error" class="field-error" role="alert" aria-live="assertive" hidden></p>
      <label for="signin-password">Password</label>
      <input id="signin-password" name="password" type="password" required minlength="10" maxlength="128"
        autocomplete="${registering ? 'new-password' : 'current-password'}" aria-invalid="false" aria-describedby="password-help">
      <small id="password-help">${registering ? 'Use 10 to 128 characters. This demo does not verify email ownership.' : 'Use the password for your CyberShield account (10 to 128 characters).'}</small>
      <p id="password-error" class="field-error" role="alert" aria-live="assertive" hidden></p>
      <button type="submit" class="primary">${registering ? 'Create account' : 'Sign in'}</button>
    </form>
    <p class="signin-switch">${registering ? '<a href="/login/email">Already have an account? Sign in</a>' : '<a href="/register">Create a local email account</a>'}</p>
  `;
}

export async function initSignIn({
  doc = document,
  loc = location,
  fetchFn = fetch,
} = {}) {
  const panel = doc.getElementById('signin-panel');
  const message = doc.getElementById('signin-message');
  const path = loc.pathname;

  function clearMessage() {
    message.textContent = '';
    message.hidden = true;
    message.classList.remove('error');
    message.setAttribute('role', 'status');
    message.setAttribute('aria-live', 'polite');
  }

  function showMessage(value, kind = 'status') {
    const isError = kind === 'error';
    message.textContent = value;
    message.hidden = false;
    message.classList.toggle('error', isError);
    message.setAttribute('role', isError ? 'alert' : 'status');
    message.setAttribute('aria-live', isError ? 'assertive' : 'polite');
  }

  function setFieldError(input, errorNode, baseDescribedBy, errorText) {
    if (!input || !errorNode) return;
    if (errorText) {
      errorNode.textContent = errorText;
      errorNode.hidden = false;
      input.setAttribute('aria-invalid', 'true');
      input.setAttribute('aria-describedby', baseDescribedBy ? `${baseDescribedBy} ${errorNode.id}` : errorNode.id);
    } else {
      errorNode.textContent = '';
      errorNode.hidden = true;
      input.setAttribute('aria-invalid', 'false');
      if (baseDescribedBy) input.setAttribute('aria-describedby', baseDescribedBy);
      else input.removeAttribute('aria-describedby');
    }
  }

  const options = await fetchFn('/api/auth/options').then(response => response.json()).catch(() => ({}));
  const mock = options.draftMode === 'mock';
  const mode = mock ? '<span class="mode-pill">Mock demo mode</span>' : '';

  const params = new URLSearchParams(loc.search);
  const expired = params.get('reason') === 'expired';

  if (path === '/login/email' || path === '/register') {
    panel.innerHTML = emailForm(path === '/register');
    if (expired) showMessage('Your session expired. Sign in again.', 'error');
  } else if (path === '/login/google') {
    const demoOption = `
      <form data-route="/api/auth/demo">
        <button type="submit" class="secondary signin-action">${mock ? 'Start mock demo' : 'Start demo session'}</button>
      </form>`;
    panel.innerHTML = options.googleAvailable
      ? `
        ${back}<h2 id="signin-title">Sign in with Google</h2>
        <p>Continue to Google to verify your account, or choose another sign-in option.</p>
        <a class="primary signin-action" href="/auth/google/start">Continue to Google</a>
        <div class="signin-options">
          <a class="secondary signin-action" href="/login/email">Use email sign-in</a>
          ${demoOption}
        </div>
      `
      : `
        ${back}<h2 id="signin-title">Sign in with Google</h2>
        <p>Google sign-in is unavailable because OAuth credentials are not configured on this server. Use Email sign-in or ${mock ? 'start the mock demo' : 'start a demo session'} instead.</p>
        <div class="signin-options">
          <a class="primary signin-action" href="/login/email">Use email sign-in</a>
          ${demoOption}
        </div>
      `;
    const googleError = params.get('error');
    if (googleError === 'unavailable') {
      showMessage(`Google sign-in is not configured on this server. Use Email sign-in or ${mock ? 'start the mock demo' : 'start a demo session'} instead.`, 'error');
    } else if (googleError) {
      showMessage(`Google sign-in could not be completed. Try again, use Email sign-in, or ${mock ? 'start the mock demo' : 'start a demo session'}.`, 'error');
    }
  } else {
    panel.innerHTML = `
      ${mode}<h2 id="signin-title">Open your workspace</h2>
      <p>Try the three sample incidents or sign in to save your own review workspace.</p>
      <form data-route="/api/auth/demo" class="demo-entry">
        <button type="submit" class="primary signin-action">Start demo session</button>
      </form>
      <div class="signin-options">
        <a class="secondary signin-action" href="/login/email">Sign in with email</a>
        <a class="secondary signin-action" href="/login/google">Sign in with Google</a>
      </div>
    `;
    if (expired) showMessage('Your session expired. Sign in again.', 'error');
  }

  const emailInput = doc.getElementById('signin-email');
  const passwordInput = doc.getElementById('signin-password');
  const emailError = doc.getElementById('email-error');
  const passwordError = doc.getElementById('password-error');

  if (emailInput && passwordInput) {
    emailInput.addEventListener('input', () => {
      if (emailInput.getAttribute('aria-invalid') === 'true' && !validateEmail(emailInput.value)) {
        setFieldError(emailInput, emailError, '', '');
      }
    });
    passwordInput.addEventListener('input', () => {
      if (passwordInput.getAttribute('aria-invalid') === 'true' && !validatePassword(passwordInput.value)) {
        setFieldError(passwordInput, passwordError, 'password-help', '');
      }
    });
  }

  panel.addEventListener('submit', async event => {
    event.preventDefault();
    const form = event.target;
    if (form.getAttribute('aria-busy') === 'true') return;

    const route = form.dataset.route;
    const isEmailForm = route === '/api/auth/login' || route === '/api/auth/register';
    const button = form.querySelector('button');
    const loadingText = loadingTextForRoute(route);
    let payload = {};

    if (isEmailForm) {
      const errors = validateEmailAuth(emailInput.value, passwordInput.value);
      setFieldError(emailInput, emailError, '', errors.email);
      setFieldError(passwordInput, passwordError, 'password-help', errors.password);
      if (errors.email || errors.password) {
        showMessage('Fix the highlighted fields and try again.', 'error');
        if (errors.email) emailInput.focus();
        else passwordInput.focus();
        return;
      }
      payload = { email: emailInput.value.trim(), password: passwordInput.value };
    }

    const originalLabel = button.textContent;
    form.setAttribute('aria-busy', 'true');
    button.disabled = true;
    button.setAttribute('aria-busy', 'true');
    button.textContent = loadingText;
    if (isEmailForm) {
      emailInput.disabled = true;
      passwordInput.disabled = true;
    }
    showMessage(loadingText, 'status');

    try {
      const response = await fetchFn(route, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || fallbackErrorForRoute(route));
      clearMessage();
      loc.replace('/');
    } catch (error) {
      showMessage(error?.message || fallbackErrorForRoute(route), 'error');
      form.removeAttribute('aria-busy');
      button.disabled = false;
      button.removeAttribute('aria-busy');
      button.textContent = originalLabel;
      if (isEmailForm) {
        emailInput.disabled = false;
        passwordInput.disabled = false;
        passwordInput.value = '';
        passwordInput.focus();
      }
    }
  });
}

if (typeof document !== 'undefined' && typeof location !== 'undefined' && typeof fetch !== 'undefined') {
  initSignIn();
}
