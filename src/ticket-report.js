import { stripVTControlCharacters } from 'node:util';
import { evidenceLinkDestinations } from '../public/link-evidence.js';
import { recommendedStep } from '../public/response-guidance.js';

const decisionLabels = { approve: 'Approved', reject: 'Rejected' };

function oneLine(value) {
  return stripVTControlCharacters(value).replace(/[\p{Cc}\u2028\u2029]+/gu, ' ');
}

function noteLines(value) {
  return stripVTControlCharacters(value)
    .split(/\r\n|[\r\n\u2028\u2029]/u)
    .map(line => '  ' + oneLine(line));
}

export function formatTicketReport(ticket) {
  const { draft, playbook, review } = ticket;
  const guidance = recommendedStep(playbook, draft);
  return [
    'CyberShield Triage | Incident report',
    '',
    ticket.ticketId + ' | ' + oneLine(ticket.title),
    'Priority: ' + ticket.priority,
    'Classification: ' + ticket.classification,
    'Review status: ' + (review ? decisionLabels[review.decision] : 'Awaiting review'),
    '',
    ticket.summary,
    ...(guidance ? ['', 'Recommended next step: ' + guidance] : []),
    '',
    'Evidence references',
    ...ticket.evidence.flatMap(alert => {
      const reference = '- ' + alert.id + ' | ' + alert.source + ' | ' + alert.receivedAt;
      const hosts = evidenceLinkDestinations(alert);
      return hosts.length ? [reference, '  Link hosts: ' + hosts.join(', ')] : [reference];
    }),
    ...(draft ? [
      '',
      'Draft: ' + (draft.mode === 'mock' ? 'Local mock' : 'LLM-assisted'),
      ...draft.rationale.map(fact => '- ' + fact.alertId + ' | ' + fact.text),
      'Review focus: step ' + draft.focusStep,
    ] : []),
    '',
    'Trusted playbook: ' + playbook.id + ' | ' + playbook.title,
    ...playbook.steps.map((step, index) => (index + 1) + '. ' + step),
    ...(review ? [
      '',
      'Reviewed at: ' + review.at,
      ...(review.note ? ['Reviewer note:', ...noteLines(review.note)] : []),
    ] : []),
    '',
  ].join('\r\n');
}
