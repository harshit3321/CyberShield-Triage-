import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createReviewPdf } from '../src/review-pdf.js';
import { createTicketPdf } from '../src/ticket-pdf.js';
import { assertFooters, parsePdf } from './helpers/pdf.js';

test('ticket and review PDFs group Hindi runs, handle accents and emojis safely, and preserve exact UTF-8 attachments', async () => {
  const hindiEvidence = 'कृपया अपना पासवर्ड तुरंत साझा न करें और पहले IT डेस्क से पुष्टि करें।';
  const hindiReason = 'यह संदेश संदिग्ध है। वेतन विभाग से पुष्टि की गई।';
  const accentedName = 'Renée José Müller';
  const accentedSender = 'José François <security@example.invalid>';
  const emojiBody = 'Urgent ⚠️ account alert 🔒 — do not reply ✅ ' + hindiEvidence;

  const ticket = {
    ticketId: 'CY-UNICODE-1',
    title: 'Payroll सत्यापन — ' + accentedName + ' ⚠️',
    priority: 'High',
    classification: 'Suspicious SMS',
    summary: 'Mixed café, naïve, हिंदी और English alert summary.',
    signals: ['credential request', 'urgent deadline'],
    flagged: false,
    evidence: [
      {
        id: 'ALT-UNI-1',
        source: 'Submitted SMS',
        sender: accentedSender,
        subject: 'खाता सत्यापन urgent — résumé check',
        receivedAt: '2026-12-27T06:40:00Z',
        body: emojiBody,
      },
    ],
    playbook: {
      id: 'PB-05',
      title: 'Suspicious text message review',
      source: { label: 'CISA phishing guidance' },
      steps: ['Leave message links unopened and avoid replying.'],
    },
    draft: {
      id: 'draft-uni-1',
      mode: 'mock',
      focusStep: 1,
      rationale: [{ alertId: 'ALT-UNI-1', text: 'Mixed हिंदी evidence reference.' }],
    },
    review: {
      decision: 'reject',
      at: '2026-12-27T06:45:00Z',
      reviewer: accentedName,
      draftId: 'draft-uni-1',
      note: 'Verified with ' + accentedName + ' (' + hindiReason + ') ✅',
    },
  };

  const ticketParsed = parsePdf(await createTicketPdf(ticket));
  assertFooters(ticketParsed.pages, 'CyberShield Triage  |  CY-UNICODE-1');
  const ticketVisible = ticketParsed.pages.map(page => page.text).join('\n');
  assert.ok(ticketVisible.includes(accentedName));
  assert.ok(ticketVisible.includes('café'));
  assert.ok(ticketVisible.includes('naïve'));
  assert.ok(ticketVisible.includes('[symbol]'), 'Unsupported emoji renders as a safe plain-text marker');
  assert.ok(ticketParsed.attachment.includes(emojiBody), 'Attachment preserves exact UTF-8 emoji and Hindi');
  assert.ok(ticketParsed.attachment.includes(accentedSender));
  assert.ok(ticketParsed.attachment.includes(hindiReason));
  const ticketHindiSwitches = ticketParsed.pages[0].fontSequence.filter(kind => kind === 'Hindi').length;
  assert.ok(ticketHindiSwitches > 0 && ticketHindiSwitches <= 10,
    'Expected grouped Hindi runs in ticket PDF, got ' + ticketHindiSwitches);

  const reviewParsed = parsePdf(await createReviewPdf([{
    ticketId: ticket.ticketId,
    title: ticket.title,
    decision: 'reject',
    at: ticket.review.at,
    reviewer: accentedName,
    note: ticket.review.note,
    draft: ticket.draft,
    details: ticket,
  }]), 'review-evidence.txt');
  assertFooters(reviewParsed.pages, 'CyberShield Triage / Review history');
  const reviewVisible = reviewParsed.pages.map(page => page.text).join('\n');
  assert.ok(reviewVisible.includes(accentedName));
  assert.ok(reviewVisible.includes('[symbol]'));
  assert.ok(reviewParsed.attachment.includes(emojiBody));
  assert.ok(reviewParsed.attachment.includes(accentedSender));
  assert.ok(reviewParsed.attachment.includes(hindiReason));
  const reviewHindiSwitches = reviewParsed.pages[0].fontSequence.filter(kind => kind === 'Hindi').length;
  assert.ok(reviewHindiSwitches > 0 && reviewHindiSwitches <= 12,
    'Expected grouped Hindi runs in review PDF, got ' + reviewHindiSwitches);
});
