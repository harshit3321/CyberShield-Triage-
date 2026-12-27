import { buffer } from 'node:stream/consumers';
import { fileURLToPath } from 'node:url';
import { PDFDocument } from 'pdfkit';
import { reviewFilterLabel } from './review-filters.js';
import { recommendedStep } from '../public/response-guidance.js';

const font = name => fileURLToPath(new URL('../assets/fonts/' + name + '.otf', import.meta.url));
const scriptRuns = /([\p{Script=Devanagari}\u0900-\u097F\u200C\u200D]+(?: +[\p{Script=Devanagari}\u0900-\u097F\u200C\u200D]+)*)/u;
const unsupportedSymbols = /[\u{1F000}-\u{1FAFF}\u2600-\u27BF]\uFE0F?/gu;

function visibleLine(line) {
  return line.replace(unsupportedSymbols, '[symbol]').replace(/\uFE0F/g, '');
}
const palette = { ink: '#171C32', muted: '#4A5575', accent: '#454CA6', rule: '#D9DFF0', header: '#131A2E' };
const margin = 48;

function dateTime(value) {
  return value ? value.replace('T', ' ').replace(/Z$/, ' UTC') : 'Unavailable';
}

function evidenceTranscript(reviews) {
  return reviews.map(review => {
    const { details, draft } = review;
    const guidance = recommendedStep(details?.playbook, draft);
    return [
      review.ticketId + ' | ' + review.title,
      'Decision: ' + (review.decision === 'approve' ? 'Approved' : 'Rejected'),
      'Reviewed at: ' + dateTime(review.at),
      'Reviewer: ' + (review.reviewer || 'Unavailable'),
      'Reason: ' + (review.note || 'No reason recorded.'),
      ...(guidance ? ['Recommended next step: ' + guidance] : []),
      ...(draft ? [
        'Draft ID: ' + draft.id,
        'Draft mode: ' + (draft.mode === 'mock' ? 'Local mock' : 'LLM-assisted'),
        ...draft.rationale.map(fact => fact.alertId + ': ' + fact.text),
        'Review focus: playbook step ' + draft.focusStep,
      ] : review.draftId ? ['Draft ID: ' + review.draftId] : ['Draft: None recorded.']),
      ...(details ? [
        'Priority: ' + details.priority,
        'Classification: ' + details.classification,
        'Trusted playbook: ' + details.playbook.id + ' | ' + details.playbook.title,
        'Source: ' + details.playbook.source.label,
        ...details.playbook.steps.map((step, index) => (index + 1) + '. ' + step),
      ] : ['Original alert evidence unavailable for this older review.']),
      ...(details?.evidence ?? []).flatMap(alert => [
        '', alert.id + ' | ' + alert.source, 'Sender: ' + alert.sender,
        'Subject: ' + alert.subject, 'Recorded at: ' + dateTime(alert.receivedAt), 'Message:', alert.body,
      ]),
    ].join('\n');
  }).join('\n\n----------------------------------------\n\n');
}

export function createReviewPdf(reviews, filters = {}) {
  return renderReviewPdf(reviews, 'Review history', 'Selection: ' + reviewFilterLabel(filters));
}

export function createReviewReceiptPdf(review) {
  return renderReviewPdf([review], 'Decision receipt', 'Receipt #' + review.receiptId);
}

