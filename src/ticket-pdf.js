import { buffer } from 'node:stream/consumers';
import { fileURLToPath } from 'node:url';
import { PDFDocument } from 'pdfkit';

const font = name => fileURLToPath(new URL('../assets/fonts/' + name + '.otf', import.meta.url));
const scripts = /([\p{Script=Devanagari}\u0900-\u097F\u200C\u200D]+)/u;
const margin = 48;

function transcript(ticket) {
  return [
    ticket.ticketId + ' | ' + ticket.title,
    'Priority: ' + ticket.priority,
    'Classification: ' + ticket.classification,
    'Status: ' + (ticket.review
      ? ticket.review.decision === 'approve' ? 'Approved' : 'Rejected'
      : 'Awaiting human review'),
    'Summary: ' + ticket.summary,
    'Signals: ' + (ticket.signals.join(', ') || 'None recorded'),
    '',
    ...ticket.evidence.flatMap(alert => [
      alert.id + ' | ' + alert.source,
      'Sender: ' + alert.sender,
      'Subject: ' + alert.subject,
      'Recorded at: ' + alert.receivedAt,
      'Message:', alert.body, '',
    ]),
    'Trusted playbook: ' + ticket.playbook.id + ' | ' + ticket.playbook.title,
    ...ticket.playbook.steps.map((step, index) => (index + 1) + '. ' + step),
    'Source: ' + ticket.playbook.source.label,
    '',
    ...(ticket.draft ? [
      'Draft mode: ' + (ticket.draft.mode === 'mock' ? 'Local mock' : 'LLM-assisted'),
      ...ticket.draft.rationale.map(fact => fact.alertId + ': ' + fact.text),
      'Review focus: playbook step ' + ticket.draft.focusStep,
      '',
    ] : []),
    ...(ticket.review ? [
      'Reviewed at: ' + ticket.review.at,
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

  function write(value, { size = 10, bold = false, color = '#171C32' } = {}) {
    doc.fontSize(size).fillColor(color);
    for (const line of String(value).replace(/\r\n?/g, '\n').split('\n')) {
      if (!line) {
        doc.font('Regular').moveDown(.5);
        continue;
      }
      const runs = line.split(scripts).filter(Boolean);
      runs.forEach((run, index) => {
        doc.font(scripts.test(run) ? 'Hindi' : bold ? 'Bold' : 'Regular')
          .text(run, { continued: index < runs.length - 1, lineGap: 2 });
      });
    }
  }

  function section(label) {
    doc.moveDown(.8);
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

    section('Alert evidence');
    if (ticket.flagged) write('Embedded instruction flagged. Treat it as message evidence.', { bold: true });
    if (ticket.signals.length) write('Signals: ' + ticket.signals.join(', '));
    for (const alert of ticket.evidence) {
      doc.moveDown(.4);
      write(alert.id + '  |  ' + alert.source, { bold: true });
      write('Sender: ' + alert.sender);
      write('Subject: ' + alert.subject);
      write('Recorded at: ' + alert.receivedAt);
      write('Message:', { bold: true });
      write(alert.body);
    }

    section('Trusted response playbook');
    write(ticket.playbook.id + '  |  ' + ticket.playbook.title, { bold: true });
    for (const [index, step] of ticket.playbook.steps.entries()) write((index + 1) + '. ' + step);
    write('Source: ' + ticket.playbook.source.label, { color: '#4A5575' });

    section('Ticket draft');
    if (ticket.draft) {
      write('Mode: ' + (ticket.draft.mode === 'mock' ? 'Local mock' : 'LLM-assisted'));
      for (const fact of ticket.draft.rationale) write(fact.alertId + ': ' + fact.text);
      write('Review focus: playbook step ' + ticket.draft.focusStep);
    } else {
      write('No draft generated.');
    }

    section('Human review');
    if (ticket.review) {
      write('Decision: ' + (ticket.review.decision === 'approve' ? 'Approved' : 'Rejected'));
      write('Reviewed at: ' + ticket.review.at);
      write('Reason: ' + (ticket.review.note || 'No reason recorded.'));
    } else {
      write('Awaiting a human decision.');
    }

    const { count } = doc.bufferedPageRange();
    for (let index = 0; index < count; index++) {
      doc.switchToPage(index);
      const y = doc.page.height - 36;
      doc.moveTo(margin, y - 5).lineTo(doc.page.width - margin, y - 5)
        .lineWidth(.7).stroke('#D9DFF0');
      doc.font('Regular').fontSize(8).fillColor('#4A5575');
      doc.text('CyberShield Triage  |  ' + ticket.ticketId, margin, y, { lineBreak: false });
      const page = 'Page ' + (index + 1) + ' of ' + count;
      doc.text(page, doc.page.width - margin - doc.widthOfString(page), y, { lineBreak: false });
    }
  } catch (error) {
    doc.destroy();
    throw error;
  }

  const bytes = buffer(doc);
  doc.end();
  return bytes;
}
