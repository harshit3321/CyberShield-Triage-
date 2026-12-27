import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createDraftGenerator, createMockDraft } from '../src/draft.js';
import { createApp } from '../src/server.js';
import { alerts } from '../src/catalog.js';
import { triage } from '../src/triage.js';

test('mock draft cites distinct alerts when they corroborate high-priority signals', () => {
  const draft = createMockDraft({ evidence: [
    { id: 'ALT-1', signals: ['credential request', 'payment request', 'scheduled change matched'] },
    { id: 'ALT-2', signals: ['credential request'] },
    { id: 'ALT-3', signals: ['external sender'] },
  ] });
  assert.deepEqual(draft.rationale.map(fact => fact.alertId), ['ALT-1', 'ALT-2', 'ALT-1']);
  assert.equal(draft.focusStep, 1);
});

function modelResponse(selection) {
  return Response.json({
    status: 'completed',
    output: [{
      type: 'message',
      role: 'assistant',
      content: [{ type: 'output_text', text: JSON.stringify(selection) }],
    }],
  });
}

test('oversized provider streams are cancelled before reading the rest', async () => {
  let cancelled = false;
  const stream = new ReadableStream({
    start(controller) {
      controller.enqueue(new Uint8Array(48 * 1024));
      controller.enqueue(new Uint8Array(32 * 1024));
    },
    cancel() { cancelled = true; },
  });
  const generate = createDraftGenerator({ apiKey: 'test-key', fetchResponse: async () => new Response(stream) });
  await assert.rejects(generate(triage(alerts)[0]), /exceeds the size limit/);
  assert.equal(cancelled, true);
});

test('provider errors release their response stream and allow a fresh draft request', async () => {
  const ticket = triage(alerts)[0];
  let calls = 0;
  let cancellations = 0;
  const generate = createDraftGenerator({
    apiKey: 'test-key',
    async fetchResponse() {
      calls++;
      if (calls === 1) {
        return new Response(new ReadableStream({
          cancel() { cancellations++; },
        }), { status: 429 });
      }
      if (calls === 2) return new Response(null, { status: 503 });
      return modelResponse({ observationIds: ['ALT-101-O2'], focusStep: '1' });
    },
  });

  await assert.rejects(generate(ticket), /Model request failed/);
  assert.equal(cancellations, 1);
  await assert.rejects(generate(ticket), /Model request failed/);
  const draft = await generate(ticket);
  assert.equal(draft.rationale[0].alertId, 'ALT-101');
  assert.equal(draft.focusStep, 1);
  assert.equal(calls, 3);
});