async function renderReviewPdf(reviews, title, selection) {
  const doc = new PDFDocument({
    size: 'A4', margins: { top: 77, right: margin, bottom: 47, left: margin },
    autoFirstPage: false, bufferPages: true,
    info: { Title: 'CyberShield Triage - ' + title, Author: 'CyberShield Triage' },
  });
  doc.registerFont('Regular', font('NotoSans-Regular'));
  doc.registerFont('Bold', font('NotoSans-Bold'));
  doc.registerFont('Hindi', font('NotoSansDevanagari-Regular'));

  function text(value, { size = 10, weight = 'Regular', color = palette.ink } = {}) {
    const contentWidth = doc.page.width - margin * 2;
    const bottomLimit = doc.page.height - doc.page.margins.bottom;
    doc.fontSize(size).fillColor(color);
    const lines = String(value).replace(/\r\n?/g, '\n').split('\n');
    for (const [lineIndex, rawLine] of lines.entries()) {
      const line = visibleLine(rawLine);
      if (!line) {
        if (lineIndex < lines.length - 1) {
          doc.font(weight);
          const gap = doc.currentLineHeight(true) * 0.6;
          if (doc.y + gap <= bottomLimit) doc.y += gap;
        }
        continue;
      }
      const runs = line.split(scriptRuns)
        .map((content, index) => ({ content, fontName: index % 2 ? 'Hindi' : weight }))
        .filter(run => run.content);
      doc.font(runs[0].fontName);
      if (doc.y + doc.currentLineHeight(true) > bottomLimit) doc.addPage();
      runs.forEach((run, index) => {
        doc.font(run.fontName);
        const options = { width: contentWidth, continued: index < runs.length - 1, lineGap: 2 };
        if (index === 0) doc.text(run.content, margin, doc.y, options);
        else doc.text(run.content, options);
      });
      doc.x = margin;
    }
  }

  function ensureSpace(height) {
    if (doc.y + height > doc.page.height - doc.page.margins.bottom) doc.addPage();
  }

  function section(label) {
    if (doc.y + 58 > doc.page.height - doc.page.margins.bottom) doc.addPage();
    else if (doc.y > doc.page.margins.top) doc.moveDown(.65);
    text(label, { size: 11, weight: 'Bold', color: palette.accent });
    doc.moveDown(.2);
  }

  try {
    doc.addPage();
    text(title, { size: 26, weight: 'Bold' });
    text(reviews.length + (reviews.length === 1 ? ' saved decision' : ' saved decisions') +
      '  |  Exported ' + dateTime(new Date().toISOString()), { color: palette.muted });
    text(selection, { color: palette.muted });
    if (reviews.length) {
      doc.file(Buffer.from(evidenceTranscript(reviews), 'utf8'), {
        name: 'review-evidence.txt', type: 'text/plain', description: 'UTF-8 review decisions, draft rationale, playbook and original message evidence',
      });
    } else {
      doc.moveDown();
      text('There are no saved review decisions in this workspace.');
    }

    for (const [index, review] of reviews.entries()) {
      if (index > 0) doc.addPage();
      else doc.moveDown(1.1);
      const { details, draft } = review;
      text(review.ticketId + '  |  ' + (review.decision === 'approve' ? 'Approved' : 'Rejected'), {
        size: 11, weight: 'Bold', color: palette.accent,
      });
      text(review.title, { size: 19, weight: 'Bold' });
      text('Reviewed at: ' + dateTime(review.at));
      text('Reviewer: ' + (review.reviewer || 'Unavailable'));
      if (details) text('Priority: ' + details.priority + '  |  Classification: ' + details.classification);

      section('Decision reason');
      text(review.note || 'No reason recorded.');

      const guidance = recommendedStep(details?.playbook, draft);

      if (draft) {
        section('Draft rationale');
        text('Draft mode: ' + (draft.mode === 'mock' ? 'Local mock' : 'LLM-assisted') + '  |  Draft ID: ' + draft.id);
        for (const fact of draft.rationale) text(fact.alertId + ': ' + fact.text);
        if (guidance) text('Recommended next step: ' + guidance, { weight: 'Bold' });
        else text('Review focus: playbook step ' + draft.focusStep);
      } else if (review.draftId) {
        section('Draft rationale');
        text('Draft ID: ' + review.draftId);
      }
      if (!draft && guidance) text('Recommended next step: ' + guidance, { weight: 'Bold' });

      section('Alert evidence');
      if (!details) {
        text('Original alert evidence unavailable for this older review.');
        continue;
      }
      text(details.summary);
      if (details.flagged) text('Embedded instruction flagged.', { weight: 'Bold' });
      if (details.signals.length) text('Recorded signals: ' + details.signals.join(', '));
      for (const alert of details.evidence) {
        section(alert.id + '  |  ' + alert.source);
        text('Sender: ' + alert.sender);
        text('Subject: ' + alert.subject);
        text('Recorded at: ' + dateTime(alert.receivedAt));
        ensureSpace(32);
        text('Message:', { weight: 'Bold' });
        text(alert.body);
      }

      section('Solution');
      text(details.playbook.id + '  |  ' + details.playbook.title, { weight: 'Bold' });
      for (const [step, instruction] of details.playbook.steps.entries()) text((step + 1) + '. ' + instruction);
      text('Source: ' + details.playbook.source.label, { color: palette.muted });
    }

    const { count } = doc.bufferedPageRange();
    for (let index = 0; index < count; index++) {
      doc.switchToPage(index);
      const bottomMargin = doc.page.margins.bottom;
      doc.page.margins.bottom = 0;
      doc.rect(0, 0, doc.page.width, 52).fill(palette.header);
      doc.path('M57 12 L68 16 V24 C68 31 63 36 57 39 C51 36 46 31 46 24 V16 Z')
        .lineWidth(1.15).stroke('#B7BFFF');
      doc.path('M47 25 H53 L56 21 L59 29 L62 25 H67').stroke('#B7BFFF');
      doc.font('Bold').fontSize(11).fillColor('#FFFFFF').text('CyberShield Triage', 78, 19, { lineBreak: false });
      const y = doc.page.height - 35;
      doc.moveTo(margin, y - 5).lineTo(doc.page.width - margin, y - 5).lineWidth(.7).stroke(palette.rule);
      doc.font('Regular').fontSize(8).fillColor(palette.muted);
      doc.text('CyberShield Triage / ' + title, margin, y, { lineBreak: false });
      const pageLabel = 'Page ' + (index + 1) + ' of ' + count;
      doc.text(pageLabel, doc.page.width - margin - doc.widthOfString(pageLabel), y, { lineBreak: false });
      doc.page.margins.bottom = bottomMargin;
    }
  } catch (error) {
    doc.destroy();
    throw error;
  }

  const bytes = buffer(doc);
  doc.end();
  return bytes;
}
