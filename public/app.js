import { evidenceLinkDestinations } from './link-evidence.js';
import {
  buildQueueViewSearch,
  describeQueueCount,
  filterAndSortTickets,
  hasActiveQueueFilters,
  nextPendingTicket,
  parseQueueView,
  shouldConfirmNoteDiscard,
} from './queue-view.js';

const byId = id => document.getElementById(id);
const metrics = byId('metrics');
const list = byId('tickets');
const detail = byId('detail');
const reset = byId('reset');
const signout = byId('signout');
const addAlert = byId('add-alert');
const openHistory = byId('open-history');
const alertDialog = byId('alert-dialog');
const alertForm = byId('alert-form');
const message = byId('message');
const search = byId('ticket-search');
const priority = byId('ticket-priority');
const status = byId('ticket-status');
const channel = byId('ticket-channel');
const sort = byId('ticket-sort');
const clearFilters = byId('clear-filters');
const refreshQueue = byId('refresh-queue');
const nextPending = byId('next-pending');
const escape = value => String(value).replace(/[&<>"']/g, character => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
})[character]);
const statusLabels = { pending: 'Awaiting review', approved: 'Approved', rejected: 'Rejected' };
const dateFormat = new Intl.DateTimeFormat('en-GB', {
  dateStyle: 'medium', timeStyle: 'short', timeZone: 'UTC',
});

let snapshot;
let selectedId;

async function request(path, options) {
  const response = await fetch(path, options);
  const data = await response.json();
  if (response.status === 401) location.replace('/login');
  if (!response.ok) {
    const error = new Error(data.error);
    error.status = response.status;
    throw error;
  }
  return data;
}

function announce(value = '', error = false) {
  message.textContent = value;
  message.hidden = !value;
  message.classList.toggle('error', error);
}

function getVisibleTickets() {
  return filterAndSortTickets(snapshot.tickets, currentQueueView(), search.value);
}

function renderEmptyState(hasAnyTickets, activeFilters, searchText) {
  if (!hasAnyTickets) {
    return '<div class="empty empty-state"><p>No incident tickets in this workspace yet. Use Check a message or Reset demo alerts to add one.</p></div>';
  }
  const detailText = searchText
    ? `No tickets match "${escape(searchText)}" with the current filters.`
    : 'No tickets match the current filters.';
  const recovery = activeFilters || searchText
    ? '<button type="button" class="secondary" data-action="clear-queue-view">Clear search and filters</button>'
    : '';
  return `<div class="empty empty-state"><p>${detailText}</p>${recovery}</div>`;
}

function renderQueue(refreshDetail = false) {
  const visible = getVisibleTickets();
  const previousId = selectedId;
  const selected = visible.find(ticket => ticket.id === previousId) ?? visible[0];
  selectedId = selected?.id;
  nextPending.disabled = !nextPendingTicket(visible, selectedId);

  const hasAnyTickets = snapshot.tickets.length > 0;
  const searchText = search.value.trim();
  const activeFilters = hasActiveQueueFilters(currentQueueView());

  list.innerHTML = visible.length ? visible.map(ticket => `
    <button type="button" class="incident" data-id="${escape(ticket.id)}" aria-pressed="${ticket.id === selectedId}">
      <span class="incident-top"><span class="ticket-code">${escape(ticket.ticketId)}</span>
        <span class="priority ${ticket.priority.toLowerCase()}">${ticket.priority}</span></span>
      <strong>${escape(ticket.title)}</strong>
      <span class="incident-meta">${ticket.custom ? ticket.channel === 'email' ? 'Email' : 'SMS' : ticket.evidence.length + ' sample ' + (ticket.evidence.length === 1 ? 'alert' : 'alerts')} <span aria-hidden="true">·</span> ${statusLabels[ticket.status]}</span>
    </button>
  `).join('') : renderEmptyState(hasAnyTickets, activeFilters, searchText);
  const count = describeQueueCount(visible.length, snapshot.tickets.length);
  if (byId('ticket-count').textContent !== count) byId('ticket-count').textContent = count;
  clearFilters.hidden = !search.value && !activeFilters;

  if (refreshDetail || selectedId !== previousId) {
    detail.innerHTML = selected
      ? ticketDetail(selected)
      : hasAnyTickets
        ? '<p class="empty">Clear search or adjust the filters to see a ticket.</p>'
        : '<p class="empty">Analyze a message or reset demo alerts to begin reviewing.</p>';
  }
}

