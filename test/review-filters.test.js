import assert from 'node:assert/strict';
import { once } from 'node:events';
import { test } from 'node:test';
import { inflateSync } from 'node:zlib';
import { createApp } from '../src/server.js';
import { matchesReview, parseReviewFilters } from '../src/review-filters.js';

function pdfEvidence(bytes) {
  const pdf = bytes.toString('latin1');
  const embedded = pdf.slice(pdf.indexOf('/Type /EmbeddedFile'));
  const stream = /\/Length (\d+)[\s\S]*?stream\r?\n/.exec(embedded);
  assert.ok(stream, 'PDF contains filtered evidence');
  const start = stream.index + stream[0].length;
  return inflateSync(Buffer.from(embedded.slice(start, start + Number(stream[1])), 'latin1')).toString('utf8');
}

test('UTC day filters validate dates and include both endpoints', () => {
  const rows = [
    { decision: 'approve', at: '2026-12-26T23:59:59.000Z' },
    { decision: 'reject', at: '2026-12-27T00:00:00.000Z' },
    { decision: 'approve', at: '2026-12-27T23:59:59.000Z' },
    { decision: 'approve', at: '2026-12-28T00:00:00.000Z' },
  ];
  const filters = parseReviewFilters(new URLSearchParams('from=2026-12-27&to=2026-12-27'));
  assert.deepEqual(rows.filter(matchesReview(filters)), rows.slice(1, 3));
  assert.deepEqual(rows.filter(matchesReview(parseReviewFilters(new URLSearchParams('decision=approve')))),
    [rows[0], rows[2], rows[3]]);
  assert.equal(matchesReview(parseReviewFilters(new URLSearchParams('to=2026-12-27')))({ decision: 'approve' }), false);
  for (const query of [
    'from=2026-02-30', 'to=2026-12-27T00:00:00Z', 'decision=approved',
    'from=2026-12-28&to=2026-12-27', 'decision=approve&decision=reject', 'account=other',
    'ticket=CY-1&ticket=CY-2', 'ticket=CY%2F1',
  ]) assert.equal(parseReviewFilters(new URLSearchParams(query)), null, query);
});

test('filtered history and PDF include only the signed-in account’s matching decisions', async t => {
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
  const account = async email => {
    const response = await post('', '/api/auth/register',
      { email, password: 'Filtered history test password' });
    assert.equal(response.status, 200);
    return response.headers.get('set-cookie').split(';')[0];
  };
  const owner = await account('filters-owner@example.invalid');
  const other = await account('filters-other@example.invalid');
  const review = async (cookie, input, decision, note) => {
    const created = await post(cookie, '/api/alerts', input);
    assert.equal(created.status, 201);
    const { selectedId } = await created.json();
    const drafted = await post(cookie, '/api/tickets/' + selectedId + '/draft', {});
    const ticket = (await drafted.json()).tickets.find(item => item.id === selectedId);
    assert.equal((await post(cookie, '/api/tickets/' + selectedId + '/review',
      { decision, note, draftId: ticket.draft.id })).status, 200);
    return ticket.ticketId;
  };
  const ownerTicket = await review(owner, { channel: 'email', sender: 'mail@example.invalid', subject: 'Filtered mail',
    body: 'Owner approved email evidence.' }, 'approve', 'Known sender confirmed.');
  await review(owner, { channel: 'sms', sender: 'Delivery',
    body: 'Owner rejected SMS evidence.' }, 'reject', 'Unknown sender.');
  const privateTicket = await review(other, { channel: 'sms', sender: 'Other Desk',
    body: 'Other account private evidence.' }, 'approve', 'Other account review.');

  const all = await get(owner, '/api/reviews');
  assert.equal(all.status, 200);
  assert.equal((await all.json()).reviews.length, 2);
  const day = new Date().toISOString().slice(0, 10);
  const query = '?decision=approve&from=' + day + '&to=' + day;
  const selected = await get(owner, '/api/reviews' + query);
  assert.equal(selected.status, 200);
  const rows = (await selected.json()).reviews;
  assert.equal(rows.length, 1);
  assert.equal(rows[0].note, 'Known sender confirmed.');
  assert.equal(rows[0].details, undefined);
  const exported = await get(owner, '/api/reviews/export.pdf' + query);
  assert.equal(exported.status, 200);
  const evidence = pdfEvidence(Buffer.from(await exported.arrayBuffer()));
  assert.match(evidence, /Owner approved email evidence/);
  assert.ok(evidence.includes('Reviewer: filters-owner@example.invalid'));
  assert.ok(evidence.includes('Draft ID: ' + rows[0].draftId));
  assert.ok(evidence.includes('Draft mode: Local mock'));
  assert.ok(evidence.includes('Trusted playbook: PB-04'));
  assert.ok(evidence.includes('Reason: Known sender confirmed.'));
  assert.doesNotMatch(evidence, /Owner rejected SMS evidence/);
  assert.doesNotMatch(evidence, /Other account private evidence/);

  const byTicket = '?ticket=' + encodeURIComponent(' ' + ownerTicket.toLowerCase() + ' ');
  const ticketRows = await (await get(owner, '/api/reviews' + byTicket)).json();
  assert.deepEqual(ticketRows.reviews.map(row => row.ticketId), [ownerTicket]);
  const ticketPdf = await get(owner, '/api/reviews/export.pdf' + byTicket);
  const ticketEvidence = pdfEvidence(Buffer.from(await ticketPdf.arrayBuffer()));
  assert.match(ticketEvidence, /Owner approved email evidence/);
  assert.doesNotMatch(ticketEvidence, /Owner rejected SMS evidence/);
  const privateQuery = '?ticket=' + encodeURIComponent(privateTicket);
  assert.deepEqual(await (await get(owner, '/api/reviews' + privateQuery)).json(), { reviews: [] });

  for (const path of ['/api/reviews', '/api/reviews/export.pdf']) {
    assert.equal((await get(owner, path + '?from=2026-02-30')).status, 400);
    assert.equal((await get(owner, path + '?decision=approve&decision=reject')).status, 400);
    assert.equal((await get('', path + query)).status, 401);
  }
  const outside = await get(owner, '/api/reviews?from=2100-01-01');
  assert.deepEqual((await outside.json()).reviews, []);
});

