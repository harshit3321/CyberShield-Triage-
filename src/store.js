import { createHash, randomUUID } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { alerts } from './catalog.js';
import { triage } from './triage.js';

function sessionHash(token) {
  return createHash('sha256').update(token).digest('hex');
}

function reviewEvidence(ticket) {
  const { priority, classification, summary, evidence, signals, flagged, playbook } = ticket;
  return { priority, classification, summary, evidence, signals, flagged, playbook };
}

export function openStore(path) {
  const db = new DatabaseSync(path);
  db.exec(`
    PRAGMA busy_timeout = 5000;
    PRAGMA foreign_keys = ON;
    CREATE TABLE IF NOT EXISTS accounts (
      id TEXT PRIMARY KEY,
      profile TEXT NOT NULL,
      salt BLOB,
      password_hash BLOB
    ) STRICT;
    CREATE TABLE IF NOT EXISTS sessions (
      token_hash TEXT PRIMARY KEY,
      account_id TEXT NOT NULL REFERENCES accounts(id),
      expires INTEGER NOT NULL
    ) STRICT;
    CREATE TABLE IF NOT EXISTS tickets (
      sequence INTEGER PRIMARY KEY,
      account_id TEXT NOT NULL REFERENCES accounts(id),
      ticket_id TEXT NOT NULL,
      custom INTEGER NOT NULL CHECK (custom IN (0, 1)),
      revision TEXT NOT NULL,
      record TEXT NOT NULL,
      UNIQUE (account_id, ticket_id)
    ) STRICT;
    CREATE TABLE IF NOT EXISTS review_history (
      sequence INTEGER PRIMARY KEY,
      account_id TEXT NOT NULL REFERENCES accounts(id),
      record TEXT NOT NULL
    ) STRICT;
    CREATE INDEX IF NOT EXISTS review_history_account ON review_history(account_id, sequence);
    CREATE TABLE IF NOT EXISTS intake_idempotency (
      sequence INTEGER PRIMARY KEY,
      account_id TEXT NOT NULL REFERENCES accounts(id),
      idempotency_key TEXT NOT NULL,
      request_hash TEXT NOT NULL,
      ticket_id TEXT NOT NULL,
      UNIQUE (account_id, idempotency_key)
    ) STRICT;
  `);

  const insertAccount = db.prepare('INSERT INTO accounts VALUES (?, ?, ?, ?) ON CONFLICT(id) DO NOTHING');
  const selectAccount = db.prepare('SELECT id, profile, salt, password_hash FROM accounts WHERE id = ?');
  const insertSession = db.prepare('INSERT INTO sessions VALUES (?, ?, ?)');
  const deleteSession = db.prepare('DELETE FROM sessions WHERE token_hash = ?');
  const deleteExpired = db.prepare('DELETE FROM sessions WHERE expires <= ?');
  const selectSession = db.prepare(`
    SELECT a.id, a.profile FROM sessions s JOIN accounts a ON a.id = s.account_id
    WHERE s.token_hash = ? AND s.expires > ?
  `);
  const insertTicket = db.prepare(`
    INSERT INTO tickets (account_id, ticket_id, custom, revision, record) VALUES (?, ?, ?, ?, ?)
  `);
  const listTickets = db.prepare(`
    SELECT record FROM tickets WHERE account_id = ?
    ORDER BY custom DESC, CASE WHEN custom = 1 THEN -sequence ELSE sequence END
  `);
  const selectTicket = db.prepare('SELECT record, revision FROM tickets WHERE account_id = ? AND ticket_id = ?');
  const countCustom = db.prepare('SELECT count(*) AS total FROM tickets WHERE account_id = ? AND custom = 1');
  const deleteSamples = db.prepare('DELETE FROM tickets WHERE account_id = ? AND custom = 0');
  const updateTicket = db.prepare(`
    UPDATE tickets SET record = ?, revision = ?
    WHERE account_id = ? AND ticket_id = ? AND revision = ?
  `);
  const insertHistory = db.prepare('INSERT INTO review_history (account_id, record) VALUES (?, ?)');
  const listHistory = db.prepare('SELECT sequence, record FROM review_history WHERE account_id = ? ORDER BY sequence DESC');
  const selectHistory = db.prepare('SELECT sequence, record FROM review_history WHERE account_id = ? AND sequence = ?');
  const selectIdempotency = db.prepare(`
    SELECT request_hash, ticket_id FROM intake_idempotency
    WHERE account_id = ? AND idempotency_key = ?
  `);
  const insertIdempotency = db.prepare(`
    INSERT INTO intake_idempotency (account_id, idempotency_key, request_hash, ticket_id)
    VALUES (?, ?, ?, ?)
  `);
  const ready = db.prepare('SELECT 1 FROM accounts LIMIT 1');

  function transaction(work) {
    db.exec('BEGIN IMMEDIATE');
    try {
      const result = work();
      db.exec('COMMIT');
      return result;
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
  }

  function saveNewTicket(accountId, ticket) {
    insertTicket.run(accountId, ticket.id, Number(Boolean(ticket.custom)), randomUUID(), JSON.stringify(ticket));
  }

  function seedSamples(accountId) {
    for (const ticket of triage(alerts)) saveNewTicket(accountId, ticket);
  }

  function saveTicket(accountId, revision, ticket) {
    return updateTicket.run(JSON.stringify(ticket), randomUUID(), accountId, ticket.id, revision).changes === 1;
  }

  return {
    close: () => db.close(),
    checkReady() {
      ready.get();
    },
    account(id) {
      const row = selectAccount.get(id);
      return row && { id: row.id, profile: JSON.parse(row.profile), salt: row.salt, hash: row.password_hash };
    },
    createAccount(id, profile, salt = null, hash = null) {
      return transaction(() => {
        if (!insertAccount.run(id, JSON.stringify(profile), salt, hash).changes) return false;
        seedSamples(id);
        return true;
      });
    },
    session(token) {
      if (!token) return null;
      const row = selectSession.get(sessionHash(token), Date.now());
      return row ? { id: row.id, profile: JSON.parse(row.profile) } : null;
    },
    replaceSession(previousToken, token, accountId, expires) {
      transaction(() => {
        deleteExpired.run(Date.now());
        if (previousToken) deleteSession.run(sessionHash(previousToken));
        insertSession.run(sessionHash(token), accountId, expires);
      });
    },
    endSession(token) {
      if (token) deleteSession.run(sessionHash(token));
    },
    tickets(accountId) {
      return listTickets.all(accountId).map(row => JSON.parse(row.record));
    },
    ticket(accountId, id) {
      const row = selectTicket.get(accountId, id);
      return row && { ticket: JSON.parse(row.record), revision: row.revision };
    },
    addCustomTicket(accountId, ticket) {
      return this.addCustomTicketOnce(accountId, ticket).status === 'created';
    },
    addCustomTicketOnce(accountId, ticket, idempotency = null) {
      return transaction(() => {
        if (idempotency) {
          const existing = selectIdempotency.get(accountId, idempotency.key);
          if (existing) {
            return existing.request_hash === idempotency.requestHash
              ? { status: 'duplicate', ticketId: existing.ticket_id }
              : { status: 'conflict', ticketId: existing.ticket_id };
          }
        }
        if (countCustom.get(accountId).total >= 50) return { status: 'limit' };
        saveNewTicket(accountId, ticket);
        if (idempotency) {
          insertIdempotency.run(accountId, idempotency.key, idempotency.requestHash, ticket.id);
        }
        return { status: 'created', ticketId: ticket.id };
      });
    },
    resetSamples(accountId) {
      transaction(() => {
        deleteSamples.run(accountId);
        seedSamples(accountId);
      });
    },
    saveTicket,
    recordReview(accountId, revision, ticket, reviewer) {
      return transaction(() => {
        if (!saveTicket(accountId, revision, ticket)) return false;
        const event = {
          ticketId: ticket.ticketId,
          title: ticket.title,
          ...ticket.review,
          draft: ticket.draft,
          reviewer,
          details: reviewEvidence(ticket),
        };
        insertHistory.run(accountId, JSON.stringify(event));
        return true;
      });
    },
    reviews(accountId, { includeEvidence = false, matches = () => true, receiptId } = {}) {
      const rows = receiptId === undefined ? listHistory.all(accountId) : selectHistory.all(accountId, receiptId);
      const entries = rows.map(row => ({ ...JSON.parse(row.record), receiptId: row.sequence }));
      const selected = entries.filter(matches);
      if (!includeEvidence) return selected.map(({ details, ...event }) => event);
      // New reviews already have a complete evidence snapshot. Only recover
      // evidence from current tickets or bundled fixtures for older records.
      if (selected.every(event => event.details)) return selected;

      const current = new Map(listTickets.all(accountId).map(row => {
        const ticket = JSON.parse(row.record);
        return [ticket.ticketId, ticket];
      }));
      const samples = new Map(triage(alerts).map(ticket => [ticket.ticketId, ticket]));
      return selected.map(event => {
        if (event.details) return event;
        const saved = current.get(event.ticketId);
        const sample = samples.get(event.ticketId);
        const ticket = saved?.review?.at === event.at && saved.review.draftId === event.draftId ? saved : sample;
        return ticket?.title === event.title ? { ...event, details: reviewEvidence(ticket) } : event;
      });
    },
  };
}
