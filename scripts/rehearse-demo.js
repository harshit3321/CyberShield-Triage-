import assert from 'node:assert/strict';
import { once } from 'node:events';
import { test } from 'node:test';
import { createApp } from '../src/server.js';

async function startWorkspace() {
  const server = createApp({ generateDraft: null });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  return {
    origin: 'http://127.0.0.1:' + server.address().port,
    stop: () => new Promise((resolve, reject) => {
      server.close(error => error ? reject(error) : resolve());
    }),
  };
}

async function request(origin, path, { body, cookie, expected = 200 } = {}) {
  const headers = new Headers();
  if (cookie) headers.set('Cookie', cookie);
  if (body !== undefined) {
    headers.set('Origin', origin);
    headers.set('Content-Type', 'application/json');
  }
  const response = await fetch(origin + path, {
    headers,
    method: body === undefined ? 'GET' : 'POST',
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(5000),
  });
  assert.equal(response.status, expected, path);
  return response;
}

test('CyberShield judging rehearsal', async t => {
  const { origin, stop } = await startWorkspace();
  t.after(stop);
  let cookie;
  await t.test('start a keyless mock session on loopback', async () => {
    const health = await request(origin, '/healthz');
    assert.equal((await health.json()).status, 'ready');
    await request(origin, '/api/triage', { expected: 401 });
    const session = await request(origin, '/api/auth/demo', { body: {} });
    cookie = session.headers.get('set-cookie')?.split(';')[0];
    assert.ok(cookie, 'demo session returns a cookie');
    const queue = await request(origin, '/api/triage', { cookie });
    const snapshot = await queue.json();
    assert.equal(snapshot.draftMode, 'mock');
    assert.equal(snapshot.llmAvailable, false);
    assert.deepEqual(snapshot.reviewHistory, []);
  });
});
