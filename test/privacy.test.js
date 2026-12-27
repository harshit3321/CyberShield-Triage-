import assert from 'node:assert/strict';
import { once } from 'node:events';
import { inflateSync } from 'node:zlib';
import { test } from 'node:test';
import { createApp } from '../src/server.js';

function evidenceAttachment(bytes) {
  const pdf = bytes.toString('latin1');
  assert.match(pdf, /^%PDF-/);
  const embedded = pdf.slice(pdf.indexOf('/Type /EmbeddedFile'));
  const stream = /\/Length (\d+)[\s\S]*?stream\r?\n/.exec(embedded);
  assert.ok(stream, 'Review PDF has its UTF-8 evidence attachment');
  const start = stream.index + stream[0].length;
  return inflateSync(Buffer.from(embedded.slice(start, start + Number(stream[1])), 'latin1')).toString('utf8');
}

test('two accounts cannot approve, read or export each other’s Email and SMS reviews', async t => {
  const app = createApp({ generateDraft: null });
  app.listen(0, '127.0.0.1');
  await once(app, 'listening');
  t.after(() => new Promise(resolve => app.close(resolve)));
  const origin = 'http://127.0.0.1:' + app.address().port;
  const post = (cookie, path, body) => fetch(origin + path, {
    method: 'POST',
    headers: { Origin: origin, Cookie: cookie, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const get = (cookie, path) => fetch(origin + path, { headers: { Cookie: cookie } });
  const register = async email => {
    const response = await post('', '/api/auth/register',
      { email, password: 'Account-isolation test password' });
    assert.equal(response.status, 200);
    return response.headers.get('set-cookie').split(';')[0];
  };
  const first = await register('first-reviewer@example.invalid');
  const second = await register('second-reviewer@example.invalid');
  const records = [
    {
      cookie: first, other: second, label: 'First',
      messages: [
        { channel: 'email', sender: 'first@example.invalid', subject: 'First email', body: 'First private email evidence.' },
        { channel: 'sms', sender: 'First Desk', body: 'First private SMS evidence.' },
      ],
    },
    {
      cookie: second, other: first, label: 'Second',
      messages: [
        { channel: 'email', sender: 'second@example.invalid', subject: 'Second email', body: 'Second private email evidence.' },
        { channel: 'sms', sender: 'Second Desk', body: 'Second private SMS evidence.' },
      ],
    },
  ];

  for (const record of records) {
    for (const input of record.messages) {
      const created = await post(record.cookie, '/api/alerts', input);
      assert.equal(created.status, 201);
      const { selectedId } = await created.json();
      const path = '/api/tickets/' + selectedId;
      const drafted = await post(record.cookie, path + '/draft', {});
      assert.equal(drafted.status, 200);
      const ticket = (await drafted.json()).tickets.find(item => item.id === selectedId);
      const reason = record.label + ' reviewer checked ' + input.channel + ' evidence.';

      assert.equal((await post(record.other, path + '/review',
        { decision: 'approve', note: 'Cross-account attempt', draftId: ticket.draft.id })).status, 404);
      assert.equal((await get(record.other, path + '/report.txt')).status, 404);
      assert.equal((await get(record.other, path + '/report.pdf')).status, 404);

      const approved = await post(record.cookie, path + '/review',
        { decision: 'approve', note: reason, draftId: ticket.draft.id });
      assert.equal(approved.status, 200);
      assert.equal((await approved.json()).tickets.find(item => item.id === selectedId).status, 'approved');
    }
  }

  for (const record of records) {
    const exported = await get(record.cookie, '/api/reviews/export.pdf');
    assert.equal(exported.status, 200);
    assert.equal(exported.headers.get('cache-control'), 'private, no-store');
    assert.equal(exported.headers.get('vary'), 'Cookie');
    assert.equal(exported.headers.get('cross-origin-resource-policy'), 'same-origin');
    assert.match(exported.headers.get('content-disposition'), /^attachment; filename=/);
    const evidence = evidenceAttachment(Buffer.from(await exported.arrayBuffer()));
    for (const input of record.messages) {
      assert.ok(evidence.includes(input.body));
      assert.ok(evidence.includes('Reason: ' + record.label + ' reviewer checked ' + input.channel + ' evidence.'));
    }
    const other = records.find(item => item !== record);
    for (const input of other.messages) assert.ok(!evidence.includes(input.body));
    assert.ok(!evidence.includes(other.label + ' reviewer checked'));
  }
});

test('account-scoped text and PDF downloads use private cache headers', async t => {
  const app = createApp({ generateDraft: null });
  app.listen(0, '127.0.0.1');
  await once(app, 'listening');
  t.after(() => new Promise(resolve => app.close(resolve)));
  const origin = 'http://127.0.0.1:' + app.address().port;
  const session = await fetch(origin + '/api/auth/demo', {
    method: 'POST', headers: { Origin: origin, 'Content-Type': 'application/json' }, body: '{}',
  });
  const cookie = session.headers.get('set-cookie').split(';')[0];
  const queue = await fetch(origin + '/api/triage', { headers: { Cookie: cookie } });
  const id = (await queue.json()).tickets[0].id;

  for (const path of ['/api/tickets/' + id + '/report.txt', '/api/tickets/' + id + '/report.pdf']) {
    const response = await fetch(origin + path, { headers: { Cookie: cookie } });
    assert.equal(response.status, 200, path);
    assert.equal(response.headers.get('cache-control'), 'private, no-store', path);
    assert.equal(response.headers.get('vary'), 'Cookie', path);
    assert.equal(response.headers.get('cross-origin-resource-policy'), 'same-origin', path);
    assert.match(response.headers.get('content-disposition'), /^attachment; filename=/, path);
    await response.arrayBuffer();
  }
});