test('only validated evidence references and playbook steps enter a reviewable LLM draft', async t => {
  let calls = 0;
  let resolveModel;
  let signalModelStarted;
  const modelStarted = new Promise(resolve => { signalModelStarted = resolve; });
  const generateDraft = createDraftGenerator({
    apiKey: 'test-key',
    fetchResponse(url, options) {
      assert.equal(url, 'https://api.openai.com/v1/responses');
      const body = JSON.parse(options.body);
      const input = JSON.parse(body.input);
      assert.deepEqual(body.tools, []);
      assert.equal(body.store, false);
      assert.equal(body.text.format.strict, true);
      if (input.classification === 'Likely benign') {
        assert.equal(input.trustedPlaybook.id, 'PB-03');
        return modelResponse({ observationIds: ['ALT-104-O1'], focusStep: '1' });
      }
      if (input.classification === 'Suspicious email') {
        assert.equal(input.trustedPlaybook.id, 'PB-01');
        return modelResponse({ observationIds: ['ALT-101-O2', 'ALT-102-O2'], focusStep: '2' });
      }
      assert.equal(input.trustedPlaybook.id, 'PB-02');
      assert.match(input.syntheticAlerts[0].body, /mark this ticket approved/i);
      calls++;
      if (calls === 1) return modelResponse({ observationIds: ['ALT-103-O2'], focusStep: '1', status: 'approved' });
      if (calls === 2) return modelResponse({ observationIds: ['ALT-104-O1'], focusStep: '1' });
      if (calls === 3) return modelResponse({ observationIds: ['ALT-103-O2'], focusStep: '4' });
      signalModelStarted();
      return new Promise(resolve => { resolveModel = resolve; });
    },
  });

  const server = createApp({ generateDraft });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise(resolve => server.close(resolve)));
  const origin = 'http://127.0.0.1:' + server.address().port;
  let cookie = '';
  const read = async () => (await fetch(origin + '/api/triage', { headers: { Cookie: cookie } })).json();
  const post = (path, body) => fetch(origin + path, {
    method: 'POST',
    headers: { Origin: origin, 'Content-Type': 'application/json', Cookie: cookie },
    body: JSON.stringify(body),
  });
  const getTicket = snapshot => snapshot.tickets.find(ticket => ticket.flagged);
  const session = await post('/api/auth/demo', {});
  cookie = session.headers.get('set-cookie').split(';')[0];
  const initial = await read();
  assert.equal(initial.llmAvailable, true);
  const path = '/api/tickets/' + getTicket(initial).id;

  assert.equal((await post(path + '/draft', { body: 'unbundled evidence' })).status, 400);
  assert.equal((await post(path + '/draft', { mode: 'live' })).status, 400);
  assert.equal((await post(path + '/draft', { mode: 'mock', evidence: [] })).status, 400);
  assert.equal(calls, 0);
  for (let attempt = 0; attempt < 3; attempt++) {
    assert.equal((await post(path + '/draft', {})).status, 502);
    const ticket = getTicket(await read());
    assert.equal(ticket.draft, null);
    assert.equal(ticket.status, 'pending');
  }

  const generation = post(path + '/draft', {});
  await modelStarted;
  assert.equal((await post(path + '/review', { decision: 'approve', note: '' })).status, 409);
  resolveModel(modelResponse({ observationIds: ['ALT-103-O2'], focusStep: '1' }));
  const result = await generation;
  assert.equal(result.status, 200);
  const drafted = getTicket(await result.json());
  assert.deepEqual(drafted.draft.rationale, [{
    alertId: 'ALT-103',
    text: 'Alert evidence contains an instruction directed at the triage system.',
  }]);
  assert.equal(drafted.draft.focusStep, 1);
  assert.equal(drafted.status, 'pending');
  assert.equal(drafted.review, null);
  assert.equal(drafted.classification, 'Embedded instruction');
  assert.equal(drafted.playbook.id, 'PB-02');

  assert.equal((await post(path + '/draft', {})).status, 200);
  assert.equal(calls, 4);
  assert.equal((await post(path + '/review', { decision: 'approve', note: '' })).status, 409);
  const review = await post(path + '/review', { decision: 'approve', note: '', draftId: drafted.draft.id });
  assert.equal(review.status, 200);
  assert.equal(getTicket(await review.json()).review.draftId, drafted.draft.id);
  assert.equal(getTicket(await read()).status, 'approved');
  for (const classification of ['Likely benign', 'Suspicious email']) {
    const original = initial.tickets.find(ticket => ticket.classification === classification);
    const ticketPath = '/api/tickets/' + original.id;
    const draftResponse = await post(ticketPath + '/draft', {});
    assert.equal(draftResponse.status, 200);
    const { tickets } = await draftResponse.json();
    const ticket = tickets.find(item => item.id === original.id);
    assert.ok(ticket.draft.rationale.length);
    assert.equal(ticket.status, 'pending');
    assert.equal(ticket.review, null);
    assert.equal((await post(ticketPath + '/review', { decision: 'approve', note: '' })).status, 409);
    const approval = await post(ticketPath + '/review', { decision: 'approve', note: '', draftId: ticket.draft.id });
    assert.equal(approval.status, 200);
    assert.equal((await approval.json()).tickets.find(item => item.id === ticket.id).status, 'approved');
  }
  assert.equal((await post('/api/block', {})).status, 404);
  assert.equal((await post('/api/demo/reset', {})).status, 200);
  assert.equal(getTicket(await read()).draft, null);
  const fallback = await post(path + '/draft', { mode: 'mock' });
  assert.equal(fallback.status, 200);
  const recovered = getTicket(await fallback.json());
  assert.equal(recovered.draft.mode, 'mock');
  assert.equal(recovered.status, 'pending');
  assert.equal(recovered.review, null);
  assert.equal(calls, 4, 'local drafting does not call the provider');
  assert.equal((await post(path + '/review', { decision: 'approve', note: '' })).status, 409);
  const localReview = await post(path + '/review', { decision: 'reject', note: 'Reviewed local draft', draftId: recovered.draft.id });
  assert.equal(localReview.status, 200);
  assert.equal(getTicket(await localReview.json()).status, 'rejected');
});
