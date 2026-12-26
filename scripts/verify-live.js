import assert from 'node:assert/strict';
import { once } from 'node:events';
import { test } from 'node:test';
import { loadProjectEnv } from '../src/env.js';
import { createApp } from '../src/server.js';

loadProjectEnv();
if (!process.env.OPENAI_API_KEY?.trim()) {
  console.error('Live verification requires OPENAI_API_KEY in the project .env file.');
  process.exitCode = 1;
} else {
  test('live drafts require approval for all three synthetic scenarios', async t => {
    const server = createApp();
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    t.after(() => new Promise(resolve => server.close(resolve)));

    const origin = 'http://127.0.0.1:' + server.address().port;
    const session = await fetch(origin + '/api/auth/demo', {
      method: 'POST', headers: { Origin: origin, 'Content-Type': 'application/json' }, body: '{}',
    });
    assert.equal(session.status, 200);
    const cookie = session.headers.get('set-cookie').split(';')[0];
    async function post(path, body, expectedStatus) {
      const response = await fetch(origin + path, {
        method: 'POST',
        headers: { Origin: origin, 'Content-Type': 'application/json', Cookie: cookie },
        body: JSON.stringify(body),
      });
      assert.equal(response.status, expectedStatus, path);
      return response.json();
    }

    const initial = await (await fetch(origin + '/api/triage', { headers: { Cookie: cookie } })).json();
    assert.equal(initial.llmAvailable, true);
    const scenarios = [
      ['Likely benign', 'PB-03'],
      ['Suspicious email', 'PB-01'],
      ['Embedded instruction', 'PB-02'],
    ];

    for (const [classification, playbookId] of scenarios) {
      await t.test(classification, async () => {
        const ticket = initial.tickets.find(item => item.classification === classification);
        assert.ok(ticket);
        const path = '/api/tickets/' + ticket.id;
        const snapshot = await post(path + '/draft', {}, 200);
        const drafted = snapshot.tickets.find(item => item.id === ticket.id);
        assert.equal(drafted.status, 'pending');
        assert.equal(drafted.review, null);
        assert.equal(drafted.playbook.id, playbookId);
        assert.ok(drafted.draft?.rationale.length);
        assert.ok(drafted.draft.rationale.every(fact => ticket.evidence.some(alert => alert.id === fact.alertId)));
        assert.ok(ticket.playbook.steps[drafted.draft.focusStep - 1]);

        const approval = { decision: 'approve', note: 'Synthetic verification.' };
        await post(path + '/review', approval, 409);
        const reviewed = await post(path + '/review', { ...approval, draftId: drafted.draft.id }, 200);
        const approved = reviewed.tickets.find(item => item.id === ticket.id);
        assert.equal(approved.status, 'approved');
        assert.equal(approved.review.draftId, drafted.draft.id);
      });
    }
  });
}
