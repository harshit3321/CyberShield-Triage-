import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  DEFAULT_QUEUE_VIEW,
  buildQueueViewSearch,
  hasActiveQueueFilters,
  nextPendingTicket,
  parseQueueView,
  shouldConfirmNoteDiscard,
  sortTickets,
  ticketRecordedTimestamp,
} from '../public/queue-view.js';

test('parseQueueView restores valid priority, status, channel, and sort selections', () => {
  assert.deepEqual(parseQueueView('?priority=High&status=pending&channel=sms&sort=oldest'), {
    priority: 'High',
    status: 'pending',
    channel: 'sms',
    sort: 'oldest',
  });
  assert.deepEqual(parseQueueView('?status=reviewed&channel=sample&sort=priority'), {
    priority: 'all',
    status: 'reviewed',
    channel: 'sample',
    sort: 'priority',
  });
  assert.deepEqual(parseQueueView(''), DEFAULT_QUEUE_VIEW);
});

test('parseQueueView safely ignores unknown, malformed, empty, and repeated values', () => {
  assert.deepEqual(parseQueueView('?priority=critical&status=&channel=fax&sort=random'), DEFAULT_QUEUE_VIEW);
  assert.deepEqual(parseQueueView('?priority=high&status=PENDING&channel=Email&sort=OLDEST'), DEFAULT_QUEUE_VIEW);
  assert.deepEqual(
    parseQueueView('?priority=High&priority=Low&status=approved&status=rejected&channel=sms&channel=email&sort=oldest&sort=newest'),
    DEFAULT_QUEUE_VIEW,
  );
  assert.deepEqual(
    parseQueueView('?priority=High&sort=newest&search=secret-body&sender=a@b.invalid&note=private'),
    { priority: 'High', status: 'all', channel: 'all', sort: 'newest' },
  );
});

test('buildQueueViewSearch updates supported params, omits defaults, and preserves unrelated state', () => {
  assert.equal(
    buildQueueViewSearch('?panel=queue&priority=Low&sort=newest', {
      priority: 'High',
      status: 'pending',
      channel: 'email',
      sort: 'oldest',
    }),
    '?panel=queue&priority=High&status=pending&channel=email&sort=oldest',
  );
  assert.equal(
    buildQueueViewSearch('?panel=queue&priority=High&status=pending&channel=email&sort=priority', DEFAULT_QUEUE_VIEW),
    '?panel=queue',
  );
  assert.equal(
    buildQueueViewSearch('?priority=High&priority=Low&channel=sms&sort=oldest&sort=newest', DEFAULT_QUEUE_VIEW),
    '',
  );
  assert.equal(
    buildQueueViewSearch('?panel=queue', {
      priority: 'Bogus',
      status: 'approved',
      channel: 'all',
      sort: 'unknown',
      search: 'do-not-serialize',
      note: 'private-note',
      sender: 'sender@example.invalid',
    }),
    '?panel=queue&status=approved',
  );
});

test('hasActiveQueueFilters reports non-default queue filter and sort state', () => {
  assert.equal(hasActiveQueueFilters(DEFAULT_QUEUE_VIEW), false);
  assert.equal(hasActiveQueueFilters({ ...DEFAULT_QUEUE_VIEW, priority: 'Medium' }), true);
  assert.equal(hasActiveQueueFilters({ ...DEFAULT_QUEUE_VIEW, status: 'rejected' }), true);
  assert.equal(hasActiveQueueFilters({ ...DEFAULT_QUEUE_VIEW, channel: 'sample' }), true);
  assert.equal(hasActiveQueueFilters({ ...DEFAULT_QUEUE_VIEW, sort: 'newest' }), true);
});

