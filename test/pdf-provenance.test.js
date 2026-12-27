import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createReviewPdf } from '../src/review-pdf.js';
import { createTicketPdf } from '../src/ticket-pdf.js';
import { parsePdf } from './helpers/pdf.js';

function baseTicket(overrides = {}) {
  return {
    ticketId: 'CY-PROV-001',
    title: 'Payroll verification notice',
    priority: 'High',
    classification: 'Suspicious email',
    summary: 'Verify report provenance across PDF formats.',
    signals: ['credential request'],
    flagged: false,
    evidence: [
      {
        id: 'ALT-PV-1',
        source: 'Submitted email',
        sender: 'payroll@example.invalid',
        subject: 'Payroll check',
        receivedAt: '2026-12-27T06:00:00Z',
        body: 'Original alert message body for provenance verification.',
      },
    ],
    playbook: {
      id: 'PB-01',
      title: 'Suspicious email review',
      source: { label: 'CISA phishing guidance' },
      steps: ['Leave message links and attachments unopened.'],
    },
    draft: {
      id: 'draft-pv-42',
      mode: 'mock',
      focusStep: 1,
      rationale: [{ alertId: 'ALT-PV-1', text: 'Contains a credential request.' }],
    },
    review: null,
    ...overrides,
  };
}

test('ticket PDF preserves provenance for pending, approved, and rejected tickets', async () => {
  const pending = parsePdf(await createTicketPdf(baseTicket()));
  const pendingVisible = pending.pages.map(page => page.text).join('\n');
  for (const field of [
    'CY-PROV-001',
    'Awaiting human review',
    'Draft ID: draft-pv-42',
    'PB-01',
    'Original alert message body for provenance verification.',
  ]) {
    assert.ok(pendingVisible.includes(field), 'Pending visible PDF includes ' + field);
    assert.ok(pending.attachment.includes(field), 'Pending attachment includes ' + field);
  }

  for (const [decision, label, reason] of [
    ['approve', 'Approved', 'Confirmed with payroll desk.'],
    ['reject', 'Rejected', 'Sender could not be verified.'],
  ]) {
    const ticket = baseTicket({
      review: {
        decision,
        at: '2026-12-27T06:30:15Z',
        reviewer: 'reeya@example.invalid',
        draftId: 'draft-pv-42',
        note: reason,
      },
    });
    const parsed = parsePdf(await createTicketPdf(ticket));
    const visible = parsed.pages.map(page => page.text).join('\n');
    for (const field of [
      'CY-PROV-001',
      label,
      'Reviewed at: 2026-12-27 06:30:15 UTC',
      'Reviewer: reeya@example.invalid',
      'Draft ID: draft-pv-42',
      'Reviewed draft ID: draft-pv-42',
      reason,
      'PB-01',
      'Original alert message body for provenance verification.',
    ]) {
      assert.ok(visible.includes(field), decision + ' visible PDF includes ' + field);
      assert.ok(parsed.attachment.includes(field), decision + ' attachment includes ' + field);
    }
  }
});

test('review-history PDF consistently includes provenance for approved, rejected, and older records', async () => {
  const details = baseTicket();
  const reviews = [
    {
      ticketId: 'CY-REV-APP',
      title: 'Approved case',
      decision: 'approve',
      at: '2026-12-27T06:10:00Z',
      reviewer: 'reeya@example.invalid',
      note: 'Verified through official phone line.',
      draftId: 'draft-pv-42',
      draft: details.draft,
      details,
    },
    {
      ticketId: 'CY-REV-REJ',
      title: 'Rejected case',
      decision: 'reject',
      at: '2026-12-27T06:20:00Z',
      reviewer: 'reeya@example.invalid',
      note: 'Unknown external sender.',
      draftId: 'draft-pv-99',
      draft: null,
      details,
    },
    {
      ticketId: 'CY-REV-OLD',
      title: 'Older archived review',
      decision: 'approve',
      at: '2026-12-26T12:00:00Z',
      reviewer: '',
      note: '',
      draftId: null,
      draft: null,
      details: null,
    },
  ];

  const parsed = parsePdf(await createReviewPdf(reviews), 'review-evidence.txt');
  const visible = parsed.pages.map(page => page.text).join('\n');
  for (const field of [
    'CY-REV-APP',
    'CY-REV-REJ',
    'CY-REV-OLD',
    'Reviewed at: 2026-12-27 06:10:00 UTC',
    'Reviewed at: 2026-12-27 06:20:00 UTC',
    'Reviewed at: 2026-12-26 12:00:00 UTC',
    'Reviewer: reeya@example.invalid',
    'Reviewer: Unavailable',
    'Draft ID: draft-pv-42',
    'Draft ID: draft-pv-99',
    'Verified through official phone line.',
    'Unknown external sender.',
    'No reason recorded.',
    'Original alert evidence unavailable for this older review.',
    'PB-01',
    'Original alert message body for provenance verification.',
  ]) {
    assert.ok(visible.includes(field), 'Review visible PDF includes ' + field);
    assert.ok(parsed.attachment.includes(field), 'Review attachment includes ' + field);
  }
});
