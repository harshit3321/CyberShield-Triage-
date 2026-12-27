export const QUEUE_FILTER_OPTIONS = Object.freeze({
  priority: Object.freeze(['all', 'High', 'Medium', 'Low']),
  status: Object.freeze(['all', 'pending', 'reviewed', 'approved', 'rejected']),
  channel: Object.freeze(['all', 'email', 'sms', 'sample']),
});

export const DEFAULT_QUEUE_VIEW = Object.freeze({
  priority: 'all',
  status: 'all',
  channel: 'all',
});

const FILTER_KEYS = Object.keys(QUEUE_FILTER_OPTIONS);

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
