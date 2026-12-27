import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createReviewPdf } from '../src/review-pdf.js';
import { assertFooters, parsePdf } from './helpers/pdf.js';

function makeReview(index) {
  return {
    ticketId: 'CY-HIST-' + String(index + 1).padStart(3, '0'),
    title: 'Reviewed incident ' + (index + 1) + ' with long subject context',
    decision: index % 2 === 0 ? 'approve' : 'reject',
    at: '2026-12-27T06:' + String(index).padStart(2, '0') + ':00Z',
    reviewer: 'reeya@example.invalid',
    note: 'Decision reason ' + (index + 1) + ': ' + 'Verified independently before recording decision. '.repeat(6) + '\n\n',
    draft: {
      id: 'draft-hist-' + (index + 1),
      mode: 'mock',
      focusStep: 1,
      rationale: [{ alertId: 'ALT-H-' + (index + 1), text: 'Draft rationale for review ' + (index + 1) + '.' }],
    },
    details: {
      priority: index % 2 === 0 ? 'High' : 'Medium',
      classification: index % 2 === 0 ? 'Suspicious email' : 'Suspicious SMS',
      summary: 'Summary for ticket ' + (index + 1) + '.',
      flagged: index === 1,
      signals: ['credential request', 'urgent deadline'],
      evidence: [
        {
          id: 'ALT-H-' + (index + 1),
          source: index % 2 === 0 ? 'Submitted email' : 'Submitted SMS',
          sender: 'alerts-' + (index + 1) + '@example.invalid',
          subject: 'Long alert subject ' + (index + 1),
          receivedAt: '2026-12-27T05:' + String(index).padStart(2, '0') + ':00Z',
          body: Array.from(
            { length: 28 },
            (_, line) => `Review ${index + 1} line ${line + 1}: Please verify your account at https://example.invalid/${'x'.repeat(55)}/${line + 1}`,
          ).join('\n') + '\n\n',
        },
      ],
      playbook: {
        id: 'PB-01',
        title: 'Suspicious email review',
        source: { label: 'CISA phishing guidance' },
        steps: [
          'Leave message links and attachments unopened.',
          'Confirm the request through a known contact.',
          'Report the suspicious message if unverified.',
        ],
      },
    },
  };
}

test('long review-history export renders every decision clearly across pages with complete final page', async () => {
  const reviews = Array.from({ length: 5 }, (_, index) => makeReview(index));
  const { pages, attachment } = parsePdf(await createReviewPdf(reviews), 'review-evidence.txt');

  assert.ok(pages.length >= 10, 'Expected multipage output across 5 long reviews, got ' + pages.length);
  assertFooters(pages, 'CyberShield Triage / Review history');

  const fullText = pages.map(page => page.text).join('\n');
  for (const review of reviews) {
    assert.ok(fullText.includes(review.ticketId), 'Visible PDF includes ' + review.ticketId);
    assert.ok(attachment.includes(review.ticketId), 'Attachment includes ' + review.ticketId);
    assert.ok(attachment.includes(review.details.evidence[0].body.trim()), 'Attachment preserves full evidence for ' + review.ticketId);
  }
  const lastPageText = pages.at(-1).text;
  assert.ok(lastPageText.includes('Source: CISA phishing guidance'), 'Final page ends cleanly with trusted playbook source');
});

test('empty review-history export renders a single readable page with footer', async () => {
  const bytes = await createReviewPdf([]);
  const { pages } = parsePdf(bytes, null);
  assert.equal(pages.length, 1);
  assertFooters(pages, 'CyberShield Triage / Review history');
  assert.ok(pages[0].text.includes('There are no saved review decisions in this workspace.'));
});
