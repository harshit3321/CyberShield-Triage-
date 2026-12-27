import assert from 'node:assert/strict';
import { once } from 'node:events';
import { test } from 'node:test';
import { createMockDraft } from '../src/draft.js';
import { createApp } from '../src/server.js';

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
