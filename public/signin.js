import { initLanguage, bindInterface, t } from './locale.js';

initLanguage();
const panel = document.getElementById('signin-panel');
const message = document.getElementById('signin-message');
const path = location.pathname;
let messageText;
const back = '<a class="back-link" href="/login">Back to sign-in options</a>';

const options = await fetch('/api/auth/options').then(response => response.json()).catch(() => ({}));
const mock = options.draftMode === 'mock';
const mode = mock ? '<span class="mode-pill">Mock demo mode</span>' : '';

function emailForm(registering) {
  return `
    ${back}
    <h2 id="signin-title">${registering ? 'Create an email account' : 'Sign in with email'}</h2>
    <p>Your account and saved tickets are available in this workspace.</p>
    <form data-route="${registering ? '/api/auth/register' : '/api/auth/login'}" class="signin-form">
      <label for="signin-email">Email address</label>
      <input id="signin-email" name="email" type="email" required maxlength="254" autocomplete="username" placeholder="you@example.com">
      <label for="signin-password">Password</label>
      <input id="signin-password" name="password" type="password" required minlength="10" maxlength="128"
        autocomplete="${registering ? 'new-password' : 'current-password'}" aria-describedby="password-help">
      <small id="password-help">${registering ? 'Use 10 to 128 characters. This demo does not verify email ownership.' : 'Use the password for your CyberShield account.'}</small>
      <button type="submit" class="primary">${registering ? 'Create account' : 'Sign in'}</button>
    </form>
    <p class="signin-switch">${registering ? '<a href="/login/email">Already have an account? Sign in</a>' : '<a href="/register">Create a local email account</a>'}</p>
  `;
}

if (path === '/login/email' || path === '/register') {
  panel.innerHTML = emailForm(path === '/register');
} else if (path === '/login/google') {
  panel.innerHTML = `
    ${back}<h2 id="signin-title">Sign in with Google</h2>
    ${options.googleAvailable
      ? '<p>Continue to Google to verify your account.</p><a class="primary signin-action" href="/auth/google/start">Continue to Google</a>'
      : '<p>Google sign-in needs OAuth credentials configured on this server.</p><a class="secondary signin-action" href="/login/email">Use email sign-in</a>'}
  `;
  if (new URLSearchParams(location.search).has('error')) showMessage('Google sign-in could not be completed. Check the setup or choose another sign-in method.');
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
}

function showMessage(value) {
  messageText = value;
  message.textContent = t(value);
  message.hidden = false;
}

bindInterface(panel);
document.addEventListener('cybershield-language', () => {
  if (!message.hidden) message.textContent = t(messageText);
});

panel.addEventListener('submit', async event => {
  event.preventDefault();
  const form = event.target;
  const button = form.querySelector('button');
  button.disabled = true;
  message.hidden = true;
  try {
    const response = await fetch(form.dataset.route, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(Object.fromEntries(new FormData(form))),
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error);
    location.replace('/');
  } catch (error) {
    showMessage(error.message);
    button.disabled = false;
  }
});
