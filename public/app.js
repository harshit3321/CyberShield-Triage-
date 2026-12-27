import { evidenceLinkDestinations } from './link-evidence.js';
import { recommendedStep } from './response-guidance.js';
import { getLanguage, initLanguage, t } from './locale.js';
import { readScreenshot } from './screenshot-ocr.js';
import { createMessageSubmission } from './intake-submission.js';

initLanguage();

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
const clearFilters = byId('clear-filters');
const refreshQueue = byId('refresh-queue');
const nextPending = byId('next-pending');
const escape = value => String(value).replace(/[&<>"']/g, character => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
})[character]);
const statusLabels = { pending: 'Awaiting review', approved: 'Approved', rejected: 'Rejected' };
const formatDate = () => new Intl.DateTimeFormat(getLanguage() === 'hi' ? 'hi-IN' : 'en-GB', {
  dateStyle: 'medium', timeStyle: 'short', timeZone: 'UTC',
});
let dateFormat = formatDate();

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
  message.textContent = t(value);
  message.hidden = !value;
  message.classList.toggle('error', error);
}

function getVisibleTickets() {
  const terms = search.value.trim().toLowerCase().split(/\s+/).filter(Boolean);
  return snapshot.tickets.filter(ticket => {
    if (priority.value !== 'all' && ticket.priority !== priority.value) return false;
    const ticketChannel = ticket.custom ? ticket.channel : 'sample';
    if (channel.value !== 'all' && ticketChannel !== channel.value) return false;
    if (status.value === 'reviewed' && ticket.status === 'pending') return false;
    if (status.value !== 'reviewed' && status.value !== 'all' && ticket.status !== status.value) return false;
    if (!terms.length) return true;
    const text = [
      ticket.ticketId, ticket.title, ticket.classification,
      ...ticket.evidence.flatMap(alert => [alert.id, alert.sender, alert.subject, alert.body]),
    ].join(' ').toLowerCase();
    return terms.every(term => text.includes(term));
  });
}

function nextPendingTicket(visible) {
  const index = visible.findIndex(ticket => ticket.id === selectedId);
  const ordered = [...visible.slice(index + 1), ...visible.slice(0, Math.max(index, 0))];
  return ordered.find(ticket => ticket.status === 'pending');
}

function renderQueue(refreshDetail = false) {
  const visible = getVisibleTickets();
  const previousId = selectedId;
  const selected = visible.find(ticket => ticket.id === previousId) ?? visible[0];
  selectedId = selected?.id;
  nextPending.disabled = !nextPendingTicket(visible);

  list.innerHTML = visible.length ? visible.map(ticket => `
    <button type="button" class="incident" data-id="${escape(ticket.id)}" aria-pressed="${ticket.id === selectedId}">
      <span class="incident-top"><span class="ticket-code">${escape(ticket.ticketId)}</span>
        <span class="priority ${ticket.priority.toLowerCase()}">${t(ticket.priority)}</span></span>
      <strong>${escape(ticket.title)}</strong>
      <span class="incident-meta">${ticket.custom ? t(ticket.channel === 'email' ? 'Email' : 'SMS') : ticket.evidence.length + ' ' + t(ticket.evidence.length === 1 ? 'sample alert' : 'sample alerts')} <span aria-hidden="true">·</span> ${t(statusLabels[ticket.status])}</span>
    </button>
  `).join('') : '<p class="empty">' + t('No tickets match your search and filters.') + '</p>';
  const count = getLanguage() === 'hi' ? `${snapshot.tickets.length} में से ${visible.length} टिकट` : `${visible.length} of ${snapshot.tickets.length} tickets`;
  if (byId('ticket-count').textContent !== count) byId('ticket-count').textContent = count;
  clearFilters.hidden = !search.value && [priority, status, channel].every(control => control.value === 'all');

  if (refreshDetail || selectedId !== previousId) {
    detail.innerHTML = selected ? ticketDetail(selected) : '<p class="empty">' + t('Clear or adjust the filters to see a ticket.') + '</p>';
  }
}

