const allowed = new Set(['decision', 'from', 'to', 'ticket']);

function validDay(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(value + 'T00:00:00.000Z');
  return !Number.isNaN(date.valueOf()) && date.toISOString().slice(0, 10) === value;
}

export function parseReviewFilters(parameters) {
  for (const key of parameters.keys()) {
    if (!allowed.has(key) || parameters.getAll(key).length !== 1) return null;
  }
  const decision = parameters.get('decision') ?? '';
  const from = parameters.get('from') ?? '';
  const to = parameters.get('to') ?? '';
  const ticket = (parameters.get('ticket') ?? '').trim().toUpperCase();
  if ((decision && !['approve', 'reject'].includes(decision)) ||
      (from && !validDay(from)) || (to && !validDay(to)) ||
      (from && to && from > to) ||
      (ticket && !/^[A-Z0-9-]{1,80}$/.test(ticket))) return null;
  return { decision, from, to, ticket };
}

export function matchesReview({ decision, from, to, ticket }) {
  return review => {
    const day = review.at?.slice(0, 10) ?? '';
    return (!decision || review.decision === decision) &&
      (!ticket || review.ticketId?.toUpperCase() === ticket) &&
      (!(from || to) || Boolean(day) && (!from || day >= from) && (!to || day <= to));
  };
}

export function reviewFilterLabel({ decision, from, to, ticket }) {
  return [
    decision === 'approve' ? 'Approved' : decision === 'reject' ? 'Rejected' : '',
    from ? 'From ' + from + ' UTC' : '',
    to ? 'Through ' + to + ' UTC' : '',
    ticket ? 'Ticket ' + ticket : '',
  ].filter(Boolean).join(' | ') || 'All decisions';
}
