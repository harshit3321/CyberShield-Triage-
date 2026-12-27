import assert from 'node:assert/strict';
import { once } from 'node:events';
import { test } from 'node:test';
import { createApp } from '../src/server.js';

test('Email and SMS retries are concurrent-safe, bounded and compatible with unkeyed clients', async t => {
  const app = createApp({ generateDraft: null });
  app.listen(0, '127.0.0.1');
  await once(app, 'listening');
  t.after(() => new Promise(resolve => app.close(resolve)));
  const origin = 'http://127.0.0.1:' + app.address().port;
  let cookie = '';
  const post = (path, body, key) => fetch(origin + path, {
    method: 'POST', headers: { Origin: origin, Cookie: cookie, 'Content-Type': 'application/json',
      ...(key === undefined ? {} : { 'Idempotency-Key': key }) }, body: JSON.stringify(body),
  });
  cookie = (await post('/api/auth/demo', {})).headers.get('set-cookie').split(';')[0];
  for (const channel of ['email', 'sms']) {
    const input = { channel, sender: 'Desk', subject: 'Review request', body: 'Please review this notice.' };
    const responses = await Promise.all(Array.from({ length: 5 }, () => post('/api/alerts', input, channel)));
    assert.deepEqual(responses.map(r => r.status).sort(), [200, 200, 200, 200, 201]);
    const states = await Promise.all(responses.map(r => r.json()));
    const id = states[0].selectedId;
    assert.ok(states.every(s => s.selectedId === id));
    assert.equal((await post('/api/alerts', { ...input, body: 'Changed evidence' }, channel)).status, 409);
    assert.equal((await post('/api/alerts', { ...input, body: '  Please review this notice.  ' }, channel)).status, 200);
    assert.equal((await post('/api/alerts', input, channel + '-new')).status, 201);
  }
  const input = { channel: 'sms', sender: 'Desk', body: 'One notice' };
  for (const key of ['', 'two keys', 'a,b', 'x'.repeat(129)]) {
    assert.equal((await post('/api/alerts', input, key)).status, 400);
  }
  assert.equal((await post('/api/alerts', input)).status, 201);
  assert.equal((await post('/api/alerts', input)).status, 201);
  const uk = { ...input, sender: '07700 900123', smsCountry: 'GB' };
  const sent = await post('/api/alerts', uk, 'uk-phone');
  assert.equal(sent.status, 201);
  const retried = await post('/api/alerts', { ...uk, sender: '+44 7700 900123' }, 'uk-phone');
  assert.equal(retried.status, 200);
  assert.equal((await retried.json()).selectedId, (await sent.json()).selectedId);
  for (let i = 7; i < 50; i++) assert.equal((await post('/api/alerts', input)).status, 201);
  assert.equal((await post('/api/alerts', input, 'new-at-limit')).status, 409);
  assert.equal((await post('/api/alerts', { channel: 'sms', sender: 'Desk', subject: 'Review request', body: 'Please review this notice.' }, 'sms')).status, 200);
});