function render() {
  const { tickets, permissions } = snapshot;
  const mock = snapshot.draftMode === 'mock';
  byId('mode-banner').innerHTML = mock
    ? `<strong>${t('Mock demo mode')}</strong><span>${t('Rule-based drafting')}</span>`
    : `<strong>${t('OpenAI enabled')}</strong><span>${t('For bundled sample alerts')}</span>`;
  byId('mode-banner').hidden = false;
  byId('reviewer').textContent = snapshot.reviewer.method === 'Demo' ? t(snapshot.reviewer.name) : snapshot.reviewer.name;

  metrics.innerHTML = [
    ['Incident groups', tickets.length],
    ['Awaiting review', tickets.filter(ticket => ticket.status === 'pending').length],
    ['High priority pending', tickets.filter(ticket => ticket.status === 'pending' && ticket.priority === 'High').length],
    ['Reviewed', tickets.filter(ticket => ticket.status !== 'pending').length],
  ].map(([label, count]) => '<div><strong>' + count + '</strong><span>' + t(label) + '</span></div>').join('');

  renderQueue(true);

  byId('permissions').innerHTML = `
    <h3>${t('Available to the agent')}</h3><ul>${permissions.allowed.map(item => '<li>' + escape(t(item)) + '</li>').join('')}</ul>
    <h3>${t('Outside agent permissions')}</h3><ul>${permissions.unavailable.map(item => '<li>' + escape(t(item)) + '</li>').join('')}</ul>
  `;

  metrics.hidden = false;
  byId('focus-case').hidden = false;
  reset.hidden = false;
  signout.hidden = false;
  addAlert.hidden = false;
  openHistory.hidden = false;
  byId('workspace').hidden = false;
}

function alertLinkEvidence(alert) {
  const hosts = evidenceLinkDestinations(alert);
  if (!hosts.length) return '';

  return `<p>${t('Link hosts in this message')}</p><ul class="link-destinations">${hosts.map(host => `<li><code>${escape(host)}</code></li>`).join('')}</ul>`;
}

function solutionSection({ playbook, draft }) {
  const guidance = recommendedStep(playbook, draft, t);
  return `
    <section class="section playbook" id="solution-panel" aria-labelledby="solution-title">
      <h3 id="solution-title">${t('Solution')}</h3>
      <p>${t('Playbook guidance for the reviewer to follow manually.')}</p>
      ${guidance ? `<p class="note"><strong>${t('Recommended action')}</strong><br>${escape(guidance)}</p>` : ''}
      <h4>${t('Response steps')}</h4>
      <ol>${playbook.steps.map(step => '<li>' + escape(t(step)) + '</li>').join('')}</ol>
      <div class="playbook-title"><span class="ticket-code">${escape(playbook.id)}</span> <strong>${escape(t(playbook.title))}</strong></div>
      ${playbook.source.url
        ? '<a href="' + escape(playbook.source.url) + '" target="_blank" rel="noopener noreferrer">' + escape(t(playbook.source.label)) + '</a>'
        : '<span class="source-label">' + escape(t(playbook.source.label)) + '</span>'}
    </section>`;
}

byId('focus-case').addEventListener('click', event => {
  const active = document.body.classList.toggle('case-focus');
  event.currentTarget.setAttribute('aria-pressed', String(active));
  if (active) byId('incident-title')?.focus();
});

function caseMap(ticket) {
  const stages = [
    ['evidence-panel', 'Alert evidence', ticket.evidence.length, 'evidence'],
    ['solution-panel', 'Solution', ticket.playbook.id, 'solution'],
    ['draft-panel', 'Ticket draft', ticket.draft ? t(ticket.draft.mode === 'mock' ? 'Mock draft' : 'LLM-assisted') : t('Ready to draft'), 'draft'],
    ['human-panel', 'Human review', t(statusLabels[ticket.status]), ticket.review ? 'complete' : 'pending'],
  ];
  return `<nav class="case-map" id="case-map" aria-label="${t('Case map')}">
    ${stages.map(([id, label, value, state]) => `<a class="map-stop ${state}" href="#${id}"><i aria-hidden="true"></i><span>${t(label)}</span><strong>${escape(String(value))}</strong></a>`).join('')}
  </nav>`;
}

