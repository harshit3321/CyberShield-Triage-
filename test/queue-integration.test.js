import assert from 'node:assert/strict';
import { test } from 'node:test';
import { alerts } from '../src/catalog.js';
import { triage } from '../src/triage.js';
import {
  DEFAULT_QUEUE_VIEW,
  buildQueueViewSearch,
  describeQueueCount,
  filterAndSortTickets,
  hasActiveQueueFilters,
  nextPendingTicket,
  parseQueueView,
  shouldConfirmNoteDiscard,
} from '../public/queue-view.js';

function createSyntheticQueue() {
  const samples = triage(alerts);
  const customEmail = {
    id: 'custom-email-1',
    ticketId: 'CY-901',
    title: 'Payroll <img src=x onerror=alert(1)> reminder',
    classification: 'Suspicious email',
    priority: 'High',
    status: 'pending',
    custom: true,
    channel: 'email',
    evidence: [
      {
        id: 'ALT-901',
        sender: 'payroll@example.invalid',
        subject: 'Payroll <img src=x onerror=alert(1)> reminder',
        body: 'Verify account credentials immediately.',
        receivedAt: '2026-12-25T11:00:00Z',
      },
    ],
  };
  const customSmsReviewed = {
    id: 'custom-sms-1',
    ticketId: 'CY-902',
    title: 'SMS from Courier',
    classification: 'Suspicious SMS',
    priority: 'Medium',
    status: 'approved',
    custom: true,
    channel: 'sms',
    evidence: [
      {
        id: 'ALT-902',
        sender: 'Courier',
        subject: '',
        body: 'Package delayed, track via official site.',
        receivedAt: '2026-12-23T06:30:00Z',
      },
    ],
  };
  return [customEmail, customSmsReviewed, ...samples];
}

test('integrated queue workflow restores URL views, sorts safely, guards notes, and recovers from zero results', () => {
  const tickets = createSyntheticQueue();
  const initialSnapshot = structuredClone(tickets);

  // 1. Open a URL with valid filter/sort selections and unrelated state.
  const initialUrl = '?view=compact&priority=High&status=pending&sort=oldest';
  const restored = parseQueueView(initialUrl);
  assert.deepEqual(restored, { priority: 'High', status: 'pending', channel: 'all', sort: 'oldest' });

  // 2. Reload/round-trip preserves supported view and unrelated params without leaking search text.
  const reloaded = parseQueueView(buildQueueViewSearch(initialUrl, restored));
  assert.deepEqual(reloaded, restored);

  // 3. Apply view and confirm order uses grouped ticket earliest alert timestamp.
  let visible = filterAndSortTickets(tickets, restored, '');
  assert.equal(visible.length, 2);
  assert.deepEqual(visible.map(ticket => ticket.ticketId), ['CY-101', 'CY-901']);
  let selectedId = visible[0].id;

  // 4. Changing sort order preserves the selected ticket when it stays visible.
  const newestView = { ...restored, sort: 'newest' };
  const newestUrl = buildQueueViewSearch(initialUrl, newestView);
  assert.equal(newestUrl, '?view=compact&priority=High&status=pending&sort=newest');
  visible = filterAndSortTickets(tickets, newestView, '');
  assert.deepEqual(visible.map(ticket => ticket.ticketId), ['CY-901', 'CY-101']);
  assert.ok(visible.some(ticket => ticket.id === selectedId));

  // 5. Navigate to next visible pending ticket within the filtered queue.
  const next = nextPendingTicket(visible, selectedId);
  assert.equal(next?.ticketId, 'CY-901');

  // 6. Unsaved review reason blocks silent ticket switching.
  assert.equal(shouldConfirmNoteDiscard('Awaiting payroll callback.', selectedId, next.id), true);
  assert.equal(shouldConfirmNoteDiscard('Awaiting payroll callback.', selectedId, selectedId), false);
  selectedId = next.id;

  // 7. Search with HTML-like input stays out of URL and matches safely as literal text.
  const htmlQuery = '<img src=x onerror=alert(1)>';
  visible = filterAndSortTickets(tickets, newestView, htmlQuery);
  assert.equal(visible.length, 1);
  assert.equal(visible[0].ticketId, 'CY-901');
  assert.equal(describeQueueCount(visible.length, tickets.length), '1 of 5 tickets');
  const urlAfterSearch = buildQueueViewSearch(newestUrl, newestView);
  assert.equal(urlAfterSearch.includes('onerror'), false);
  assert.equal(urlAfterSearch.includes('<img'), false);

  // 8. Zero results from filters/search is distinct from an empty workspace.
  const noMatches = filterAndSortTickets(tickets, newestView, 'nonexistent-needle-xyz');
  assert.equal(noMatches.length, 0);
  assert.equal(describeQueueCount(0, tickets.length), '0 of 5 tickets match');
  assert.equal(describeQueueCount(0, 0), 'No tickets in this workspace yet');
  assert.equal(hasActiveQueueFilters(newestView), true);

  // 9. Clearing the view resets both controls and URL while keeping unrelated query state.
  const clearedUrl = buildQueueViewSearch(newestUrl, DEFAULT_QUEUE_VIEW);
  assert.equal(clearedUrl, '?view=compact');
  assert.deepEqual(parseQueueView(clearedUrl), DEFAULT_QUEUE_VIEW);
  assert.equal(hasActiveQueueFilters(DEFAULT_QUEUE_VIEW), false);
  assert.equal(filterAndSortTickets(tickets, DEFAULT_QUEUE_VIEW, '').length, tickets.length);

  // 10. Underlying snapshot remains unmutated throughout the workflow.
  assert.deepEqual(tickets, initialSnapshot);
});
