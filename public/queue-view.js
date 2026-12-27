export const QUEUE_FILTER_OPTIONS = Object.freeze({
  priority: Object.freeze(['all', 'High', 'Medium', 'Low']),
  status: Object.freeze(['all', 'pending', 'reviewed', 'approved', 'rejected']),
  channel: Object.freeze(['all', 'email', 'sms', 'sample']),
  sort: Object.freeze(['default', 'priority', 'oldest', 'newest']),
});

export const DEFAULT_QUEUE_VIEW = Object.freeze({
  priority: 'all',
  status: 'all',
  channel: 'all',
  sort: 'default',
});

const FILTER_KEYS = Object.keys(QUEUE_FILTER_OPTIONS);
const PRIORITY_RANK = Object.freeze({ High: 0, Medium: 1, Low: 2 });

function readSingleParam(params, key) {
  const values = params.getAll(key);
  if (values.length !== 1) return null;
  const value = values[0];
  return QUEUE_FILTER_OPTIONS[key].includes(value) ? value : null;
}

export function parseQueueView(search = '') {
  const params = search instanceof URLSearchParams ? search : new URLSearchParams(String(search ?? ''));
  return {
    priority: readSingleParam(params, 'priority') ?? DEFAULT_QUEUE_VIEW.priority,
    status: readSingleParam(params, 'status') ?? DEFAULT_QUEUE_VIEW.status,
    channel: readSingleParam(params, 'channel') ?? DEFAULT_QUEUE_VIEW.channel,
    sort: readSingleParam(params, 'sort') ?? DEFAULT_QUEUE_VIEW.sort,
  };
}

export function buildQueueViewSearch(currentSearch = '', view = DEFAULT_QUEUE_VIEW) {
  const params = new URLSearchParams(
    currentSearch instanceof URLSearchParams ? currentSearch.toString() : String(currentSearch ?? ''),
  );
  for (const key of FILTER_KEYS) {
    params.delete(key);
    const value = view?.[key];
    if (value && value !== DEFAULT_QUEUE_VIEW[key] && QUEUE_FILTER_OPTIONS[key].includes(value)) {
      params.set(key, value);
    }
  }
  const serialized = params.toString();
  return serialized ? '?' + serialized : '';
}

export function hasActiveQueueFilters(view = DEFAULT_QUEUE_VIEW) {
  return FILTER_KEYS.some(key => (view?.[key] ?? DEFAULT_QUEUE_VIEW[key]) !== DEFAULT_QUEUE_VIEW[key]);
}

// A grouped ticket's age is represented by the earliest valid alert receivedAt timestamp.
export function ticketRecordedTimestamp(ticket) {
  const evidence = Array.isArray(ticket?.evidence) ? ticket.evidence : [];
  let earliest = null;
  for (const alert of evidence) {
    if (typeof alert?.receivedAt !== 'string' || !alert.receivedAt.trim()) continue;
    const parsed = Date.parse(alert.receivedAt);
    if (!Number.isFinite(parsed)) continue;
    if (earliest === null || parsed < earliest) earliest = parsed;
  }
  return earliest;
}

export function sortTickets(tickets, sort = DEFAULT_QUEUE_VIEW.sort) {
  const mode = QUEUE_FILTER_OPTIONS.sort.includes(sort) ? sort : DEFAULT_QUEUE_VIEW.sort;
  if (mode === 'default') return tickets.slice();

  return tickets
    .map((ticket, index) => ({
      ticket,
      index,
      rank: PRIORITY_RANK[ticket?.priority] ?? 3,
      recordedAt: ticketRecordedTimestamp(ticket),
    }))
    .sort((a, b) => {
      if (mode === 'priority') {
        if (a.rank !== b.rank) return a.rank - b.rank;
        return a.index - b.index;
      }
      if (a.recordedAt === null && b.recordedAt === null) return a.index - b.index;
      if (a.recordedAt === null) return 1;
      if (b.recordedAt === null) return -1;
      if (a.recordedAt !== b.recordedAt) {
        return mode === 'oldest' ? a.recordedAt - b.recordedAt : b.recordedAt - a.recordedAt;
      }
      return a.index - b.index;
    })
    .map(entry => entry.ticket);
}

export function nextPendingTicket(visible, selectedId) {
  if (!Array.isArray(visible) || !visible.length) return undefined;
  const index = visible.findIndex(ticket => ticket.id === selectedId);
  const ordered = index >= 0
    ? [...visible.slice(index + 1), ...visible.slice(0, index)]
    : visible;
  return ordered.find(ticket => ticket.status === 'pending');
}

export function shouldConfirmNoteDiscard(note, currentId, nextId) {
  if (typeof note !== 'string' || !note.trim()) return false;
  return currentId !== nextId;
}

export function filterAndSortTickets(tickets, view = DEFAULT_QUEUE_VIEW, query = '') {
  if (!Array.isArray(tickets)) return [];
  const normalizedView = {
    priority: QUEUE_FILTER_OPTIONS.priority.includes(view?.priority) ? view.priority : 'all',
    status: QUEUE_FILTER_OPTIONS.status.includes(view?.status) ? view.status : 'all',
    channel: QUEUE_FILTER_OPTIONS.channel.includes(view?.channel) ? view.channel : 'all',
    sort: QUEUE_FILTER_OPTIONS.sort.includes(view?.sort) ? view.sort : 'default',
  };
  const terms = String(query ?? '').trim().toLowerCase().split(/\s+/).filter(Boolean);
  const filtered = tickets.filter(ticket => {
    if (normalizedView.priority !== 'all' && ticket.priority !== normalizedView.priority) return false;
    const ticketChannel = ticket.custom ? ticket.channel : 'sample';
    if (normalizedView.channel !== 'all' && ticketChannel !== normalizedView.channel) return false;
    if (normalizedView.status === 'reviewed' && ticket.status === 'pending') return false;
    if (normalizedView.status !== 'reviewed' && normalizedView.status !== 'all' && ticket.status !== normalizedView.status) {
      return false;
    }
    if (!terms.length) return true;
    const evidence = Array.isArray(ticket.evidence) ? ticket.evidence : [];
    const text = [
      ticket.ticketId ?? '',
      ticket.title ?? '',
      ticket.classification ?? '',
      ...evidence.flatMap(alert => [alert?.id ?? '', alert?.sender ?? '', alert?.subject ?? '', alert?.body ?? '']),
    ].join(' ').toLowerCase();
    return terms.every(term => text.includes(term));
  });
  return sortTickets(filtered, normalizedView.sort);
}

export function describeQueueCount(visibleCount, totalCount) {
  if (totalCount === 0) return 'No tickets in this workspace yet';
  const noun = totalCount === 1 ? 'ticket' : 'tickets';
  if (visibleCount === 0) return `0 of ${totalCount} ${noun} match`;
  return `${visibleCount} of ${totalCount} ${noun}`;
}