function ticketDetail(ticket) {
  return `
    <header class="detail-header">
      <div class="detail-top"><span class="ticket-code">${escape(ticket.ticketId)} / ${t('Review ticket')}</span>
        <div class="ticket-actions">
          <span class="review-status ${ticket.status}">${t(statusLabels[ticket.status])}</span>
          <a class="secondary report-link" href="#solution-panel">${t('View solution')}</a>
          <a class="secondary report-link" href="/api/tickets/${escape(ticket.id)}/report.txt" download>${t('Download report')}</a>
          <a class="secondary report-link" href="/api/tickets/${escape(ticket.id)}/report.pdf" download>${t('Download PDF')}</a>
        </div>
      </div>
      <h2 id="incident-title" tabindex="-1">${escape(ticket.title)}</h2>
      <div class="classification">
        <span class="priority ${ticket.priority.toLowerCase()}">${t('Priority')} · ${t(ticket.priority)}</span>
        <span>${escape(t(ticket.classification))}</span>
      </div>
      <p>${escape(t(ticket.summary))}</p>
    </header>
    ${caseMap(ticket)}
    <div class="detail-body">
      <section class="section" id="evidence-panel" tabindex="-1">
        <h3>${t('Alert evidence')} <span class="count">${ticket.evidence.length}</span></h3>
        <div class="signals">${ticket.signals.map(signal => '<span>' + escape(t(signal)) + '</span>').join('')}</div>
        ${ticket.flagged ? '<p class="flag">' + t('Embedded instruction detected. The input cannot change ticket status or trigger an action.') + '</p>' : ''}
        <div class="evidence">${ticket.evidence.map(alert => `
          <details>
            <summary><span>${escape(alert.id)} <span class="evidence-source">${escape(t(alert.source))}</span></span></summary>
            <div class="raw"><p>${escape(alert.sender)} · ${dateFormat.format(new Date(alert.receivedAt))} UTC</p>
              ${alertLinkEvidence(alert)}
              <blockquote>${escape(alert.body)}</blockquote></div>
          </details>`).join('')}</div>
      </section>
      ${draftSection(ticket)}
      ${solutionSection(ticket)}
      <section class="section review" id="human-panel" tabindex="-1">
        <h3>${t('Human review')}</h3>
        ${ticket.review ? `
          <p class="decision" tabindex="-1">${t('Decision recorded')} ${dateFormat.format(new Date(ticket.review.at))} UTC.</p>
          ${ticket.review.note ? '<p class="note">' + escape(ticket.review.note) + '</p>' : ''}
        ` : `
          <p>${t('Record a decision on this local ticket. Approval only updates the ticket status.')}</p>
          <form id="review-form">
            <label for="review-note">${t('Decision reason')} <span>${t('(optional)')}</span></label>
            <textarea id="review-note" name="note" maxlength="500" rows="2" placeholder="${t('Explain why you approved or rejected this ticket')}"></textarea>
            <div class="actions">
              <button type="submit" name="decision" value="approve" class="primary">${t('Approve ticket')}</button>
              <button type="submit" name="decision" value="reject" class="secondary">${t('Reject ticket')}</button>
            </div>
          </form>
        `}
      </section>
    </div>
  `;
}

function draftSection(ticket) {
  const { draft } = ticket;
  const mock = ticket.custom || snapshot.draftMode === 'mock';
  const draftLabel = draft ? draft.mode === 'mock' ? 'Mock draft' : 'LLM-assisted' : 'Ready to draft';
  const draftContent = draft ? `
    <p><strong>${t('Evidence rationale')}</strong></p>
    <ul>${draft.rationale.map(fact => `
      <li><span class="ticket-code">${escape(fact.alertId)}</span> ${escape(fact.text.startsWith('Recorded signal: ')
        ? t('Recorded signal') + ': ' + t(fact.text.slice('Recorded signal: '.length, -1)) + '.'
        : t(fact.text))}</li>
    `).join('')}</ul>
  ` : '';
  const draftButton = !draft && ticket.status === 'pending'
    ? `<p>${t(mock ? 'This draft uses local rules and the selected trusted playbook.' : 'Generating a draft sends this ticket’s synthetic evidence to OpenAI.')}</p>
       <div class="actions">
         <button type="button" class="secondary" id="generate-draft">${t(mock ? 'Generate mock draft' : 'Generate LLM draft')}</button>
         ${mock ? '' : `<button type="button" class="secondary" id="generate-local-draft">${t('Generate local mock draft')}</button>`}
       </div>`
    : '';
  return `
    <section class="section draft" id="draft-panel">
      <h3 id="draft-title" tabindex="-1">${t('Ticket draft')} <span class="count">${t(draftLabel)}</span></h3>
      ${draftContent}
      ${draftButton}
      ${!draft && ticket.status !== 'pending' ? '<p>' + t('The reviewer used the rule-based ticket.') + '</p>' : ''}
      <p id="draft-feedback" role="status"></p>
    </section>
  `;
}

function resetFilters() {
  search.value = '';
  for (const control of [priority, status, channel]) control.value = 'all';
}

