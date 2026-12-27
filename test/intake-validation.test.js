import assert from 'node:assert/strict';
import { once } from 'node:events';
import { test } from 'node:test';
import { createApp } from '../src/server.js';

test('Email and SMS intake validate at the API before creating tickets', async t => {
  const app = createApp({ generateDraft: null });
  app.listen(0, '127.0.0.1');
  await once(app, 'listening');
  t.after(() => new Promise(resolve => app.close(resolve)));

  const origin = 'http://127.0.0.1:' + app.address().port;
  const jsonHeaders = { Origin: origin, 'Content-Type': 'application/json' };
  const session = await fetch(origin + '/api/auth/demo', {
    method: 'POST', headers: jsonHeaders, body: '{}',
  });
  assert.equal(session.status, 200);

  const cookie = session.headers.get('set-cookie').split(';')[0];
  const submit = input => fetch(origin + '/api/alerts', {
    method: 'POST', headers: { ...jsonHeaders, Cookie: cookie }, body: JSON.stringify(input),
  });
  const readQueue = async () => {
    const response = await fetch(origin + '/api/triage', { headers: { Cookie: cookie } });
    assert.equal(response.status, 200);
    return (await response.json()).tickets;
  };

  const email = { channel: 'email', sender: 'billing@example.invalid', subject: 'Account update', body: 'Update details.' };
  const sms = { channel: 'sms', sender: 'Parcel Desk', body: 'Your parcel arrived.' };
  const initialQueue = await readQueue();
  const submitRaw = body => fetch(origin + '/api/alerts', {
    method: 'POST', headers: { ...jsonHeaders, Cookie: cookie }, body,
  });
  const malformedUtf8 = Buffer.concat([
    Buffer.from('{"channel":"sms","sender":"Desk","body":"'),
    Buffer.from([0xff]), Buffer.from('"}'),
  ]);
  assert.equal((await submitRaw(malformedUtf8)).status, 400);
  const oversized = await submitRaw(JSON.stringify({ ...sms, body: '界'.repeat(6000) }));
  assert.equal(oversized.status, 413);
  assert.match((await oversized.json()).error, /size limit/);
  const invalidCases = [
    ['missing channel', { ...email, channel: undefined }],
    ['unsupported channel', { ...sms, channel: 'chat' }],
    ['missing email sender', { ...email, sender: undefined }],
    ['non-string SMS sender', { ...sms, sender: 12345 }],
    ['blank SMS sender', { ...sms, sender: ' \t ' }],
    ['oversized email sender', { ...email, sender: 's'.repeat(161) }],
    ['missing email subject', { ...email, subject: undefined }],
    ['blank email subject', { ...email, subject: ' \n ' }],
    ['oversized email subject', { ...email, subject: 's'.repeat(161) }],
    ['blank email message', { ...email, body: '  \n  ' }],
    ['missing SMS message', { ...sms, body: undefined }],
    ['oversized SMS message', { ...sms, body: 'm'.repeat(2001) }],
  ];
  for (const [label, invalidInput] of invalidCases) {
    const response = await submit(invalidInput);
    assert.equal(response.status, 400, label);
    assert.match((await response.json()).error, /sender, a message, and a subject for email/, label);
  }
  assert.deepEqual(await readQueue(), initialQueue, 'Invalid requests leave the workspace unchanged');

  const senderAtLimit = 'a'.repeat(160);
  const subjectAtLimit = 's'.repeat(160);
  const bodyAtLimit = 'A'.repeat(2000);
  const validCases = [
    {
      input: { ...email, sender: senderAtLimit, subject: subjectAtLimit, body: bodyAtLimit },
      evidence: { sender: senderAtLimit, subject: subjectAtLimit, body: bodyAtLimit, source: 'Submitted email' },
    },
    {
      input: { ...sms, sender: '  Parcel Desk  ', body: '\n  Your parcel arrived.\nPlease bring ID.  ' },
      evidence: { sender: 'Parcel Desk', subject: 'SMS from Parcel Desk', body: 'Your parcel arrived.\nPlease bring ID.', source: 'Submitted SMS' },
    },
  ];

  for (const { input, evidence } of validCases) {
    const response = await submit(input);
    assert.equal(response.status, 201, input.channel);
    const { tickets, selectedId } = await response.json();
    const ticket = tickets.find(item => item.id === selectedId);
    assert.equal(ticket.channel, input.channel);
    assert.equal(ticket.status, 'pending');
    for (const [field, value] of Object.entries(evidence)) {
      assert.equal(ticket.evidence[0][field], value, field);
    }
  }

  const saved = (await readQueue()).filter(ticket => ticket.custom);
  assert.deepEqual(saved.map(ticket => ticket.channel).sort(), ['email', 'sms']);
});