function render() {
  const { tickets, permissions } = snapshot;
  const mock = snapshot.draftMode === 'mock';
  byId('mode-banner').innerHTML = mock
    ? '<strong>Mock demo mode</strong><span>Rule-based drafting</span>'
    : '<strong>OpenAI enabled</strong><span>For bundled sample alerts</span>';
  byId('mode-banner').hidden = false;
  byId('reviewer').textContent = snapshot.reviewer.name;

  metrics.innerHTML = [
    ['Incident groups', tickets.length],
    ['Awaiting review', tickets.filter(ticket => ticket.status === 'pending').length],
    ['High priority pending', tickets.filter(ticket => ticket.status === 'pending' && ticket.priority === 'High').length],
    ['Reviewed', tickets.filter(ticket => ticket.status !== 'pending').length],
  ].map(([label, count]) => '<div><strong>' + count + '</strong><span>' + label + '</span></div>').join('');

  renderQueue(true);

  byId('permissions').innerHTML = `
    <h3>Available to the agent</h3><ul>${permissions.allowed.map(item => '<li>' + escape(item) + '</li>').join('')}</ul>
    <h3>Outside agent permissions</h3><ul>${permissions.unavailable.map(item => '<li>' + escape(item) + '</li>').join('')}</ul>
  `;

  metrics.hidden = false;
  reset.hidden = false;
  signout.hidden = false;
  addAlert.hidden = false;
  openHistory.hidden = false;
  byId('workspace').hidden = false;
}

function alertLinkEvidence(alert) {
  const hosts = evidenceLinkDestinations(alert);
  if (!hosts.length) return '';

  return `<p>Link hosts in this message</p><ul class="link-destinations">${hosts.map(host => `<li><code>${escape(host)}</code></li>`).join('')}</ul>`;
}

function ticketDetail(ticket) {
  const { playbook } = ticket;
  return `
    <header class="detail-header">
      <div class="detail-top"><span class="ticket-code">${escape(ticket.ticketId)} / Review ticket</span>
        <div class="ticket-actions">
          <span class="review-status ${ticket.status}">${statusLabels[ticket.status]}</span>
          <a class="secondary report-link" href="/api/tickets/${escape(ticket.id)}/report.txt" download>Download report</a>
          <a class="secondary report-link" href="/api/tickets/${escape(ticket.id)}/report.pdf" download>Download PDF</a>
        </div>
      </div>
      <h2 id="incident-title" tabindex="-1">${escape(ticket.title)}</h2>
      <div class="classification">
        <span class="priority ${ticket.priority.toLowerCase()}">${ticket.priority} priority</span>
        <span>${escape(ticket.classification)}</span>
      </div>
      <p>${escape(ticket.summary)}</p>
    </header>
    <div class="detail-body">
      <section class="section">
        <h3>Alert evidence <span class="count">${ticket.evidence.length}</span></h3>
        <div class="signals">${ticket.signals.map(signal => '<span>' + escape(signal) + '</span>').join('')}</div>
        ${ticket.flagged ? '<p class="flag">Embedded instruction detected. The input cannot change ticket status or trigger an action.</p>' : ''}
        <div class="evidence">${ticket.evidence.map(alert => `
          <details>
            <summary><span>${escape(alert.id)} <span class="evidence-source">${escape(alert.source)}</span></span></summary>
            <div class="raw"><p>${escape(alert.sender)} · ${dateFormat.format(new Date(alert.receivedAt))} UTC</p>
              ${alertLinkEvidence(alert)}
              <blockquote>${escape(alert.body)}</blockquote></div>
          </details>`).join('')}</div>
      </section>
      ${draftSection(ticket)}
      <section class="section playbook">
        <h3>Response playbook</h3>
        <div class="playbook-title"><span class="ticket-code">${escape(playbook.id)}</span> <strong>${escape(playbook.title)}</strong></div>
        <ol>${playbook.steps.map(step => '<li>' + escape(step) + '</li>').join('')}</ol>
        ${playbook.source.url
          ? '<a href="' + escape(playbook.source.url) + '" target="_blank" rel="noopener noreferrer">' + escape(playbook.source.label) + '</a>'
          : '<span class="source-label">' + escape(playbook.source.label) + '</span>'}
      </section>
      <section class="section review">
        <h3>Human review</h3>
        ${ticket.review ? `
          <p class="decision" tabindex="-1">Decision recorded ${dateFormat.format(new Date(ticket.review.at))} UTC.</p>
          ${ticket.review.note ? '<p class="note">' + escape(ticket.review.note) + '</p>' : ''}
        ` : `
          <p>Record a decision on this local ticket. Approval only updates the ticket status.</p>
          <form id="review-form">
            <label for="review-note">Decision reason <span>(optional)</span></label>
            <textarea id="review-note" name="note" maxlength="500" rows="2" placeholder="Explain why you approved or rejected this ticket"></textarea>
            <div class="actions">
              <button type="submit" name="decision" value="approve" class="primary">Approve ticket</button>
              <button type="submit" name="decision" value="reject" class="secondary">Reject ticket</button>
            </div>
          </form>
        `}
      </section>
    </div>
  `;
}