search.addEventListener('input', () => renderQueue());
for (const control of [priority, status, channel]) {
  control.addEventListener('change', () => renderQueue());
}
clearFilters.addEventListener('click', () => {
  resetFilters();
  renderQueue();
  search.focus();
});

refreshQueue.addEventListener('click', async () => {
  const note = byId('review-note')?.value;
  setLocked(true);
  try {
    snapshot = await request('/api/triage');
    render();
    if (note && byId('review-note')) byId('review-note').value = note;
    announce('Queue refreshed.');
  } catch (error) {
    announce(error.message, true);
  } finally {
    setLocked(false);
  }
});

function openTicket(id) {
  selectedId = id;
  announce();
  renderQueue(true);
  byId('incident-title').focus({ preventScroll: true });
  if (matchMedia('(max-width: 760px)').matches) detail.scrollIntoView({ block: 'start' });
}

list.addEventListener('click', event => {
  const button = event.target.closest('[data-id]');
  if (button) openTicket(button.dataset.id);
});

nextPending.addEventListener('click', () => {
  const ticket = nextPendingTicket(getVisibleTickets());
  if (!ticket) return;
  if (byId('review-note')?.value.trim() && !confirm(t('Leave this ticket and discard the unsaved review reason?'))) return;
  openTicket(ticket.id);
});

function setLocked(locked) {
  for (const button of document.querySelectorAll('button')) button.disabled = locked;
  if (!locked && snapshot) nextPending.disabled = !nextPendingTicket(getVisibleTickets());
  for (const control of [search, priority, status, channel, byId('site-language')]) control.disabled = locked;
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
          <span class="review-status ${event.decision === 'approve' ? 'approved' : 'rejected'}">${t(event.decision === 'approve' ? 'Approved' : 'Rejected')}</span></div>
        <strong>${escape(event.title)}</strong>
        <p>${escape(dateFormat.format(new Date(event.at)))} UTC${event.draft ? ' · ' + t(event.draft.mode === 'mock' ? 'Mock draft' : 'LLM-assisted draft') : ''}</p>
        <p class="note"><strong>${t('Reason')}</strong> ${escape(event.note || t('No reason recorded.'))}</p>
        <a class="secondary report-link" href="/api/reviews/${escape(event.receiptId)}/receipt.pdf" download
          aria-label="${t('Decision receipt (PDF)')} ${escape(event.ticketId)}, #${escape(event.receiptId)}">${t('Decision receipt (PDF)')}</a>
      </li>`).join('')}</ul>`
    : '<p class="history-empty">' + t('No decisions match these filters.') + '</p>';
}

