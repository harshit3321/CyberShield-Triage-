import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createMessageSubmission } from '../public/intake-submission.js';

test('browser retries retain keys after a lost response and renew them after success or edits', async () => {
  const sent = [];
  let sequence = 0;
  let loseResponse = true;
  const submission = createMessageSubmission(async (input, key) => {
    sent.push({ input, key });
    if (loseResponse) throw new TypeError('Network unavailable');
    return { selectedId: 'saved-ticket' };
  }, () => 'key-' + ++sequence);
  const email = { channel: 'email', sender: 'Desk', subject: 'Notice', body: 'Message' };
  const first = submission.submit(email);
  assert.equal(submission.submit(email), first, 'overlapping events share the same request');
  await assert.rejects(first);
  loseResponse = false;
  await submission.submit({ ...email, body: ' Message ' });
  assert.deepEqual(sent.map(s => s.key), ['key-1', 'key-1']);
  await submission.submit(email);
  assert.equal(sent.at(-1).key, 'key-2', 'intentional repeat after success creates a new ticket');
  loseResponse = true;
  await assert.rejects(submission.submit(email));
  await assert.rejects(submission.submit({ ...email, subject: 'Edited notice' }));
  await assert.rejects(submission.submit({ channel: 'sms', sender: 'Desk', body: 'Message' }));
  assert.deepEqual(sent.slice(-3).map(s => s.key), ['key-3', 'key-4', 'key-5']);
});
