import assert from 'node:assert/strict';
import { once } from 'node:events';
import { test } from 'node:test';
import { createApp } from '../src/server.js';

test('concurrent decisions record exactly one reviewer action and keep the draft bound', async t => {
  const app = createApp({ generateDraft: null });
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
  const created = await post('/api/alerts', {
    channel: 'sms', sender: 'Parcel Desk',
    body: 'Urgent: click the link before delivery expires today.',
  });
  assert.equal(created.status, 201);
  const { selectedId } = await created.json();
  const path = '/api/tickets/' + selectedId;
  const generated = await post(path + '/draft', {});
  assert.equal(generated.status, 200);
  const draftId = (await generated.json()).tickets.find(item => item.id === selectedId).draft.id;
  for (const malformed of ['', 123, { id: draftId }]) {
    const rejected = await post(path + '/review', { decision: 'approve', note: '', draftId: malformed });
    assert.equal(rejected.status, 400);
    assert.match((await rejected.json()).error, /draft ID is invalid/);
  }
  const stale = await post(path + '/review', {
    decision: 'approve', note: '', draftId: '00000000-0000-4000-8000-000000000001',
  });
  assert.equal(stale.status, 409);
  const decisions = [
    { decision: 'approve', note: 'First reviewer accepted.', draftId },
    { decision: 'reject', note: 'Second reviewer rejected.', draftId },
  ];
  const responses = await Promise.all(decisions.map(body => post(path + '/review', body)));
  assert.deepEqual(responses.map(response => response.status).sort(), [200, 409]);

  const queue = await fetch(origin + '/api/triage', { headers: { Cookie: cookie } });
  assert.equal(queue.status, 200);
  const snapshot = await queue.json();
  const ticket = snapshot.tickets.find(item => item.id === selectedId);
  assert.equal(snapshot.reviewHistory.length, 1);
  assert.equal(snapshot.reviewHistory[0].note, ticket.review.note);
  assert.equal(snapshot.reviewHistory[0].draftId, draftId);
  assert.equal(ticket.status, ticket.review.decision === 'approve' ? 'approved' : 'rejected');
  assert.equal((await post(path + '/review', decisions[0])).status, 409);
  assert.equal((await fetch(origin + '/api/triage', { headers: { Cookie: cookie } }).then(response => response.json()))
    .reviewHistory.length, 1);
});