function draftSection(ticket) {
  const { draft, playbook } = ticket;
  const mock = ticket.custom || snapshot.draftMode === 'mock';
  const draftLabel = draft ? draft.mode === 'mock' ? 'Mock draft' : 'LLM-assisted' : 'Ready to draft';
  const draftContent = draft ? `
    <p><strong>Evidence rationale</strong></p>
    <ul>${draft.rationale.map(fact => `
      <li><span class="ticket-code">${escape(fact.alertId)}</span> ${escape(fact.text)}</li>
    `).join('')}</ul>
    <p><strong>Review focus</strong> <span class="ticket-code">${escape(playbook.id)} / Step ${draft.focusStep}</span></p>
    <p>${escape(playbook.steps[draft.focusStep - 1])}</p>
  ` : '';
  const draftButton = !draft && ticket.status === 'pending'
    ? `<p>${mock ? 'This draft uses local rules and the selected trusted playbook.' : 'Generating a draft sends this ticket’s synthetic evidence to OpenAI.'}</p>
       <button type="button" class="secondary" id="generate-draft">${mock ? 'Generate mock draft' : 'Generate LLM draft'}</button>`
    : '';
  return `
    <section class="section draft" id="draft-panel">
      <h3 id="draft-title" tabindex="-1">Ticket draft <span class="count">${draftLabel}</span></h3>
      ${draftContent}
      ${draftButton}
      ${!draft && ticket.status !== 'pending' ? '<p>The reviewer used the rule-based ticket.</p>' : ''}
      <p id="draft-feedback" role="status"></p>
    </section>
  `;
}

function currentQueueView() {
  return { priority: priority.value, status: status.value, channel: channel.value, sort: sort.value };
}

function applyQueueView(view) {
  priority.value = view.priority;
  status.value = view.status;
  channel.value = view.channel;
  sort.value = view.sort;
}

function syncQueueUrl() {
  const nextSearch = buildQueueViewSearch(location.search, currentQueueView());
  if (nextSearch !== location.search) {
    history.replaceState(null, '', location.pathname + nextSearch + location.hash);
  }
}

function resetFilters() {
  search.value = '';
  for (const control of [priority, status, channel]) control.value = 'all';
  sort.value = 'default';
  syncQueueUrl();
}

applyQueueView(parseQueueView(location.search));

function confirmNoteDiscardIfNeeded(nextId) {
  const note = byId('review-note')?.value ?? '';
  if (!shouldConfirmNoteDiscard(note, selectedId, nextId)) return true;
  return confirm('Leave this ticket and discard the unsaved review reason?');
}

function wouldSelectionChange() {
  const visible = getVisibleTickets();
  const next = visible.find(ticket => ticket.id === selectedId) ?? visible[0];
  return next?.id;
}

const sortLabels = {
  default: 'default order',
  priority: 'highest priority first',
  oldest: 'oldest first',
  newest: 'newest first',
};

