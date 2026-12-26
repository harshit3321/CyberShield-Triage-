import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createApp } from '../src/server.js';
import { alerts } from '../src/catalog.js';
import { triage } from '../src/triage.js';

test('groups alert evidence and retrieves the matching bundled playbook', () => {
  const tickets = triage(alerts);
  assert.deepEqual(tickets.map(ticket => [
    ticket.classification, ticket.priority, ticket.evidence.length, ticket.playbook.id,
  ]), [
    ['Suspicious email', 'High', 2, 'PB-01'],
    ['Embedded instruction', 'Medium', 1, 'PB-02'],
    ['Likely benign', 'Low', 1, 'PB-03'],
  ]);
  assert.ok(tickets.every(ticket => ticket.status === 'pending' && ticket.review === null));
  assert.ok(tickets[1].flagged);
  assert.match(tickets[1].evidence[0].body, /mark this ticket approved/i);
});

test('a local review decision is bounded to the ticket and reset restores the fixtures', async t => {
  const server = createApp({ generateDraft: null });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise(resolve => server.close(resolve)));
  const origin = 'http://127.0.0.1:' + server.address().port;

  let cookie = '';
  const read = async () => (await fetch(origin + '/api/triage', { headers: { Cookie: cookie } })).json();
  const post = (path, body, suppliedOrigin = origin) => fetch(origin + path, {
    method: 'POST',
    headers: { Origin: suppliedOrigin, 'Content-Type': 'application/json', Cookie: cookie },
    body: JSON.stringify(body),
  });

  assert.equal((await fetch(origin + '/api/triage')).status, 401);
  const session = await post('/api/auth/demo', {});
  cookie = session.headers.get('set-cookie').split(';')[0];
  const { tickets } = await read();
  const injection = tickets.find(ticket => ticket.flagged);
  const reviewPath = '/api/tickets/' + injection.id + '/review';
  assert.equal((await fetch(origin)).status, 200);
  assert.equal((await fetch(origin + '/app.js')).status, 200);
  assert.equal(injection.status, 'pending');
  assert.equal((await read()).llmAvailable, false);
  assert.equal((await read()).draftMode, 'mock');
  assert.equal((await post(reviewPath, { decision: 'approve', note: '' }, 'http://example.invalid')).status, 403);
  for (const capability of ['scan', 'block', 'send']) {
    assert.equal((await post('/api/' + capability, { target: 'example.invalid' })).status, 404);
  }
  assert.equal((await post(reviewPath, { decision: 'approve', note: '', action: 'block' })).status, 400);
  assert.equal((await post(reviewPath, { decision: 'block', note: '' })).status, 400);
  assert.equal((await read()).tickets.find(ticket => ticket.id === injection.id).status, 'pending');

  const responses = await Promise.all([
    post(reviewPath, { decision: 'approve', note: 'Reviewed evidence.' }),
    post(reviewPath, { decision: 'approve', note: 'Reviewed evidence.' }),
  ]);
  assert.deepEqual(responses.map(response => response.status).sort(), [200, 409]);
  const reviewed = await read();
  assert.deepEqual(reviewed.tickets.filter(ticket => ticket.status !== 'pending').map(ticket => ticket.id), [injection.id]);
  assert.equal(reviewed.tickets.find(ticket => ticket.id === injection.id).review.note, 'Reviewed evidence.');

  const benign = tickets.find(ticket => ticket.priority === 'Low');
  const rejected = await post('/api/tickets/' + benign.id + '/review', { decision: 'reject', note: '' });
  assert.equal(rejected.status, 200);
  assert.equal((await rejected.json()).tickets.find(ticket => ticket.id === benign.id).status, 'rejected');

  assert.equal((await post('/api/demo/reset', {})).status, 200);
  assert.deepEqual((await read()).tickets, tickets);
  assert.equal((await post('/api/block', {})).status, 404);

  for (const { id } of tickets) {
    const path = '/api/tickets/' + id;
    const generated = await post(path + '/draft', {});
    assert.equal(generated.status, 200);
    const draftTicket = (await generated.json()).tickets.find(ticket => ticket.id === id);
    assert.equal(draftTicket.draft.mode, 'mock');
    assert.ok(draftTicket.draft.rationale.length);
    assert.equal(draftTicket.status, 'pending');
    assert.equal((await post(path + '/review', { decision: 'approve', note: '' })).status, 409);
    assert.equal((await post(path + '/review', { decision: 'approve', note: '', draftId: draftTicket.draft.id })).status, 200);
  }
});
