import assert from 'node:assert/strict';
import { once } from 'node:events';
import { test } from 'node:test';
import { createApp } from '../src/server.js';

test('local accounts isolate submitted email and SMS alerts from other reviewers and live drafting', async t => {
  let liveCalls = 0;
  const app = createApp({ generateDraft: async () => { liveCalls++; throw new Error('Unexpected live request'); } });
  app.listen(0, '127.0.0.1');
  await once(app, 'listening');
  t.after(() => new Promise(resolve => app.close(resolve)));
  const origin = 'http://127.0.0.1:' + app.address().port;
  const credentials = { email: 'reviewer@example.invalid', password: 'Demo workspace test password' };
  const post = (path, body, cookie = '') => fetch(origin + path, {
    method: 'POST',
    headers: { Origin: origin, Cookie: cookie, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const readCookie = response => response.headers.get('set-cookie').split(';')[0];
  const registration = await post('/api/auth/register', credentials);
  assert.equal(registration.status, 200);
  const accountCookie = readCookie(registration);
  assert.match(registration.headers.get('set-cookie'), /HttpOnly; SameSite=Lax/);
  assert.equal((await post('/api/auth/login', { ...credentials, password: 'Wrong test password' })).status, 401);

  const alerts = [
    { channel: 'email', sender: 'account@example.invalid', subject: 'Account review', body: 'Enter your password immediately.' },
    { channel: 'sms', sender: 'Delivery', body: 'Click the link now. Your package expires today.' },
  ];
  const created = [];
  for (const [index, input] of alerts.entries()) {
    const response = await post('/api/alerts', input, accountCookie);
    assert.equal(response.status, 201);
    const snapshot = await response.json();
    const ticket = snapshot.tickets.find(item => item.id === snapshot.selectedId);
    assert.equal(ticket.playbook.id, index === 0 ? 'PB-01' : 'PB-05');
    created.push(ticket.id);
    const draft = await post('/api/tickets/' + ticket.id + '/draft', {}, accountCookie);
    assert.equal(draft.status, 200);
    const drafted = (await draft.json()).tickets.find(item => item.id === ticket.id);
    assert.equal(drafted.status, 'pending');
    assert.equal(drafted.draft.mode, 'mock');
  }
  assert.equal(liveCalls, 0);

  const demo = readCookie(await post('/api/auth/demo', {}));
  const reportPath = '/api/tickets/' + created[0] + '/report.txt';
  assert.equal((await fetch(origin + reportPath)).status, 401);
  assert.equal((await fetch(origin + reportPath, { headers: { Cookie: demo } })).status, 404);
  const report = await fetch(origin + reportPath, { headers: { Cookie: accountCookie } });
  assert.equal(report.status, 200);
  assert.match(report.headers.get('content-disposition'), /^attachment; filename="cybershield-incident-/);
  const reportText = await report.text();
  assert.match(reportText, /Review status: Awaiting review/);
  assert.match(reportText, /Trusted playbook: PB-01/);
  assert.match(reportText, /Draft: Local mock/);
  assert.doesNotMatch(reportText, /Enter your password immediately/);

  const pdfPath = '/api/tickets/' + created[0] + '/report.pdf';
  assert.equal((await fetch(origin + pdfPath)).status, 401);
  assert.equal((await fetch(origin + pdfPath, { headers: { Cookie: demo } })).status, 404);
  const pendingPdf = await fetch(origin + pdfPath, { headers: { Cookie: accountCookie } });
  assert.equal(pendingPdf.status, 200);
  assert.equal(pendingPdf.headers.get('content-type'), 'application/pdf');
  assert.match(pendingPdf.headers.get('content-disposition'), /^attachment; filename="cybershield-incident-.*\.pdf"$/);
  const pendingBytes = Buffer.from(await pendingPdf.arrayBuffer());
  assert.equal(pendingBytes.subarray(0, 5).toString(), '%PDF-');
  assert.ok(pendingBytes.length > 1000);
  const smsPdf = await fetch(origin + '/api/tickets/' + created[1] + '/report.pdf',
    { headers: { Cookie: accountCookie } });
  assert.equal(smsPdf.status, 200);
  assert.equal(Buffer.from(await smsPdf.arrayBuffer()).subarray(0, 5).toString(), '%PDF-');

  const drafted = (await fetch(origin + '/api/triage', { headers: { Cookie: accountCookie } }).then(response => response.json()))
    .tickets.find(ticket => ticket.id === created[0]);
  const approval = await post('/api/tickets/' + created[0] + '/review',
    { decision: 'approve', note: 'Verified via known channel.', draftId: drafted.draft.id }, accountCookie);
  assert.equal(approval.status, 200);
  const reviewedPdf = await fetch(origin + pdfPath, { headers: { Cookie: accountCookie } });
  assert.equal(reviewedPdf.status, 200);
  assert.equal(Buffer.from(await reviewedPdf.arrayBuffer()).subarray(0, 5).toString(), '%PDF-');

  const otherQueue = await fetch(origin + '/api/triage', { headers: { Cookie: demo } });
  assert.equal((await otherQueue.json()).tickets.some(ticket => ticket.custom), false);
  assert.equal((await post('/api/tickets/' + created[0] + '/draft', {}, demo)).status, 404);
  assert.equal((await post('/api/auth/logout', {}, accountCookie)).status, 200);
  assert.equal((await fetch(origin + '/api/triage', { headers: { Cookie: accountCookie } })).status, 401);

  const login = await post('/api/auth/login', credentials);
  assert.equal(login.status, 200);
  const reset = await post('/api/demo/reset', {}, readCookie(login));
  assert.deepEqual((await reset.json()).tickets.filter(ticket => ticket.custom).map(ticket => ticket.id).sort(), created.sort());
});
