import assert from 'node:assert/strict';
import { once } from 'node:events';
import { test } from 'node:test';
import { createMockDraft } from '../src/draft.js';
import { createApp } from '../src/server.js';

test('live drafting capacity leaves local fallback available and recovers after provider failure', async t => {
  const busy = Promise.withResolvers();
  const finish = Promise.withResolvers();
  let calls = 0;
  const app = createApp({ generateDraft: async () => {
    if (++calls === 2) busy.resolve();
    await finish.promise;
    throw new Error('Simulated provider outage');
  } });
  app.listen(0, '127.0.0.1');
  await once(app, 'listening');
  t.after(async () => {
    finish.resolve();
    await new Promise(resolve => app.close(resolve));
  });
  const origin = 'http://127.0.0.1:' + app.address().port;
  const post = (path, body, cookie = '') => fetch(origin + path, {
    method: 'POST', headers: { Origin: origin, Cookie: cookie, 'Content-Type': 'application/json' },
    body: JSON.stringify(body), signal: AbortSignal.timeout(5000),
  });
  const session = await post('/api/auth/demo', {});
  const cookie = session.headers.get('set-cookie').split(';')[0];
  const response = await fetch(origin + '/api/triage', { headers: { Cookie: cookie } });
  const { tickets } = await response.json();
  const paths = tickets.map(ticket => '/api/tickets/' + ticket.id + '/draft');
  const first = post(paths[0], {}, cookie);
  const second = post(paths[1], {}, cookie);
  await Promise.race([busy.promise, first, second]);
  try {
    assert.equal(calls, 2);
    assert.equal((await post(paths[2], {}, cookie)).status, 503);
    const fallback = await post(paths[2], { mode: 'mock' }, cookie);
    assert.equal(fallback.status, 200);
    const ticket = (await fallback.json()).tickets.find(item => item.id === tickets[2].id);
    assert.equal(ticket.draft.mode, 'mock');
    assert.equal(ticket.status, 'pending');
  } finally {
    finish.resolve();
    assert.deepEqual((await Promise.all([first, second])).map(result => result.status), [502, 502]);
  }
  assert.equal((await post(paths[0], {}, cookie)).status, 502);
  assert.equal(calls, 3);
});

test('simultaneous draft requests share one generation and cannot be approved mid-flight', async t => {
  let generateCount = 0;
  let release;
  let signalStarted;
  const started = new Promise(resolve => { signalStarted = resolve; });
  const gate = new Promise(resolve => { release = resolve; });
  const app = createApp({ generateDraft: async ticket => {
    generateCount++;
    signalStarted();
    await gate;
    return createMockDraft(ticket);
  } });
  app.listen(0, '127.0.0.1');
  await once(app, 'listening');
  t.after(() => new Promise(resolve => app.close(resolve)));
  const origin = 'http://127.0.0.1:' + app.address().port;
  let cookie = '';
  const post = (path, body) => fetch(origin + path, {
    method: 'POST',
    headers: { Origin: origin, Cookie: cookie, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const session = await post('/api/auth/demo', {});
  cookie = session.headers.get('set-cookie').split(';')[0];
  const queue = await fetch(origin + '/api/triage', { headers: { Cookie: cookie } });
  const selectedId = (await queue.json()).tickets[0].id;
  const path = '/api/tickets/' + selectedId;

  const first = post(path + '/draft', {});
  await started;
  assert.equal((await post(path + '/draft', { mode: 'mock' })).status, 409);
  const second = post(path + '/draft', {});
  assert.equal((await post(path + '/review', { decision: 'approve', note: 'Too early' })).status, 409);
  release();
  const responses = await Promise.all([first, second]);
  assert.deepEqual(responses.map(response => response.status), [200, 200]);
  const snapshots = await Promise.all(responses.map(response => response.json()));
  const drafts = snapshots.map(snapshot => snapshot.tickets.find(ticket => ticket.id === selectedId).draft);
  assert.equal(generateCount, 1);
  assert.equal(drafts[0].id, drafts[1].id);
  assert.equal(snapshots[0].reviewHistory.length, 0);
  assert.equal(snapshots[1].reviewHistory.length, 0);
  const retried = await post(path + '/draft', {});
  assert.equal(retried.status, 200);
  assert.equal((await retried.json()).tickets.find(ticket => ticket.id === selectedId).draft.id, drafts[0].id);
  assert.equal(generateCount, 1);
});

test('resetting samples invalidates an in-flight draft even when ticket IDs are reused', async t => {
  const started = Promise.withResolvers();
  const release = Promise.withResolvers();
  let calls = 0;
  const app = createApp({ generateDraft: async ticket => {
    if (++calls === 1) {
      started.resolve();
      await release.promise;
    }
    return createMockDraft(ticket);
  } });
  await new Promise(resolve => app.listen(0, '127.0.0.1', resolve));
  t.after(() => { release.resolve(); return new Promise(resolve => app.close(resolve)); });
  const origin = 'http://127.0.0.1:' + app.address().port;
  let cookie;
  const post = (path, body = {}) => fetch(origin + path, {
    method: 'POST',
    headers: { Origin: origin, Cookie: cookie ?? '', 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  cookie = (await post('/api/auth/demo')).headers.get('set-cookie').split(';')[0];
  const snapshot = await fetch(origin + '/api/triage', { headers: { Cookie: cookie } }).then(result => result.json());
  const id = snapshot.tickets[0].id;
  const path = '/api/tickets/' + id + '/draft';
  const pending = post(path);
  await started.promise;
  const refused = await post('/api/demo/reset', { scope: 'all' });
  assert.equal(refused.status, 400);
  assert.match((await refused.json()).error, /does not accept options/);
  const blocked = await post('/api/tickets/' + id + '/review', { decision: 'approve', note: '' });
  assert.equal(blocked.status, 409, 'Invalid reset left the in-flight draft attached to its ticket revision');
  const reset = await post('/api/demo/reset').then(result => result.json());
  assert.equal(reset.tickets.find(ticket => ticket.id === id).draft, null);
  const fresh = await post(path).then(result => result.json());
  const freshId = fresh.tickets.find(ticket => ticket.id === id).draft.id;
  release.resolve();
  assert.equal((await pending).status, 409);
  const latest = await fetch(origin + '/api/triage', { headers: { Cookie: cookie } }).then(result => result.json());
  assert.equal(latest.tickets.find(ticket => ticket.id === id).draft.id, freshId);
  assert.equal(latest.tickets.find(ticket => ticket.id === id).status, 'pending');
  assert.deepEqual(latest.reviewHistory, []);
});
