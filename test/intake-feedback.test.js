import assert from 'node:assert/strict';
import { once } from 'node:events';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { validateAlertInput } from '../public/intake-validation.js';
import { createApp } from '../src/server.js';

test('validateAlertInput catches missing and whitespace-only fields per channel', () => {
  const blankEmail = validateAlertInput({ channel: 'email', sender: '   ', subject: '\t\n', body: '  ' });
  assert.equal(blankEmail.valid, false);
  assert.deepEqual(blankEmail.errors, {
    sender: 'Enter a sender email address.',
    subject: 'Enter an email subject.',
    body: 'Enter the message text to analyze.',
  });

  const blankSms = validateAlertInput({ channel: 'sms', sender: ' ', subject: '', body: '\n ' });
  assert.equal(blankSms.valid, false);
  assert.deepEqual(blankSms.errors, {
    sender: 'Enter a sender number or name.',
    body: 'Enter the message text to analyze.',
  });
  assert.equal('subject' in blankSms.errors, false);

  const validSms = validateAlertInput({
    channel: 'sms', sender: '  Parcel Desk  ', subject: 'ignored subject', body: '  Your parcel arrived.  ',
  });
  assert.equal(validSms.valid, true);
  assert.deepEqual(validSms.errors, {});
  assert.deepEqual(validSms.payload, {
    channel: 'sms', sender: 'Parcel Desk', body: 'Your parcel arrived.',
  });

  const validEmail = validateAlertInput({
    channel: 'email', sender: '  billing@example.invalid  ', subject: '  Account check  ', body: '  Please review.  ',
  });
  assert.equal(validEmail.valid, true);
  assert.deepEqual(validEmail.payload, {
    channel: 'email', sender: 'billing@example.invalid', subject: 'Account check', body: 'Please review.',
  });
});

test('validateAlertInput enforces exact length limits matching triage rules', () => {
  const atLimit = validateAlertInput({
    channel: 'email',
    sender: 's'.repeat(160),
    subject: 't'.repeat(160),
    body: 'b'.repeat(2000),
  });
  assert.equal(atLimit.valid, true);

  const overLimit = validateAlertInput({
    channel: 'email',
    sender: 's'.repeat(161),
    subject: 't'.repeat(161),
    body: 'b'.repeat(2001),
  });
  assert.equal(overLimit.valid, false);
  assert.equal(overLimit.errors.sender, 'Enter a sender of 160 characters or fewer.');
  assert.equal(overLimit.errors.subject, 'Enter a subject of 160 characters or fewer.');
  assert.equal(overLimit.errors.body, 'Enter a message of 2,000 characters or fewer.');
});

test('intake form markup and app logic expose accessible errors, focus, and duplicate-submit guards', () => {
  const html = readFileSync(new URL('../public/index.html', import.meta.url), 'utf8');
  assert.match(html, /<form id="alert-form" novalidate>/);
  assert.match(html, /id="alert-sender-error"[^>]*role="alert"[^>]*aria-live="assertive"/);
  assert.match(html, /id="alert-subject-error"[^>]*role="alert"[^>]*aria-live="assertive"/);
  assert.match(html, /id="alert-body-error"[^>]*role="alert"[^>]*aria-live="assertive"/);
  assert.match(html, /id="alert-feedback"[^>]*role="status"[^>]*aria-live="polite"[^>]*aria-atomic="true"/);
  assert.match(html, /id="submit-alert"[^>]*>Analyze message<\/button>/);

  const appSource = readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');
  assert.match(appSource, /from '\.\/intake-validation\.js'/);
  assert.match(appSource, /if \(alertSubmitting\) return;/);
  assert.match(appSource, /setAttribute\('aria-invalid', 'true'\)/);
  assert.match(appSource, /setAttribute\('aria-describedby', error\.id\)/);
  assert.match(appSource, /setAttribute\('aria-busy', 'true'\)/);
  assert.match(appSource, /alertFields\[firstInvalid\]\(\)\.input\.focus\(\)/);
  assert.match(appSource, /Analyzing message…/);
});

test('mock mode serves intake helper and handles valid Email, SMS, failed submission, and retry without auto-approval', async t => {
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

  const helper = await fetch(origin + '/intake-validation.js', { headers: { Cookie: cookie } });
  assert.equal(helper.status, 200);
  assert.match(helper.headers.get('content-type'), /text\/javascript/);

  const page = await fetch(origin + '/', { headers: { Cookie: cookie } });
  assert.equal(page.status, 200);
  assert.match(await page.text(), /<form id="alert-form" novalidate>/);

  const submit = input => fetch(origin + '/api/alerts', {
    method: 'POST',
    headers: { ...jsonHeaders, Cookie: cookie },
    body: JSON.stringify(input),
  });

  // Invalid / whitespace-only submission is rejected with no new ticket
  const before = await fetch(origin + '/api/triage', { headers: { Cookie: cookie } }).then(r => r.json());
  const failed = await submit({ channel: 'email', sender: 'billing@example.invalid', subject: '   ', body: 'Check login.' });
  assert.equal(failed.status, 400);
  assert.match((await failed.json()).error, /subject for email/);
  const afterFail = await fetch(origin + '/api/triage', { headers: { Cookie: cookie } }).then(r => r.json());
  assert.equal(afterFail.tickets.length, before.tickets.length);

  // Corrected retry for Email succeeds and remains pending until human review
  const retriedEmail = await submit({
    channel: 'email', sender: 'billing@example.invalid', subject: 'Account check', body: 'Enter your password to keep access.',
  });
  assert.equal(retriedEmail.status, 201);
  const emailSnapshot = await retriedEmail.json();
  const emailTicket = emailSnapshot.tickets.find(item => item.id === emailSnapshot.selectedId);
  assert.equal(emailTicket.channel, 'email');
  assert.equal(emailTicket.status, 'pending');
  assert.equal(emailTicket.review, null);

  // Valid SMS without subject succeeds and remains pending until human review
  const sms = await submit({
    channel: 'sms', sender: 'Parcel Desk', body: 'Urgent: click the link to confirm delivery today.',
  });
  assert.equal(sms.status, 201);
  const smsSnapshot = await sms.json();
  const smsTicket = smsSnapshot.tickets.find(item => item.id === smsSnapshot.selectedId);
  assert.equal(smsTicket.channel, 'sms');
  assert.equal(smsTicket.status, 'pending');
  assert.equal(smsTicket.review, null);
});
