import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  DEFAULT_QUEUE_VIEW,
  buildQueueViewSearch,
  hasActiveQueueFilters,
  parseQueueView,
} from '../public/queue-view.js';

test('parseQueueView restores valid priority, status, and channel filters', () => {
  assert.deepEqual(parseQueueView('?priority=High&status=pending&channel=sms'), {
    priority: 'High',
    status: 'pending',
    channel: 'sms',
  });
  assert.deepEqual(parseQueueView('?status=reviewed&channel=sample'), {
    priority: 'all',
    status: 'reviewed',
    channel: 'sample',
  });
  assert.deepEqual(parseQueueView(''), DEFAULT_QUEUE_VIEW);
});

test('parseQueueView safely ignores unknown, malformed, empty, and repeated values', () => {
  assert.deepEqual(parseQueueView('?priority=critical&status=&channel=fax'), DEFAULT_QUEUE_VIEW);
  assert.deepEqual(parseQueueView('?priority=high&status=PENDING&channel=Email'), DEFAULT_QUEUE_VIEW);
  assert.deepEqual(
    parseQueueView('?priority=High&priority=Low&status=approved&status=rejected&channel=sms&channel=email'),
    DEFAULT_QUEUE_VIEW,
  );
  assert.deepEqual(
    parseQueueView('?priority=High&search=secret-body&sender=a@b.invalid&note=private'),
    { priority: 'High', status: 'all', channel: 'all' },
  );
});

test('buildQueueViewSearch updates supported params, omits defaults, and preserves unrelated state', () => {
  assert.equal(
    buildQueueViewSearch('?panel=queue&priority=Low', { priority: 'High', status: 'pending', channel: 'email' }),
    '?panel=queue&priority=High&status=pending&channel=email',
  );
  assert.equal(
    buildQueueViewSearch('?panel=queue&priority=High&status=pending&channel=email', DEFAULT_QUEUE_VIEW),
    '?panel=queue',
  );
  assert.equal(
    buildQueueViewSearch('?priority=High&priority=Low&channel=sms', { priority: 'all', status: 'all', channel: 'all' }),
    '',
  );
  assert.equal(
    buildQueueViewSearch('?panel=queue', {
      priority: 'Bogus',
      status: 'approved',
      channel: 'all',
      search: 'do-not-serialize',
      note: 'private-note',
      sender: 'sender@example.invalid',
    }),
    '?panel=queue&status=approved',
  );
});

test('hasActiveQueueFilters reports non-default queue filter state', () => {
  assert.equal(hasActiveQueueFilters(DEFAULT_QUEUE_VIEW), false);
  assert.equal(hasActiveQueueFilters({ priority: 'Medium', status: 'all', channel: 'all' }), true);
  assert.equal(hasActiveQueueFilters({ priority: 'all', status: 'rejected', channel: 'all' }), true);
  assert.equal(hasActiveQueueFilters({ priority: 'all', status: 'all', channel: 'sample' }), true);
});
