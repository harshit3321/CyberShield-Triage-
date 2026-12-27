import assert from 'node:assert/strict';
import { once } from 'node:events';
import { request } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { deploymentConfig } from '../src/deployment.js';
import { createApp } from '../src/server.js';

function proxyRequest(url, options) {
  return new Promise((resolve, reject) => {
    const req = request(url, options, res => {
      const chunks = [];
      res.on('data', chunk => chunks.push(chunk));
      res.on('error', reject);
      res.on('end', () => resolve(new Response(Buffer.concat(chunks), {
        status: res.statusCode, headers: res.headers,
      })));
    });
    req.on('error', reject);
    req.end(options.body);
  });
}

test('Railway deployment uses the mounted database and requires a public domain and volume', () => {
  const env = { RAILWAY_PROJECT_ID: 'example', RAILWAY_PUBLIC_DOMAIN: 'example.up.railway.app', PORT: '8080' };
  assert.throws(() => deploymentConfig({ ...env, RAILWAY_PUBLIC_DOMAIN: '' }), /public domain/);
  assert.throws(() => deploymentConfig(env), /persistent volume/);
  assert.throws(() => deploymentConfig({ PUBLIC_ORIGIN: 'http://example.org' }), /HTTPS origin/);
  assert.deepEqual(deploymentConfig({ ...env, RAILWAY_VOLUME_MOUNT_PATH: tmpdir() }), {
    port: 8080, host: '0.0.0.0', publicOrigin: 'https://example.up.railway.app',
    databasePath: join(tmpdir(), 'cybershield.sqlite'),
  });
  assert.equal(deploymentConfig({}).host, '127.0.0.1');
});

test('port configuration rejects accidental ephemeral and nondecimal public ports', () => {
  for (const value of ['', '  ', '0x50', '3e3', '-1', '65536']) {
    assert.throws(() => deploymentConfig({ PORT: value }), /decimal TCP port/, value);
  }
  assert.throws(() => deploymentConfig({ PORT: '0', PUBLIC_ORIGIN: 'https://demo.example' }), /fixed, nonzero PORT/);
  assert.equal(deploymentConfig({ PORT: '0' }).port, 0);
  assert.equal(deploymentConfig({ PORT: ' 8080 ' }).port, 8080);
  assert.equal(deploymentConfig({}).port, 3000);
});

test('public email sign-in accepts the configured HTTPS origin and issues a secure session', async t => {
  const publicOrigin = 'https://example.up.railway.app';
  const host = new URL(publicOrigin).host;
  const app = createApp({ publicOrigin, generateDraft: null });
  app.listen(0, '127.0.0.1');
  await once(app, 'listening');
  t.after(() => new Promise(resolve => app.close(resolve)));
  const backend = 'http://127.0.0.1:' + app.address().port;
  const health = await proxyRequest(backend + '/healthz', { headers: { Host: 'healthcheck.railway.app' } });
  assert.deepEqual(await health.json(), { status: 'ready' });
  assert.equal((await proxyRequest(backend + '/login', { headers: { Host: 'healthcheck.railway.app' } })).status, 403);

  const credentials = { email: 'hosted-reviewer@example.invalid', password: 'Hosted test workspace password' };
  const signIn = (path, origin) => proxyRequest(backend + path, {
    method: 'POST',
    headers: { Host: host, Origin: origin, 'Content-Type': 'application/json' },
    body: JSON.stringify(credentials),
  });
  assert.equal((await signIn('/api/auth/register', backend)).status, 403);
  assert.equal((await signIn('/api/auth/register', publicOrigin)).status, 200);
  const login = await signIn('/api/auth/login', publicOrigin);
  assert.equal(login.status, 200);
  const cookie = login.headers.get('set-cookie');
  assert.match(cookie, /^__Host-cs_session=.+; Path=\/; HttpOnly; SameSite=Lax; Max-Age=\d+; Secure$/);
  assert.equal(login.headers.get('strict-transport-security'), 'max-age=31536000');
  const workspace = await proxyRequest(backend + '/api/triage', { headers: { Host: host, Cookie: cookie.split(';')[0] } });
  assert.equal(workspace.status, 200);
  assert.equal((await workspace.json()).draftMode, 'mock');
});
