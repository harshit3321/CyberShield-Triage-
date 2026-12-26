const decisionLabels = { approve: 'Approved', reject: 'Rejected' };

function oneLine(value) {
  return value.replace(/[\r\n]+/g, ' ');
}

export function formatTicketReport(ticket) {
  const { draft, playbook, review } = ticket;
  return [
    'CyberShield Triage | Incident report',
    '',
    ticket.ticketId + ' | ' + oneLine(ticket.title),
    'Priority: ' + ticket.priority,
    'Classification: ' + ticket.classification,
    'Review status: ' + (review ? decisionLabels[review.decision] : 'Awaiting review'),
    '',
    ticket.summary,
    '',
    'Evidence references',
    ...ticket.evidence.map(alert => '- ' + alert.id + ' | ' + alert.source + ' | ' + alert.receivedAt),
    ...(draft ? [
      '',
      'Draft: ' + (draft.mode === 'mock' ? 'Local mock' : 'LLM-assisted'),
      ...draft.rationale.map(fact => '- ' + fact.alertId + ' | ' + fact.text),
      'Review focus: step ' + draft.focusStep,
    ] : []),
    '',
    'Trusted playbook: ' + playbook.id + ' | ' + playbook.title,
    ...playbook.steps.map((step, index) => (index + 1) + '. ' + step),
    ...(review ? ['', 'Reviewed at: ' + review.at, ...(review.note ? ['Reviewer note:', review.note] : [])] : []),
    '',
  ].join('\r\n');
}