search.addEventListener('input', () => renderQueue());
for (const control of [priority, status, channel, sort]) {
  control.addEventListener('change', () => {
    const previousId = selectedId;
    const nextId = wouldSelectionChange();
    if (!confirmNoteDiscardIfNeeded(nextId)) {
      applyQueueView(parseQueueView(location.search));
      return;
    }
    syncQueueUrl();
    renderQueue();
    if (control === sort) {
      announce(`Sorted by ${sortLabels[sort.value] ?? 'default order'}.`);
    } else if (selectedId !== previousId && selectedId) {
      const title = snapshot.tickets.find(ticket => ticket.id === selectedId)?.ticketId;
      if (title) announce(`Showing ${title}.`);
    }
  });
}
function clearQueueView() {
  const previousView = currentQueueView();
  const previousSearch = search.value;
  search.value = '';
  for (const control of [priority, status, channel]) control.value = 'all';
  sort.value = 'default';
  const nextId = wouldSelectionChange();
  if (!confirmNoteDiscardIfNeeded(nextId)) {
    search.value = previousSearch;
    applyQueueView(previousView);
    return;
  }
  syncQueueUrl();
  renderQueue();
  announce('Search and filters cleared.');
  search.focus();
}

clearFilters.addEventListener('click', clearQueueView);

refreshQueue.addEventListener('click', async () => {
  const previousId = selectedId;
  const note = byId('review-note')?.value ?? '';
  setLocked(true);
  try {
    snapshot = await request('/api/triage');
    render();
    if (note && selectedId === previousId && byId('review-note')) {
      byId('review-note').value = note;
    }
    announce('Queue refreshed.');
  } catch (error) {
    announce(error.message, true);
  } finally {
    setLocked(false);
    if (refreshQueue.isConnected) refreshQueue.focus();
  }
});

function openTicket(id, announceMove = false) {
  if (!confirmNoteDiscardIfNeeded(id)) return false;
  selectedId = id;
  if (announceMove) {
    const ticket = snapshot.tickets.find(item => item.id === id);
    announce(ticket ? `Opened pending ticket ${ticket.ticketId}.` : '');
  } else {
    announce();
  }
  renderQueue(true);
  byId('incident-title')?.focus({ preventScroll: true });
  if (matchMedia('(max-width: 760px)').matches) detail.scrollIntoView({ block: 'start' });
  return true;
}

list.addEventListener('click', event => {
  if (event.target.closest('[data-action="clear-queue-view"]')) {
    clearQueueView();
    return;
  }
  const button = event.target.closest('[data-id]');
  if (button && button.dataset.id !== selectedId) openTicket(button.dataset.id);
});

list.addEventListener('keydown', event => {
  const current = event.target.closest('[data-id]');
  if (!current || event.altKey || event.ctrlKey || event.metaKey) return;
  const buttons = [...list.querySelectorAll('button[data-id]')];
  const index = buttons.indexOf(current);
  if (index === -1 || !buttons.length) return;
  let targetIndex = null;
  if (event.key === 'ArrowDown') targetIndex = (index + 1) % buttons.length;
  else if (event.key === 'ArrowUp') targetIndex = (index - 1 + buttons.length) % buttons.length;
  else if (event.key === 'Home') targetIndex = 0;
  else if (event.key === 'End') targetIndex = buttons.length - 1;
  if (targetIndex === null) return;
  event.preventDefault();
  buttons[targetIndex].focus();
});

nextPending.addEventListener('click', () => {
  const ticket = nextPendingTicket(getVisibleTickets(), selectedId);
  if (!ticket) return;
  openTicket(ticket.id, true);
});

function setLocked(locked) {
  for (const button of document.querySelectorAll('button')) button.disabled = locked;
  if (!locked && snapshot) nextPending.disabled = !nextPendingTicket(getVisibleTickets(), selectedId);
  for (const control of [search, priority, status, channel, sort]) control.disabled = locked;
  const note = byId('review-note');
  if (note) note.readOnly = locked;
}