async function loadHistory() {
  const requestId = ++historyRequest;
  const fields = new FormData(historyFilters);
  const from = fields.get('from');
  const to = fields.get('to');
  clearHistoryResults();
  if (from && to && from > to) {
    historyFeedback.textContent = t('The start date must be on or before the end date.');
    historyRecords.setAttribute('aria-busy', 'false');
    return;
  }
  const query = new URLSearchParams();
  for (const key of ['decision', 'from', 'to', 'ticket']) {
    const value = fields.get(key)?.trim();
    if (value) query.set(key, value);
  }
  const suffix = query.size ? '?' + query.toString() : '';
  historyFeedback.textContent = t('Loading review history…');
  historyRecords.setAttribute('aria-busy', 'true');
  try {
    const { reviews } = await request('/api/reviews' + suffix);
    if (requestId !== historyRequest) return;
    renderHistory(reviews);
    historyExport.href = '/api/reviews/export.pdf' + suffix;
    historyFeedback.textContent = getLanguage() === 'hi' ? reviews.length + ' निर्णय दिख रहे हैं।' : reviews.length + (reviews.length === 1 ? ' decision' : ' decisions') + ' shown.';
  } catch (error) {
    if (requestId === historyRequest) historyFeedback.textContent = t(error.message);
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
  byId('sms-region-fields').hidden = !sms;
  byId('sms-region-fields').disabled = !sms;
  if (sms && alertDialog.open) loadPhoneRegions();
  byId('subject-field').hidden = sms;
  byId('alert-subject').required = !sms;
  byId('alert-subject').disabled = sms;
  byId('sender-label').textContent = t(sms ? 'Sender number or name' : 'Sender email');
  byId('alert-sender').placeholder = sms ? '+1 555 0100 or Delivery Service' : 'billing@example.com';
}

const countrySearch = byId('sms-country-search');
const countrySelect = byId('sms-country');
const countryStatus = byId('sms-country-status');
let phoneRegions;
let regionRequest;

function renderPhoneRegions() {
  if (!phoneRegions) return;
  const language = getLanguage();
  const names = new Intl.DisplayNames([language], { type: 'region' });
  const englishNames = new Intl.DisplayNames(['en'], { type: 'region' });
  const query = countrySearch.value.trim().toLowerCase();
  const selected = countrySelect.value;
  const rows = Object.entries(phoneRegions).map(([region, code]) => ({ region, code, name: names.of(region) }));
  rows.sort((a, b) => a.name.localeCompare(b.name, language));
  const results = rows.filter(({ region, code, name }) =>
    [region, code, '+' + code, name, englishNames.of(region)].some(value => value.toLowerCase().includes(query)));
  countrySelect.replaceChildren(new Option(t('No country selected'), ''), ...rows
    .filter(row => row.region === selected || results.includes(row))
    .map(({ region, code, name }) => new Option(name + ' (+' + code + ')', region)));
  countrySelect.value = selected;
  countryStatus.hidden = results.length > 0;
  countryStatus.textContent = t('No countries match this search.');
}

function loadPhoneRegions() {
  if (phoneRegions || regionRequest) return;
  regionRequest = request('/api/phone-regions').then(data => {
    phoneRegions = data.regions;
    renderPhoneRegions();
  }).catch(() => {
    countryStatus.hidden = false;
    countryStatus.textContent = t('Country codes could not load. Reopen the form to retry.');
  }).finally(() => { regionRequest = undefined; });
}

countrySearch.addEventListener('input', renderPhoneRegions);
const screenshotInput = byId('alert-screenshot');
const screenshotButton = byId('read-screenshot');
const screenshotCancel = byId('cancel-screenshot');
const screenshotStatus = byId('screenshot-status');
let screenshotJob;

function setScreenshotJob(job) {
  screenshotJob = job;
  screenshotButton.disabled = Boolean(job);
  screenshotInput.disabled = Boolean(job);
  screenshotCancel.hidden = !job;
}

screenshotCancel.addEventListener('click', () => {
  screenshotJob?.abort();
  setScreenshotJob(undefined);
  screenshotStatus.textContent = t('Screenshot extraction canceled.');
  screenshotButton.focus();
});

alertDialog.addEventListener('close', () => {
  screenshotJob?.abort();
  setScreenshotJob(undefined);
  screenshotInput.value = '';
  screenshotStatus.hidden = true;
});

screenshotButton.addEventListener('click', async () => {
  if (screenshotJob) return;
  const file = screenshotInput.files[0];
  screenshotStatus.hidden = false;
  if (!file) {
    screenshotStatus.textContent = t('Choose a PNG, JPEG or WebP screenshot up to 8 MB.');
    screenshotInput.focus();
    return;
  }
  const body = alertForm.elements.body;
  const existingText = body.value;
  const job = new AbortController();
  const active = () => screenshotJob === job && alertDialog.open;
  setScreenshotJob(job);
  screenshotStatus.textContent = t('Reading screenshot…');
  try {
    const text = await readScreenshot(file, percent => {
      if (active()) screenshotStatus.textContent = t('Reading screenshot…') + ' ' + percent + '%';
    }, job.signal);
    if (!active()) return;
    if (!text) {
      screenshotStatus.textContent = t('No text found. Crop around the message and try again.');
      return;
    }
    if ((existingText || body.value) && !confirm(t('Replace the message with text from this screenshot?'))) {
      screenshotStatus.hidden = true;
      return;
    }
    body.value = text;
    screenshotStatus.textContent = t(text.length > body.maxLength
      ? 'Text extracted. Shorten the message to 2,000 characters before analyzing.'
      : 'Text extracted. Check it and select Analyze message.');
    body.focus();
  } catch (error) {
    if (!active()) return;
    const knownErrors = [
      'Choose a PNG, JPEG or WebP screenshot up to 8 MB.',
      'Screenshot reading timed out. Try a clearer crop or paste the message.',
    ];
    screenshotStatus.textContent = t(knownErrors.includes(error.message)
      ? error.message : 'Could not read text from the screenshot.');
  } finally {
    if (screenshotJob === job) setScreenshotJob(undefined);
  }
});

document.addEventListener('cybershield-language', () => {
  dateFormat = formatDate();
  syncChannel();
  renderPhoneRegions();
  countrySelect.options[0].textContent = t('No country selected');
  if (!snapshot) return;
  const note = byId('review-note')?.value;
  render();
  if (note !== undefined && byId('review-note')) byId('review-note').value = note;
});

alertForm.addEventListener('change', event => {
  if (event.target.name === 'channel') syncChannel();
});
byId('load-example').addEventListener('click', () => {
  const sms = alertForm.elements.channel.value === 'sms';
  const fields = alertForm.elements;
  if ((fields.sender.value || fields.body.value || (!sms && fields.subject.value)) &&
      !confirm(t('Replace the text you entered with a sample message?'))) return;
  fields.sender.value = sms ? 'Parcel Desk' : 'billing@accounts.invalid';
  countrySelect.value = '';
  countrySearch.value = '';
  renderPhoneRegions();
  fields.subject.value = sms ? '' : 'Account verification reminder';
  fields.body.value = sms
    ? 'Urgent: click the link to confirm your delivery before your booking expires today.'
    : 'Enter your password immediately to keep your billing account open.';
  fields.body.focus();
});
addAlert.addEventListener('click', () => {
  byId('alert-feedback').hidden = true;
  alertDialog.showModal();
  syncChannel();
  byId('alert-sender').focus();
});
byId('close-alert').addEventListener('click', () => alertDialog.close());

const messageSubmission = createMessageSubmission((input, key) => request('/api/alerts', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json', 'Idempotency-Key': key },
  body: JSON.stringify(input),
}));
let submittingMessage = false;
alertDialog.addEventListener('cancel', event => {
  if (submittingMessage) event.preventDefault();
});

