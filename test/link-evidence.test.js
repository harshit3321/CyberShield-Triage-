import assert from 'node:assert/strict';
import { test } from 'node:test';
import { evidenceLinkDestinations, linkDestinations } from '../public/link-evidence.js';
import { formatTicketReport } from '../src/ticket-report.js';
import { createManualTicket } from '../src/triage.js';

test('link evidence shows the actual host without retaining user info, paths or query strings', () => {
  const message = [
    '(https://user:secret@Example.INVALID:8443/path?token=private).',
    'https://example.invalid:8443/other',
    'HTTPS://EXAMPLE.INVALID/',
    'www.news.invalid,',
    'http://[::1]:8080/path',
  ].join('\n');
  assert.deepEqual(linkDestinations(message), [
    'example.invalid:8443', 'example.invalid', 'www.news.invalid', '[::1]:8080',
  ]);
});

test('link evidence handles email subjects and ignores email addresses and invalid hosts', () => {
  const subject = 'Open https://subject.invalid/';
  const body = 'Email help@www.mail.invalid via ftp://files.invalid or https://broken.invalid:99999/.';
  assert.deepEqual(evidenceLinkDestinations({ channel: 'email', subject, body }), ['subject.invalid']);
  assert.deepEqual(evidenceLinkDestinations({ channel: 'sms', subject, body }), []);
});

test('the incident report includes host evidence without the original link or message', () => {
  const ticket = createManualTicket({
    channel: 'email',
    sender: 'sender@example.invalid',
    subject: 'Delivery notification',
    body: 'Open https://portal.invalid/reset?token=private for the delivery instructions.',
  });
  const report = formatTicketReport(ticket);
  assert.match(report, /Link hosts: portal\.invalid\r\n/);
  assert.doesNotMatch(report, /\/reset|token=private|delivery instructions/);
});
