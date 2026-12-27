import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtemp, readdir, rm, rmdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { createApp } from '../src/server.js';
import { parsePdf } from '../test/helpers/pdf.js';

const sampleCases = [
  { classification: 'Likely benign', playbook: 'PB-03', priority: 'Low', evidenceCount: 1 },
  { classification: 'Suspicious email', playbook: 'PB-01', priority: 'High', evidenceCount: 2 },
  { classification: 'Embedded instruction', playbook: 'PB-02', priority: 'Medium', evidenceCount: 1 },
];

async function startWorkspace(databasePath) {
  const server = createApp({ databasePath, generateDraft: null });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  return {
    origin: 'http://127.0.0.1:' + server.address().port,
    stop: () => new Promise((resolve, reject) => {
      server.close(error => error ? reject(error) : resolve());
    }),
  };
}

async function request(origin, path, { body, cookie, expected = 200 } = {}) {
  const headers = new Headers();
  const method = body === undefined ? 'GET' : 'POST';
  if (cookie) headers.set('Cookie', cookie);
  if (body !== undefined) {
    headers.set('Origin', origin);
    headers.set('Content-Type', 'application/json');
  }
  let response;
  try {
    response = await fetch(origin + path, {
      headers,
      method,
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(5000),
    });
  } catch (error) {
    throw new Error('Rehearsal could not complete ' + method + ' ' + path + ' within the local request window.', { cause: error });
  }
  if (response.status !== expected) {
    await response.body?.cancel();
    assert.equal(response.status, expected, method + ' ' + path + ' returned an unexpected status');
  }
  return response;
}

test('CyberShield judging rehearsal', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'cybershield-rehearsal-'));
  const databasePath = join(directory, 'rehearsal.sqlite');
  let workspace;
  t.after(async () => {
    try {
      await workspace?.stop();
    } finally {
      for (const name of await readdir(directory)) await rm(join(directory, name));
      await rmdir(directory);
    }
  });
  workspace = await startWorkspace(databasePath);
  const { origin } = workspace;
  let cookie;
  let initial;
  let approved;
  let savedReceipt;
  await t.test('start a keyless mock session on loopback', async () => {
    const health = await request(origin, '/healthz');
    assert.equal((await health.json()).status, 'ready');
    await request(origin, '/api/triage', { expected: 401 });
    const session = await request(origin, '/api/auth/demo', { body: {} });
    cookie = session.headers.get('set-cookie')?.split(';')[0];
    assert.ok(cookie, 'demo session returns a cookie');
    const queue = await request(origin, '/api/triage', { cookie });
    initial = await queue.json();
    assert.equal(initial.draftMode, 'mock');
    assert.equal(initial.llmAvailable, false);
    assert.deepEqual(initial.reviewHistory, []);
  });
  if (!initial) return;

  let draftedCases = 0;
  for (const scenario of sampleCases) {
    await t.test('triage and draft: ' + scenario.classification, async () => {
      const ticket = initial.tickets.find(item => item.classification === scenario.classification);
      assert.ok(ticket, 'the expected sample is present');
      assert.equal(ticket.priority, scenario.priority);
      assert.equal(ticket.playbook.id, scenario.playbook);
      assert.equal(ticket.evidence.length, scenario.evidenceCount);
      assert.equal(ticket.flagged, scenario.classification === 'Embedded instruction');
      const response = await request(origin, '/api/tickets/' + ticket.id + '/draft', { cookie, body: {} });
      const snapshot = await response.json();
      const drafted = snapshot.tickets.find(item => item.id === ticket.id);
      assert.equal(drafted.status, 'pending');
      assert.equal(drafted.review, null);
      assert.equal(drafted.draft.mode, 'mock');
      assert.ok(drafted.draft.rationale.length);
      assert.ok(drafted.draft.rationale.every(fact => ticket.evidence.some(alert => alert.id === fact.alertId)));
      assert.ok(ticket.playbook.steps[drafted.draft.focusStep - 1]);
      assert.deepEqual(snapshot.reviewHistory, []);
      draftedCases++;
    });
  }
  if (draftedCases !== sampleCases.length) return;
  await t.test('require a human decision and verify the private PDF receipt', async () => {
    const ticket = initial.tickets.find(item => item.classification === 'Suspicious email');
    const queue = await request(origin, '/api/triage', { cookie });
    const pending = (await queue.json()).tickets.find(item => item.id === ticket.id);
    const path = '/api/tickets/' + ticket.id + '/review';
    const decision = { decision: 'approve', note: 'Synthetic rehearsal: verified the payroll evidence.' };
    assert.ok(pending.draft?.id, 'the reviewer must have a draft to verify');
    await request(origin, path, { cookie, body: decision, expected: 409 });
    const reviewed = await request(origin, path, { cookie, body: { ...decision, draftId: pending.draft.id } });
    const snapshot = await reviewed.json();
    approved = snapshot.tickets.find(item => item.id === ticket.id);
    assert.equal(approved.status, 'approved');
    assert.equal(approved.review.draftId, pending.draft.id);
    assert.equal(snapshot.reviewHistory.length, 1);
    const [event] = snapshot.reviewHistory;
    const receipt = '/api/reviews/' + event.receiptId + '/receipt.pdf';
    await request(origin, receipt, { expected: 401 });
    const pdf = await request(origin, receipt, { cookie });
    assert.equal(pdf.headers.get('content-type'), 'application/pdf');
    assert.equal(pdf.headers.get('cache-control'), 'private, no-store');
    const { attachment } = parsePdf(Buffer.from(await pdf.arrayBuffer()), 'review-evidence.txt');
    assert.ok(attachment.includes('Decision: Approved'));
    assert.ok(attachment.includes('Draft ID: ' + pending.draft.id));
    assert.ok(attachment.includes(decision.note));
    assert.ok(attachment.includes(ticket.evidence[0].body));
    savedReceipt = receipt;
  });

  if (!savedReceipt) return;
  await t.test('recover the same session, decision and receipt after restarting the server', async () => {
    await workspace.stop();
    workspace = undefined;
    workspace = await startWorkspace(databasePath);
    const queue = await request(workspace.origin, '/api/triage', { cookie });
    const snapshot = await queue.json();
    assert.deepEqual(snapshot.tickets.find(item => item.id === approved.id), approved);
    assert.equal(snapshot.reviewHistory.length, 1);
    assert.equal('/api/reviews/' + snapshot.reviewHistory[0].receiptId + '/receipt.pdf', savedReceipt);
    const pdf = await request(workspace.origin, savedReceipt, { cookie });
    const { attachment } = parsePdf(Buffer.from(await pdf.arrayBuffer()), 'review-evidence.txt');
    assert.ok(attachment.includes(approved.review.note));
  });
});
