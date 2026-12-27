import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mkdtempSync, readdirSync, unlinkSync, rmdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { openStore } from '../src/store.js';
import { createManualTicket } from '../src/triage.js';

const ticket = () => createManualTicket({ channel: 'sms', sender: 'Desk', body: 'Meeting at noon.' });

test('submission storage preserves legacy booleans and makes key conflicts atomic', t => {
  const store = openStore(':memory:');
  t.after(() => store.close());
  store.createAccount('owner', { name: 'Owner' });
  store.createAccount('other', { name: 'Other' });
  const first = ticket();
  const key = { key: 'submission-1', requestHash: 'same' };
  assert.deepEqual(store.addCustomTicketOnce('owner', first, key), { status: 'created', ticketId: first.id });
  assert.deepEqual(store.addCustomTicketOnce('owner', ticket(), key), { status: 'duplicate', ticketId: first.id });
  assert.equal(store.addCustomTicketOnce('owner', ticket(), { ...key, requestHash: 'changed' }).status, 'conflict');
  assert.equal(store.tickets('owner').filter(item => item.custom).length, 1);
  assert.equal(store.addCustomTicketOnce('other', ticket(), key).status, 'created');
  assert.throws(() => store.addCustomTicketOnce('owner', first, { key: 'rollback', requestHash: 'same' }));
  assert.equal(store.addCustomTicketOnce('owner', ticket(), { key: 'rollback', requestHash: 'same' }).status, 'created');
  assert.equal(store.addCustomTicket('owner', ticket()), true);
  for (let i = 3; i < 50; i++) assert.equal(store.addCustomTicket('owner', ticket()), true);
  assert.equal(store.addCustomTicket('owner', ticket()), false);
  assert.equal(store.addCustomTicketOnce('owner', ticket(), key).ticketId, first.id);
});

test('older SQLite workspaces gain submission storage without replacing existing records', t => {
  const directory = mkdtempSync(join(tmpdir(), 'cybershield-intake-upgrade-'));
  const filename = join(directory, 'upgrade.sqlite');
  let store;
  t.after(() => {
    store?.close();
    for (const file of readdirSync(directory)) unlinkSync(join(directory, file));
    rmdirSync(directory);
  });
  store = openStore(filename);
  store.createAccount('owner', { name: 'Existing owner' });
  assert.equal(store.addCustomTicket('owner', ticket()), true);
  const before = store.tickets('owner');
  store.close();
  store = null;
  const legacy = new DatabaseSync(filename);
  legacy.exec('DROP TABLE intake_idempotency');
  legacy.close();
  store = openStore(filename);
  assert.deepEqual(store.tickets('owner'), before);
  const input = ticket();
  const key = { key: 'new-after-upgrade', requestHash: 'same' };
  assert.equal(store.addCustomTicketOnce('owner', input, key).status, 'created');
  store.close();
  store = openStore(filename);
  assert.equal(store.addCustomTicketOnce('owner', ticket(), key).ticketId, input.id);
});
