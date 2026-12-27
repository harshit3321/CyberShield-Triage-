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
  const regionResponse = await fetch(origin + '/api/phone-regions');
  assert.equal(regionResponse.status, 200);
  const { regions } = await regionResponse.json();
  assert.ok(Object.keys(regions).length > 230);
  assert.equal(regions.IN, '91');
  assert.equal(regions.GB, '44');
  assert.equal(regions.US, regions.CA);
  assert.equal(regions.BR, '55');
  assert.equal(regions.ZA, '27');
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

  for (const input of [
    { ...sms, smsCountry: 'ZZ', sender: '07700 900123' },
    { ...sms, smsCountry: 'GB', sender: '+91 98765 43210' },
    { ...sms, smsCountry: 'IN', sender: 'Parcel Desk' },
    { ...sms, smsCountry: 'IN', sender: '123' },
  ]) assert.equal((await submit(input)).status, 400);
  assert.equal((await readQueue()).filter(ticket => ticket.custom).length, 2);

  const normalized = await submit({ ...sms, smsCountry: 'GB', sender: '07700 900123' });
  assert.equal(normalized.status, 201);
  const { tickets, selectedId } = await normalized.json();
  assert.equal(tickets.find(ticket => ticket.id === selectedId).evidence[0].sender, '+447700900123');
});

test('OCR runtime assets are served locally with worker-specific WebAssembly permission', async t => {
  const app = createApp({ generateDraft: null });
  app.listen(0, '127.0.0.1');
  await once(app, 'listening');
  t.after(() => new Promise(resolve => app.close(resolve)));
  const origin = 'http://127.0.0.1:' + app.address().port;
  for (const [asset, type] of [
    ['/ocr/tesseract.esm.min.js', 'text/javascript'], ['/ocr/worker.min.js', 'text/javascript'],
    ['/ocr/tesseract-core-lstm.wasm.js', 'text/javascript'], ['/ocr/eng.traineddata.gz', 'application/gzip'],
    ['/ocr/hin.traineddata.gz', 'application/gzip'],
  ]) {
    const response = await fetch(origin + asset);
    assert.equal(response.status, 200, asset);
    assert.equal(response.headers.get('content-type'), type);
    assert.equal(response.headers.get('content-security-policy').includes('wasm-unsafe-eval'), asset.endsWith('/worker.min.js'));
    assert.ok((await response.arrayBuffer()).byteLength > 0, asset);
  }
  assert.equal((await fetch(origin + '/ocr/package.json')).status, 404);
});
