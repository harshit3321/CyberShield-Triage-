import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, readdir, rm, rmdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { test } from 'node:test';

async function startServer(databasePath) {
  const child = spawn(process.execPath, ['src/server.js'], {
    env: { ...process.env, PORT: '0', SQLITE_PATH: databasePath, OPENAI_API_KEY: '' },
    stdio: ['ignore', 'pipe', 'inherit'],
  });
  const lines = createInterface({ input: child.stdout });
  const exit = once(child, 'exit');
  try {
    const line = await Promise.race([
      once(lines, 'line', { signal: AbortSignal.timeout(8000) }).then(([line]) => line),
      exit.then(([code]) => { throw new Error('Server exited before startup: ' + code); }),
    ]);
    const origin = line.match(/http:\/\/127\.0\.0\.1:\d+/)?.[0];
    assert.ok(origin, 'Server reported a loopback address');
    return {
      origin,
      async stop() {
        child.kill();
        await exit;
      },
    };
  } catch (error) {
    child.kill();
    await exit;
    throw error;
  } finally {
    lines.close();
  }
}

test('SQLite preserves accounts, sessions, tickets, drafts and approval history across a process restart', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'cybershield-sqlite-'));
  const databasePath = join(directory, 'workspace.sqlite');
  let server;
  t.after(async () => {
    await server?.stop();
    for (const file of await readdir(directory)) await rm(join(directory, file));
    await rmdir(directory);
  });

  server = await startServer(databasePath);
  const credentials = { email: 'restart-test@example.invalid', password: 'Local persistence test password' };
  let cookie = '';

  async function post(path, body = {}, expected = 200, key) {
    const response = await fetch(server.origin + path, {
      method: 'POST',
      headers: { Origin: server.origin, Cookie: cookie, 'Content-Type': 'application/json',
        ...(key ? { 'Idempotency-Key': key } : {}) },
      body: JSON.stringify(body),
    });
    assert.equal(response.status, expected, path);
    return response;
  }

  async function read() {
    const response = await fetch(server.origin + '/api/triage', { headers: { Cookie: cookie } });
    assert.equal(response.status, 200);
    return response.json();
  }

  async function exportReviews(expected = 200) {
    const result = await fetch(server.origin + '/api/reviews/export.pdf', { headers: { Cookie: cookie } });
    assert.equal(result.status, expected);
    if (expected !== 200) return;
    assert.equal(result.headers.get('content-type'), 'application/pdf');
    assert.equal(result.headers.get('content-disposition'), 'attachment; filename="cybershield-review-history.pdf"');
    const pdf = Buffer.from(await result.arrayBuffer()).toString('latin1');
    assert.match(pdf, /^%PDF-/);
    assert.match(pdf, /%%EOF\s*$/);
    return [...pdf.matchAll(/\/Type \/Page\b/g)].length;
  }

  await exportReviews(401);
  const registration = await post('/api/auth/register', credentials);
  cookie = registration.headers.get('set-cookie').split(';')[0];
  assert.equal((await read()).draftMode, 'mock');

  const initialTickets = [];
  const submitted = [];
  for (const input of [
    { channel: 'email', sender: 'accounts@example.invalid', subject: 'Custom email', body: 'Enter your password immediately.' },
    { channel: 'sms', sender: 'Delivery', body: 'Urgent. Click the link to confirm your package.' },
  ]) {
    submitted.push(input);
    const saved = await (await post('/api/alerts', input, 201, input.channel)).json();
    const path = '/api/tickets/' + saved.selectedId;
    const drafted = await (await post(path + '/draft')).json();
    const ticket = drafted.tickets.find(item => item.id === saved.selectedId);
    assert.equal(ticket.status, 'pending');
    assert.equal(ticket.draft.mode, 'mock');
    assert.equal(ticket.evidence[0].body, input.body);
    initialTickets.push(ticket);
  }

  const email = initialTickets[0];
  const note = 'Reviewed before restart.\nEvidence checked.';
  const approve = { decision: 'approve', note, draftId: email.draft.id };
  await post('/api/tickets/' + email.id + '/review', approve);
  const before = await read();
  assert.equal(before.reviewHistory.length, 1);
  assert.equal(await exportReviews(), 1);

  await server.stop();
  server = await startServer(databasePath);
  assert.deepEqual(await read(), before);
  for (const [index, input] of submitted.entries()) {
    const retry = await (await post('/api/alerts', input, 200, input.channel)).json();
    assert.equal(retry.selectedId, initialTickets[index].id);
    assert.equal(retry.deduplicated, true);
  }
  await post('/api/alerts', { ...submitted[0], body: 'Changed message after restart.' }, 409, 'email');
  assert.deepEqual(await read(), before, 'retries preserve saved drafts and approval history');
  assert.equal(await exportReviews(), 1);
  const receipt = await fetch(server.origin + '/api/reviews/' + before.reviewHistory[0].receiptId + '/receipt.pdf',
    { headers: { Cookie: cookie } });
  assert.equal(receipt.status, 200);
  assert.match(Buffer.from(await receipt.arrayBuffer()).toString('latin1'), /^%PDF-/);

  await post('/api/auth/logout');
  const signedIn = await post('/api/auth/login', credentials);
  cookie = signedIn.headers.get('set-cookie').split(';')[0];
  assert.deepEqual(await read(), before);
  await post('/api/tickets/' + email.id + '/review', approve, 409);
  const sms = initialTickets[1];
  await post('/api/tickets/' + sms.id + '/review', { decision: 'reject', note: 'Reviewed after restart.', draftId: sms.draft.id });

  const sample = before.tickets.find(ticket => !ticket.custom);
  const draftedSample = (await (await post('/api/tickets/' + sample.id + '/draft')).json())
    .tickets.find(ticket => ticket.id === sample.id);
  await post('/api/tickets/' + sample.id + '/review', { decision: 'approve', note: '', draftId: draftedSample.draft.id });
  const reset = await (await post('/api/demo/reset')).json();
  assert.equal(reset.tickets.find(ticket => ticket.id === sample.id).status, 'pending');
  assert.deepEqual(reset.reviewHistory.map(event => event.draftId), [draftedSample.draft.id, sms.draft.id, email.draft.id]);
  assert.ok(reset.tickets.find(ticket => ticket.id === email.id).draft);
  assert.equal(reset.reviewHistory[2].note, note);
  assert.equal(await exportReviews(), 3);

  const other = await post('/api/auth/demo');
  cookie = other.headers.get('set-cookie').split(';')[0];
  const isolated = await read();
  assert.equal(isolated.tickets.some(ticket => ticket.custom), false);
  assert.deepEqual(isolated.reviewHistory, []);
  assert.equal(await exportReviews(), 1);
  const independent = await (await post('/api/alerts', submitted[0], 201, 'email')).json();
  assert.notEqual(independent.selectedId, email.id);
  assert.equal(independent.tickets.some(ticket => ticket.id === email.id), false);
});
