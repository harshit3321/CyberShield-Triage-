import { buffer } from 'node:stream/consumers';
import { fileURLToPath } from 'node:url';
import { PDFDocument } from 'pdfkit';
import { recommendedStep } from '../public/response-guidance.js';

const font = name => fileURLToPath(new URL('../assets/fonts/' + name + '.otf', import.meta.url));
const scripts = /([\p{Script=Devanagari}\u0900-\u097F\u200C\u200D]+(?: +[\p{Script=Devanagari}\u0900-\u097F\u200C\u200D]+)*)/u;
const unsupportedSymbols = /[\u{1F000}-\u{1FAFF}\u2600-\u27BF]\uFE0F?/gu;

function visibleLine(line) {
  return line.replace(unsupportedSymbols, '[symbol]').replace(/\uFE0F/g, '');
}
const margin = 48;

function dateTime(value) {
  return value ? String(value).replace('T', ' ').replace(/Z$/, ' UTC') : 'Unavailable';
}

function transcript(ticket) {
  const guidance = recommendedStep(ticket.playbook, ticket.draft);
  return [
    ticket.ticketId + ' | ' + ticket.title,
    'Priority: ' + ticket.priority,
    'Classification: ' + ticket.classification,
    'Status: ' + (ticket.review
      ? ticket.review.decision === 'approve' ? 'Approved' : 'Rejected'
      : 'Awaiting human review'),
    'Summary: ' + ticket.summary,
    ...(guidance ? ['Recommended next step: ' + guidance] : []),
    'Signals: ' + (ticket.signals.join(', ') || 'None recorded'),
    '',
    ...ticket.evidence.flatMap(alert => [
      alert.id + ' | ' + alert.source,
      'Sender: ' + alert.sender,
      'Subject: ' + alert.subject,
      'Recorded at: ' + dateTime(alert.receivedAt),
      'Message:', alert.body, '',
    ]),
    'Trusted playbook: ' + ticket.playbook.id + ' | ' + ticket.playbook.title,
    ...ticket.playbook.steps.map((step, index) => (index + 1) + '. ' + step),
    'Source: ' + ticket.playbook.source.label,
    '',
    ...(ticket.draft ? [
      'Draft mode: ' + (ticket.draft.mode === 'mock' ? 'Local mock' : 'LLM-assisted'),
      ...(ticket.draft.id ? ['Draft ID: ' + ticket.draft.id] : []),
      ...ticket.draft.rationale.map(fact => fact.alertId + ': ' + fact.text),
      'Review focus: playbook step ' + ticket.draft.focusStep,
      '',
    ] : []),
    ...(ticket.review ? [
      'Reviewed at: ' + dateTime(ticket.review.at),
      ...(ticket.review.reviewer ? ['Reviewer: ' + ticket.review.reviewer] : []),
      ...(ticket.review.draftId ? ['Reviewed draft ID: ' + ticket.review.draftId] : []),
      'Decision reason: ' + (ticket.review.note || 'No reason recorded.'),
    ] : []),
  ].join('\n');
}

