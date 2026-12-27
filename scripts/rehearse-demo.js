import assert from 'node:assert/strict';
import { once } from 'node:events';
import { test } from 'node:test';
import { createApp } from '../src/server.js';

const sampleCases = [
  { classification: 'Likely benign', playbook: 'PB-03', priority: 'Low', evidenceCount: 1 },
  { classification: 'Suspicious email', playbook: 'PB-01', priority: 'High', evidenceCount: 2 },
  { classification: 'Embedded instruction', playbook: 'PB-02', priority: 'Medium', evidenceCount: 1 },
];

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
  let initial;
  await t.test('start a keyless mock session on loopback', async () => {
    const health = await request(origin, '/healthz');
    assert.equal((await health.json()).status, 'ready');
    await request(origin, '/api/triage', { expected: 401 });
    const session = await request(origin, '/api/auth/demo', { body: {} });
    cookie = session.headers.get('set-cookie')?.split(';')[0];
    assert.ok(cookie, 'demo session returns a cookie');
    const queue = await request(origin, '/api/triage', { cookie });
    initial = await queue.json();
    assert.equal(initial.draftMode, 'mock');
    assert.equal(initial.llmAvailable, false);
    assert.deepEqual(initial.reviewHistory, []);
  });
  assert.ok(initial, 'session setup must succeed before checking samples');

  for (const scenario of sampleCases) {
    await t.test('triage and draft: ' + scenario.classification, async () => {
      const ticket = initial.tickets.find(item => item.classification === scenario.classification);
      assert.ok(ticket, 'the expected sample is present');
      assert.equal(ticket.priority, scenario.priority);
      assert.equal(ticket.playbook.id, scenario.playbook);
      assert.equal(ticket.evidence.length, scenario.evidenceCount);
      assert.equal(ticket.flagged, scenario.classification === 'Embedded instruction');
      const response = await request(origin, '/api/tickets/' + ticket.id + '/draft', { cookie, body: {} });
      const snapshot = await response.json();
      const drafted = snapshot.tickets.find(item => item.id === ticket.id);
      assert.equal(drafted.status, 'pending');
      assert.equal(drafted.review, null);
      assert.equal(drafted.draft.mode, 'mock');
      assert.ok(drafted.draft.rationale.length);
      assert.ok(drafted.draft.rationale.every(fact => ticket.evidence.some(alert => alert.id === fact.alertId)));
      assert.ok(ticket.playbook.steps[drafted.draft.focusStep - 1]);
      assert.deepEqual(snapshot.reviewHistory, []);
    });
  }
});