test('a decision receipt keeps exactly one historical review after the same sample is reviewed again', async t => {
  const app = createApp({ generateDraft: null });
  app.listen(0, '127.0.0.1');
  await once(app, 'listening');
  t.after(() => new Promise(resolve => app.close(resolve)));
  const origin = 'http://127.0.0.1:' + app.address().port;
  const post = async (cookie, path, body) => {
    const response = await fetch(origin + path, {
      method: 'POST', headers: { Origin: origin, Cookie: cookie, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    assert.equal(response.status, 200, path);
    return response;
  };
  const demo = async () => (await post('', '/api/auth/demo', {})).headers.get('set-cookie').split(';')[0];
  const owner = await demo();
  const other = await demo();
  const queue = await fetch(origin + '/api/triage', { headers: { Cookie: owner } });
  const [sample] = (await queue.json()).tickets;
  const review = async (decision, note) => {
    const path = '/api/tickets/' + sample.id;
    const drafted = await (await post(owner, path + '/draft', {})).json();
    const draftId = drafted.tickets.find(ticket => ticket.id === sample.id).draft.id;
    const reviewed = await (await post(owner, path + '/review', { draftId, decision, note })).json();
    return reviewed.reviewHistory[0];
  };
  const first = await review('approve', 'First review by the morning shift.');
  await post(owner, '/api/demo/reset', {});
  const second = await review('reject', 'Second review by the evening shift.');
  assert.equal(first.ticketId, second.ticketId);
  assert.notEqual(first.receiptId, second.receiptId);
  const history = await fetch(origin + '/api/reviews?ticket=' + encodeURIComponent(sample.ticketId),
    { headers: { Cookie: owner } });
  assert.deepEqual((await history.json()).reviews.map(event => event.receiptId), [second.receiptId, first.receiptId]);
  const receipt = (cookie, id) => fetch(origin + '/api/reviews/' + id + '/receipt.pdf', { headers: { Cookie: cookie } });
  for (const [event, excluded] of [[first, second], [second, first]]) {
    const response = await receipt(owner, event.receiptId);
    assert.equal(response.status, 200);
    assert.equal(response.headers.get('content-type'), 'application/pdf');
    assert.equal(response.headers.get('cache-control'), 'private, no-store');
    assert.equal(response.headers.get('content-disposition'), 'attachment; filename="cybershield-review-' + event.receiptId + '.pdf"');
    const transcript = pdfEvidence(Buffer.from(await response.arrayBuffer()));
    assert.ok(transcript.includes(event.note));
    assert.ok(transcript.includes(event.draftId));
    assert.ok(transcript.includes(event.at.replace('T', ' ').replace('Z', ' UTC')));
    assert.ok(transcript.includes(sample.evidence[0].body));
    assert.ok(!transcript.includes(excluded.note));
    assert.ok(!transcript.includes(excluded.draftId));
  }
  assert.equal((await receipt('', first.receiptId)).status, 401);
  const forbidden = await receipt(other, first.receiptId);
  const missing = await receipt(other, '9007199254740992');
  assert.equal(forbidden.status, 404);
  assert.equal(missing.status, 404);
  assert.deepEqual(await forbidden.json(), await missing.json());
});