export async function createTicketPdf(ticket) {
  const doc = new PDFDocument({
    size: 'A4', margins: { top: 70, right: margin, bottom: 52, left: margin },
    bufferPages: true,
    info: { Title: 'CyberShield Triage - ' + ticket.ticketId, Author: 'CyberShield Triage' },
  });
  doc.registerFont('Regular', font('NotoSans-Regular'));
  doc.registerFont('Bold', font('NotoSans-Bold'));
  doc.registerFont('Hindi', font('NotoSansDevanagari-Regular'));
  doc.file(Buffer.from(transcript(ticket), 'utf8'), {
    name: 'ticket-evidence.txt', type: 'text/plain',
    description: 'Original UTF-8 message evidence, playbook and review decision',
  });

  const contentWidth = doc.page.width - margin * 2;
  const bottomLimit = () => doc.page.height - doc.page.margins.bottom;

  function ensureSpace(height) {
    if (doc.y + height > bottomLimit()) doc.addPage();
  }

  function fitText(value, maxWidth) {
    const text = String(value).replace(/[\r\n]+/g, ' ').trim();
    if (maxWidth <= 0) return '';
    if (doc.widthOfString(text) <= maxWidth) return text;
    const suffix = '...';
    let low = 0;
    let high = text.length;
    while (low < high) {
      const mid = Math.ceil((low + high) / 2);
      if (doc.widthOfString(text.slice(0, mid) + suffix) <= maxWidth) low = mid;
      else high = mid - 1;
    }
    return text.slice(0, low) + suffix;
  }

  function write(value, { size = 10, bold = false, color = '#171C32' } = {}) {
    doc.fontSize(size).fillColor(color);
    const lines = String(value).replace(/\r\n?/g, '\n').split('\n');
    for (const [lineIndex, rawLine] of lines.entries()) {
      const line = visibleLine(rawLine);
      if (!line) {
        if (lineIndex < lines.length - 1) {
          doc.font('Regular');
          const gap = doc.currentLineHeight(true) * 0.5;
          if (doc.y + gap <= bottomLimit()) doc.y += gap;
        }
        continue;
      }
      const baseFont = bold ? 'Bold' : 'Regular';
      const runs = line.split(scripts).filter(Boolean);
      const firstFont = scripts.test(runs[0]) ? 'Hindi' : baseFont;
      doc.font(firstFont);
      ensureSpace(doc.currentLineHeight(true));
      runs.forEach((run, index) => {
        doc.font(scripts.test(run) ? 'Hindi' : baseFont);
        const options = {
          width: contentWidth,
          continued: index < runs.length - 1,
          lineGap: 2,
        };
        if (index === 0) doc.text(run, margin, doc.y, options);
        else doc.text(run, options);
      });
      doc.x = margin;
    }
  }

  function section(label) {
    if (doc.y + 58 > bottomLimit()) doc.addPage();
    else if (doc.y > doc.page.margins.top) doc.moveDown(.8);
    write(label, { size: 12, bold: true, color: '#454CA6' });
    doc.moveDown(.2);
  }

  try {
    write('Incident report', { size: 25, bold: true });
    write(ticket.ticketId + '  |  ' + ticket.priority + ' priority', { color: '#4A5575' });
    doc.moveDown(.5);
    write(ticket.title, { size: 16, bold: true });
    write(ticket.classification + '  |  ' + (ticket.review
      ? ticket.review.decision === 'approve' ? 'Approved' : 'Rejected'
      : 'Awaiting human review'));
    write(ticket.summary);
    const guidance = recommendedStep(ticket.playbook, ticket.draft);
    section('Solution');
    if (guidance) write('Recommended next step: ' + guidance, { bold: true });
    write(ticket.playbook.id + '  |  ' + ticket.playbook.title, { bold: true });
    for (const [index, step] of ticket.playbook.steps.entries()) write((index + 1) + '. ' + step);
    write('Source: ' + ticket.playbook.source.label, { color: '#4A5575' });

    section('Alert evidence');
    if (ticket.flagged) write('Embedded instruction flagged. Treat it as message evidence.', { bold: true });
    if (ticket.signals.length) write('Signals: ' + ticket.signals.join(', '));
    for (const [index, alert] of ticket.evidence.entries()) {
      if (doc.y + 72 > bottomLimit()) doc.addPage();
      else if (index > 0 || doc.y > doc.page.margins.top) doc.moveDown(.4);
      write(alert.id + '  |  ' + alert.source, { bold: true });
      write('Sender: ' + alert.sender);
      write('Subject: ' + alert.subject);
      write('Recorded at: ' + dateTime(alert.receivedAt));
      ensureSpace(32);
      write('Message:', { bold: true });
      write(alert.body);
    }

    section('Ticket draft');
    if (ticket.draft) {
      write('Mode: ' + (ticket.draft.mode === 'mock' ? 'Local mock' : 'LLM-assisted'));
      if (ticket.draft.id) write('Draft ID: ' + ticket.draft.id);
      for (const fact of ticket.draft.rationale) write(fact.alertId + ': ' + fact.text);
      write('Review focus: playbook step ' + ticket.draft.focusStep);
    } else {
      write('No draft generated.');
    }

    section('Human review');
    if (ticket.review) {
      write('Decision: ' + (ticket.review.decision === 'approve' ? 'Approved' : 'Rejected'));
      write('Reviewed at: ' + dateTime(ticket.review.at));
      if (ticket.review.reviewer) write('Reviewer: ' + ticket.review.reviewer);
      if (ticket.review.draftId) write('Reviewed draft ID: ' + ticket.review.draftId);
      write('Reason: ' + (ticket.review.note || 'No reason recorded.'));
    } else {
      write('Awaiting a human decision.');
    }

    const { count } = doc.bufferedPageRange();
    for (let index = 0; index < count; index++) {
      doc.switchToPage(index);
      const bottomMargin = doc.page.margins.bottom;
      doc.page.margins.bottom = 0;
      const y = doc.page.height - 36;
      doc.moveTo(margin, y - 5).lineTo(doc.page.width - margin, y - 5)
        .lineWidth(.7).stroke('#D9DFF0');
      doc.font('Regular').fontSize(8).fillColor('#4A5575');
      const page = 'Page ' + (index + 1) + ' of ' + count;
      const pageWidth = doc.widthOfString(page);
      const footerLeft = fitText('CyberShield Triage  |  ' + ticket.ticketId,
        doc.page.width - margin * 2 - pageWidth - 16);
      doc.text(footerLeft, margin, y, { lineBreak: false });
      doc.text(page, doc.page.width - margin - pageWidth, y, { lineBreak: false });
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
