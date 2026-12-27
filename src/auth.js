import { randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';

const derivePassword = promisify(scrypt);
const sessionAge = 8 * 60 * 60;
const oauthAge = 10 * 60;
const token = () => randomBytes(32).toString('base64url');
const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function cookieValue(request, name) {
  const prefix = name + '=';
  return request.headers.cookie?.split(';').map(part => part.trim())
    .find(part => part.startsWith(prefix))?.slice(prefix.length);
}

export function createAuth(store, secureCookies = false) {
  const transactions = new Map();
  const clientId = process.env.GOOGLE_CLIENT_ID?.trim();
  const clientSecret = process.env.GOOGLE_CLIENT_SECRET?.trim();
  const googleAvailable = Boolean(clientId && clientSecret);
  const dummySalt = randomBytes(16);
  const sessionCookie = secureCookies ? '__Host-cs_session' : 'cs_session';
  const oauthCookie = secureCookies ? '__Host-cs_google' : 'cs_google';
  const attemptsByEmail = new Map();
  let attemptWindow = 0;
  let attempts = 0;

  function cookie(name, value, age) {
    return name + '=' + value + '; Path=/; HttpOnly; SameSite=Lax; Max-Age=' + age + (secureCookies ? '; Secure' : '');
  }

  function clearExpired(entries) {
    const now = Date.now();
    for (const [key, entry] of entries) {
      if (entry.expires <= now) entries.delete(key);
    }
  }

  function current(request) {
    return store.session(cookieValue(request, sessionCookie));
  }

  function beginSession(request, response, account) {
    const id = token();
    store.replaceSession(cookieValue(request, sessionCookie), id, account.id, Date.now() + sessionAge * 1000);
    response.appendHeader('Set-Cookie', cookie(sessionCookie, id, sessionAge));
    return account;
  }

  function endSession(request, response) {
    store.endSession(cookieValue(request, sessionCookie));
    response.appendHeader('Set-Cookie', cookie(sessionCookie, '', 0));
  }

  async function emailAccount(data, registering) {
    const email = typeof data.email === 'string' ? data.email.trim().toLowerCase() : '';
    const { password } = data;
    if (!email || email.length > 254 || !emailPattern.test(email)) {
      return { status: 400, error: 'Enter a valid email address.' };
    }
    if (typeof password !== 'string' || password.length < 10 || password.length > 128) {
      return { status: 400, error: 'Password must be between 10 and 128 characters.' };
    }

    const now = Date.now();
    if (now >= attemptWindow) {
      attemptWindow = now + 60_000;
      attempts = 0;
      attemptsByEmail.clear();
    }
    const emailAttempts = attemptsByEmail.get(email) ?? 0;
    if (emailAttempts >= 12 || attempts >= 120) return { status: 429, error: 'Too many attempts. Try again in a minute.' };
    attempts++;
    attemptsByEmail.set(email, emailAttempts + 1);

    const key = 'email:' + email;
    const account = store.account(key);
    if (registering) {
      if (account) return { status: 409, error: 'Use the email sign-in page for this account.' };
      const salt = randomBytes(16);
      const hash = await derivePassword(password, salt, 64);
      const profile = { email, name: email, method: 'Email' };
      if (!store.createAccount(key, profile, salt, hash)) {
        return { status: 409, error: 'Use the email sign-in page for this account.' };
      }
      return { account: { id: key, profile } };
    }

    const hash = await derivePassword(password, account?.salt ?? dummySalt, 64);
    if (!account || !timingSafeEqual(hash, account.hash)) return { status: 401, error: 'Email or password is incorrect.' };
    return { account };
  }

  async function startGoogle(request, response, origin) {
    if (!googleAvailable) return '/login/google?error=unavailable';
    const { OAuth2Client } = await import('google-auth-library');
    const redirectUri = origin + '/auth/google/callback';
    const client = new OAuth2Client(clientId, clientSecret, redirectUri);
    const { codeVerifier, codeChallenge } = await client.generateCodeVerifierAsync();
    clearExpired(transactions);
    transactions.delete(cookieValue(request, oauthCookie));
    const state = token();
    const nonce = token();
    transactions.set(state, { codeVerifier, nonce, redirectUri, expires: Date.now() + oauthAge * 1000 });
    response.appendHeader('Set-Cookie', cookie(oauthCookie, state, oauthAge));
    return client.generateAuthUrl({
      scope: ['openid', 'email', 'profile'], state, nonce,
      code_challenge_method: 'S256', code_challenge: codeChallenge,
    });
  }

  async function finishGoogle(request, response, url) {
    const state = cookieValue(request, oauthCookie);
    const transaction = transactions.get(state);
    const code = url.searchParams.get('code');
    if (!state || state !== url.searchParams.get('state') ||
        !transaction || transaction.expires <= Date.now() ||
        transaction.redirectUri !== url.origin + url.pathname) return false;

    transactions.delete(state);
    response.appendHeader('Set-Cookie', cookie(oauthCookie, '', 0));
    if (!code) return false;
    const { OAuth2Client } = await import('google-auth-library');
    const client = new OAuth2Client(clientId, clientSecret, transaction.redirectUri);
    const { tokens } = await client.getToken({ code, codeVerifier: transaction.codeVerifier });
    if (!tokens.id_token) return false;
    const verified = await client.verifyIdToken({ idToken: tokens.id_token, audience: clientId });
    const profile = verified.getPayload();
    if (!profile?.sub || !profile.email_verified || !profile.email || profile.nonce !== transaction.nonce) return false;
    const key = 'google:' + profile.sub;
    store.createAccount(key, { email: profile.email, name: profile.name || profile.email, method: 'Google' });
    beginSession(request, response, { id: key });
    return true;
  }

  return { current, beginSession, endSession, emailAccount, startGoogle, finishGoogle, googleAvailable };
}
