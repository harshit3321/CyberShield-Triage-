import assert from 'node:assert/strict';
import { once } from 'node:events';
import { test } from 'node:test';
import { createApp } from '../src/server.js';

test('logout revokes all report and review-history downloads until the owner signs in again', async t => {
  const app = createApp({ generateDraft: null });
  app.listen(0, '127.0.0.1');
  await once(app, 'listening');
  t.after(() => new Promise(resolve => app.close(resolve)));
  const origin = 'http://127.0.0.1:' + app.address().port;
  const credentials = { email: 'revoked-session@example.invalid', password: 'Revocation test password' };
  const post = (path, body, cookie = '') => fetch(origin + path, {
    method: 'POST',
    headers: { Origin: origin, Cookie: cookie, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const get = (path, cookie = '') => fetch(origin + path, { headers: { Cookie: cookie } });

  const registered = await post('/api/auth/register', credentials);
  assert.equal(registered.status, 200);
  const oldCookie = registered.headers.get('set-cookie').split(';')[0];
  const created = await post('/api/alerts', {
    channel: 'email', sender: 'notice@example.invalid', subject: 'Account alert',
    body: 'Please review this suspicious account notice.',
  }, oldCookie);
  assert.equal(created.status, 201);
  const { selectedId } = await created.json();
  const drafted = await post('/api/tickets/' + selectedId + '/draft', {}, oldCookie);
  assert.equal(drafted.status, 200);
  const draftId = (await drafted.json()).tickets.find(ticket => ticket.id === selectedId).draft.id;
  assert.equal((await post('/api/tickets/' + selectedId + '/review', {
    decision: 'approve', note: 'Owner reviewed the evidence.', draftId,
  }, oldCookie)).status, 200);

  const privatePaths = [
    '/api/triage',
    '/api/reviews/export.pdf',
    '/api/tickets/' + selectedId + '/report.txt',
    '/api/tickets/' + selectedId + '/report.pdf',
  ];
  for (const path of privatePaths) assert.equal((await get(path, oldCookie)).status, 200, path);
  assert.equal((await post('/api/auth/logout', {}, oldCookie)).status, 200);
  for (const path of privatePaths) assert.equal((await get(path, oldCookie)).status, 401, path);
  assert.equal((await post('/api/tickets/' + selectedId + '/draft', {}, oldCookie)).status, 401);

  const signedIn = await post('/api/auth/login', credentials);
  assert.equal(signedIn.status, 200);
  const newCookie = signedIn.headers.get('set-cookie').split(';')[0];
  assert.notEqual(newCookie, oldCookie);
  for (const path of privatePaths) assert.equal((await get(path, newCookie)).status, 200, path);
});