test('ticketRecordedTimestamp uses earliest valid alert time for grouped tickets', () => {
  assert.equal(
    ticketRecordedTimestamp({
      evidence: [
        { receivedAt: '2026-12-24T09:10:00Z' },
        { receivedAt: 'not-a-date' },
        { receivedAt: '2026-12-24T08:42:00Z' },
      ],
    }),
    Date.parse('2026-12-24T08:42:00Z'),
  );
  assert.equal(ticketRecordedTimestamp({ evidence: [{ receivedAt: '' }, { receivedAt: 'invalid' }] }), null);
  assert.equal(ticketRecordedTimestamp({ evidence: [] }), null);
});

test('sortTickets supports default, priority, oldest, and newest without mutating input', () => {
  const tickets = [
    { id: 't-low-old', priority: 'Low', evidence: [{ receivedAt: '2026-12-20T08:00:00Z' }] },
    { id: 't-med-missing', priority: 'Medium', evidence: [{ receivedAt: 'bad-timestamp' }] },
    { id: 't-high-group', priority: 'High', evidence: [{ receivedAt: '2026-12-24T09:00:00Z' }, { receivedAt: '2026-12-24T08:42:00Z' }] },
    { id: 't-high-tie', priority: 'High', evidence: [{ receivedAt: '2026-12-24T08:42:00Z' }] },
    { id: 't-med-new', priority: 'Medium', evidence: [{ receivedAt: '2026-12-25T10:00:00Z' }] },
  ];
  const snapshotOrder = tickets.map(ticket => ticket.id);

  assert.deepEqual(sortTickets(tickets, 'default').map(ticket => ticket.id), snapshotOrder);
  assert.deepEqual(sortTickets(tickets, 'priority').map(ticket => ticket.id), [
    't-high-group',
    't-high-tie',
    't-med-missing',
    't-med-new',
    't-low-old',
  ]);
  assert.deepEqual(sortTickets(tickets, 'oldest').map(ticket => ticket.id), [
    't-low-old',
    't-high-group',
    't-high-tie',
    't-med-new',
    't-med-missing',
  ]);
  assert.deepEqual(sortTickets(tickets, 'newest').map(ticket => ticket.id), [
    't-med-new',
    't-high-group',
    't-high-tie',
    't-low-old',
    't-med-missing',
  ]);
  assert.deepEqual(tickets.map(ticket => ticket.id), snapshotOrder);
  assert.notEqual(sortTickets(tickets, 'default'), tickets);
});

test('nextPendingTicket stays within the visible filtered queue and handles edge cases', () => {
  assert.equal(nextPendingTicket([], 'a'), undefined);
  assert.equal(nextPendingTicket([{ id: 'only', status: 'pending' }], 'only'), undefined);
  assert.equal(nextPendingTicket([{ id: 'only', status: 'approved' }], 'only'), undefined);
  assert.equal(nextPendingTicket([{ id: 'only', status: 'pending' }], 'other')?.id, 'only');

  const visible = [
    { id: 't1', status: 'pending' },
    { id: 't2', status: 'approved' },
    { id: 't3', status: 'pending' },
    { id: 't4', status: 'rejected' },
  ];
  assert.equal(nextPendingTicket(visible, 't1')?.id, 't3');
  assert.equal(nextPendingTicket(visible, 't3')?.id, 't1');
  assert.equal(nextPendingTicket(visible, 't2')?.id, 't3');
  assert.equal(nextPendingTicket(visible, 'missing')?.id, 't1');
  assert.equal(nextPendingTicket(visible.filter(ticket => ticket.status !== 'pending'), 't2'), undefined);
});

test('shouldConfirmNoteDiscard only prompts when leaving a ticket with non-empty review notes', () => {
  assert.equal(shouldConfirmNoteDiscard('', 't1', 't2'), false);
  assert.equal(shouldConfirmNoteDiscard('   \n\t ', 't1', 't2'), false);
  assert.equal(shouldConfirmNoteDiscard('Verified with payroll.', 't1', 't1'), false);
  assert.equal(shouldConfirmNoteDiscard('Verified with payroll.', 't1', 't2'), true);
  assert.equal(shouldConfirmNoteDiscard('Draft note.', 't1', undefined), true);
});