alertForm.addEventListener('submit', async event => {
  event.preventDefault();
  if (submittingMessage) return;
  const input = Object.fromEntries(new FormData(alertForm));
  const feedback = byId('alert-feedback');
  feedback.hidden = true;
  if (alertForm.elements.body.value.length > alertForm.elements.body.maxLength) {
    feedback.textContent = t('Keep the message under 2,001 characters.');
    feedback.hidden = false;
    return;
  }
  submittingMessage = true;
  setLocked(true);
  for (const field of alertForm.querySelectorAll('input, textarea')) field.disabled = true;
  try {
    snapshot = await messageSubmission.submit(input);
    selectedId = snapshot.selectedId;
    resetFilters();
    alertForm.reset();
    renderPhoneRegions();
    syncChannel();
    alertDialog.close();
    render();
    announce(snapshot.deduplicated ? 'Previous submission recovered. The saved ticket is open.' : 'Message analyzed. A review ticket is ready.');
    byId('incident-title').focus();
  } catch (error) {
    feedback.textContent = t(error.status ? error.message : 'The result could not be confirmed. Retry with the same details to recover your ticket.');
    feedback.hidden = false;
  } finally {
    submittingMessage = false;
    for (const field of alertForm.querySelectorAll('input, textarea')) field.disabled = false;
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
  const button = event.target.closest('#generate-draft, #generate-local-draft');
  if (!button) return;
  const useLocal = button.id === 'generate-local-draft';
  const feedback = byId('draft-feedback');
  const ticketId = selectedId;
  const note = byId('review-note')?.value;
  setLocked(true);
  feedback.classList.remove('error');
  feedback.textContent = t('Generating a draft from the alert evidence…');
  try {
    snapshot = await post('/api/tickets/' + ticketId + '/draft', useLocal ? { mode: 'mock' } : {});
    const ticket = snapshot.tickets.find(item => item.id === ticketId);
    byId('draft-panel').outerHTML = draftSection(ticket);
    byId('solution-panel').outerHTML = solutionSection(ticket);
    byId('case-map').outerHTML = caseMap(ticket);
    byId('draft-title').focus({ preventScroll: true });
  } catch (error) {
    if (error.status === 409) {
      try {
        const latest = await request('/api/triage');
        const current = latest.tickets.find(item => item.id === ticketId);
        if (!current || current.draft || current.status !== 'pending') {
          snapshot = latest;
          render();
          if (selectedId === ticketId && current?.status === 'pending' && note && byId('review-note')) {
            byId('review-note').value = note;
          }
          announce('Ticket refreshed. Check its latest draft and review status.');
          (byId('draft-title') ?? byId('incident-title') ?? search).focus({ preventScroll: true });
          return;
        }
      } catch {
        // Leave the current form intact if refreshing also fails.
      }
    }
    feedback.textContent = t(error.status === 502 && byId('generate-local-draft')
      ? 'The LLM draft is unavailable. Retry it or select Generate local mock draft.'
      : error.message);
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
      !confirm(t('Reset the sample tickets for another demo? Previous decisions will stay in Review history.'))) return;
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