function post(path, body = {}) {
  return request(path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
}

const historyDialog = byId('history-dialog');
const historyFilters = byId('history-filters');
const historyRecords = byId('history-records');
const historyExport = byId('export-history');
const historyFeedback = byId('history-feedback');
let historyRequest = 0;

function clearHistoryResults() {
  historyExport.hidden = true;
  byId('pdf-description').hidden = true;
  historyRecords.replaceChildren();
}

function renderHistory(rows) {
  historyExport.hidden = !rows.length;
  byId('pdf-description').hidden = !rows.length;
  historyRecords.innerHTML = rows.length ? `
    <ul class="history-list">${rows.map(event => `
      <li>
        <div><span class="ticket-code">${escape(event.ticketId)}</span>
          <span class="review-status ${event.decision === 'approve' ? 'approved' : 'rejected'}">${event.decision === 'approve' ? 'Approved' : 'Rejected'}</span></div>
        <strong>${escape(event.title)}</strong>
        <p>${escape(new Date(event.at).toISOString().replace('T', ' ').replace('Z', ' UTC'))}${event.draft ? ' · ' + (event.draft.mode === 'mock' ? 'Mock draft' : 'LLM-assisted draft') : ''}</p>
        <p class="note"><strong>Reason</strong> ${escape(event.note || 'No reason recorded.')}</p>
        <a class="secondary report-link" href="/api/reviews/${escape(event.receiptId)}/receipt.pdf" download
          aria-label="Download decision receipt PDF for ${escape(event.ticketId)}, receipt ${escape(event.receiptId)}">Decision receipt (PDF)</a>
      </li>`).join('')}</ul>`
    : '<p class="history-empty">No decisions match these filters.</p>';
}

async function loadHistory() {
  const requestId = ++historyRequest;
  const fields = new FormData(historyFilters);
  const from = fields.get('from');
  const to = fields.get('to');
  clearHistoryResults();
  if (from && to && from > to) {
    historyFeedback.textContent = 'The start date must be on or before the end date.';
    historyRecords.setAttribute('aria-busy', 'false');
    return;
  }
  const query = new URLSearchParams();
  for (const key of ['decision', 'from', 'to']) {
    if (fields.get(key)) query.set(key, fields.get(key));
  }
  const suffix = query.size ? '?' + query.toString() : '';
  historyFeedback.textContent = 'Loading review history…';
  historyRecords.setAttribute('aria-busy', 'true');
  try {
    const { reviews } = await request('/api/reviews' + suffix);
    if (requestId !== historyRequest) return;
    renderHistory(reviews);
    historyExport.href = '/api/reviews/export.pdf' + suffix;
    historyFeedback.textContent = reviews.length + (reviews.length === 1 ? ' decision' : ' decisions') + ' shown.';
  } catch (error) {
    if (requestId === historyRequest) historyFeedback.textContent = error.message;
  } finally {
    if (requestId === historyRequest) historyRecords.setAttribute('aria-busy', 'false');
  }
}

openHistory.addEventListener('click', () => {
  historyDialog.showModal();
  loadHistory();
});
historyDialog.addEventListener('close', () => {
  historyRequest++;
  clearHistoryResults();
  historyRecords.setAttribute('aria-busy', 'false');
});
historyFilters.addEventListener('submit', event => {
  event.preventDefault();
  loadHistory();
});
byId('clear-history-filters').addEventListener('click', () => {
  historyFilters.reset();
  loadHistory();
});

function syncChannel() {
  const sms = alertForm.elements.channel.value === 'sms';
  byId('subject-field').hidden = sms;
  byId('alert-subject').required = !sms;
  byId('alert-subject').disabled = sms;
  byId('sender-label').textContent = sms ? 'Sender number or name' : 'Sender email';
  byId('alert-sender').placeholder = sms ? '+1 555 0100 or Delivery Service' : 'billing@example.com';
}

alertForm.addEventListener('change', event => {
  if (event.target.name === 'channel') syncChannel();
});
byId('load-example').addEventListener('click', () => {
  const sms = alertForm.elements.channel.value === 'sms';
  const fields = alertForm.elements;
  if ((fields.sender.value || fields.body.value || (!sms && fields.subject.value)) &&
      !confirm('Replace the text you entered with a sample message?')) return;
  fields.sender.value = sms ? 'Parcel Desk' : 'billing@accounts.invalid';
  fields.subject.value = sms ? '' : 'Account verification reminder';
  fields.body.value = sms
    ? 'Urgent: click the link to confirm your delivery before your booking expires today.'
    : 'Enter your password immediately to keep your billing account open.';
  fields.body.focus();
});
addAlert.addEventListener('click', () => {
  byId('alert-feedback').hidden = true;
  alertDialog.showModal();
  byId('alert-sender').focus();
});
byId('close-alert').addEventListener('click', () => alertDialog.close());

alertForm.addEventListener('submit', async event => {
  event.preventDefault();
  const feedback = byId('alert-feedback');
  feedback.hidden = true;
  setLocked(true);
  try {
    snapshot = await post('/api/alerts', Object.fromEntries(new FormData(alertForm)));
    selectedId = snapshot.selectedId;
    resetFilters();
    alertForm.reset();
    syncChannel();
    alertDialog.close();
    render();
    announce('Message analyzed. A review ticket is ready.');
    byId('incident-title').focus();
  } catch (error) {
    feedback.textContent = error.message;
    feedback.hidden = false;
  } finally {
    setLocked(false);
    syncChannel();
  }
});

signout.addEventListener('click', async () => {
  setLocked(true);
  try {
    await post('/api/auth/logout');
    location.replace('/login');
  } catch (error) {
    announce(error.message, true);
    setLocked(false);
  }
});

detail.addEventListener('click', async event => {
  if (event.target.id !== 'generate-draft') return;
  const button = event.target;
  const feedback = byId('draft-feedback');
  setLocked(true);
  feedback.classList.remove('error');
  feedback.textContent = 'Generating a draft from the alert evidence…';
  try {
    snapshot = await post('/api/tickets/' + selectedId + '/draft');
    const ticket = snapshot.tickets.find(item => item.id === selectedId);
    byId('draft-panel').outerHTML = draftSection(ticket);
    byId('draft-title').focus({ preventScroll: true });
  } catch (error) {
    feedback.textContent = error.message;
    feedback.classList.add('error');
  } finally {
    setLocked(false);
    if (button.isConnected) button.focus();
  }
});

detail.addEventListener('submit', async event => {
  event.preventDefault();
  if (!event.submitter) return;
  const note = new FormData(event.target).get('note');
  const decision = event.submitter.value;
  const draftId = snapshot.tickets.find(ticket => ticket.id === selectedId).draft?.id ?? null;
  setLocked(true);
  try {
    snapshot = await post('/api/tickets/' + selectedId + '/review', { decision, note, draftId });
    const reviewed = snapshot.tickets.find(ticket => ticket.id === selectedId);
    if (status.value !== 'all' && status.value !== 'reviewed' && status.value !== reviewed?.status) {
      status.value = 'all';
      syncQueueUrl();
    }
    render();
    announce(decision === 'approve' ? 'Ticket approved.' : 'Ticket rejected.');
    detail.querySelector('.decision')?.focus({ preventScroll: true });
  } catch (error) {
    if (error.status === 409) {
      try {
        snapshot = await request('/api/triage');
        const current = snapshot.tickets.find(ticket => ticket.id === selectedId);
        if (current && current.status !== 'pending' &&
            status.value !== 'all' && status.value !== 'reviewed' && status.value !== current.status) {
          status.value = 'all';
          syncQueueUrl();
        }
        render();
        if (current?.status === 'pending' && byId('review-note')) byId('review-note').value = note;
        announce('Ticket changed in another tab. Review the latest draft and choose again.', true);
      } catch (refreshError) {
        announce(refreshError.message, true);
      }
    } else {
      announce(error.message, true);
    }
  } finally {
    setLocked(false);
  }
});

reset.addEventListener('click', async () => {
  if (snapshot.tickets.some(ticket => !ticket.custom && (ticket.draft || ticket.review)) &&
      !confirm('Reset the sample tickets for another demo? Previous decisions will stay in Review history.')) return;
  setLocked(true);
  try {
    snapshot = await post('/api/demo/reset');
    resetFilters();
    selectedId = undefined;
    render();
    announce('Sample alerts reset.');
  } catch (error) {
    announce(error.message, true);
  } finally {
    setLocked(false);
    reset.focus();
  }
});

try {
  snapshot = await request('/api/triage');
  render();
} catch {
  announce('Could not load the incident queue. Refresh the page to retry.', true);
}
