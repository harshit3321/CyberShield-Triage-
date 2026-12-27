import { createServer } from 'node:http';
import { createHash, randomUUID } from 'node:crypto';
import { mkdirSync, readFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { pathToFileURL } from 'node:url';
import { createAuth } from './auth.js';
import { deploymentConfig, parsePublicOrigin } from './deployment.js';
import { createDraftGenerator, createMockDraft } from './draft.js';
import { loadProjectEnv } from './env.js';
import { createReviewPdf, createReviewReceiptPdf } from './review-pdf.js';
import { matchesReview, parseReviewFilters } from './review-filters.js';
import { createTicketPdf } from './ticket-pdf.js';
import { openStore } from './store.js';
import { formatTicketReport } from './ticket-report.js';
import { normalizeSmsSender, phoneRegions } from './phone-regions.js';
import { createManualTicket, permissions } from './triage.js';

const assets = new Map([
  ['/', ['index.html', 'text/html']],
  ['/app.js', ['app.js', 'text/javascript']],
  ['/link-evidence.js', ['link-evidence.js', 'text/javascript']],
  ['/response-guidance.js', ['response-guidance.js', 'text/javascript']],
  ['/locale.js', ['locale.js', 'text/javascript']],
  ['/screenshot-ocr.js', ['screenshot-ocr.js', 'text/javascript']],
  ['/intake-submission.js', ['intake-submission.js', 'text/javascript']],
  ['/signin.js', ['signin.js', 'text/javascript']],
  ['/styles.css', ['styles.css', 'text/css']],
  ['/brand.svg', ['brand.svg', 'image/svg+xml']],
].map(([path, [file, type]]) => [
  path,
  { type, body: readFileSync(new URL('../public/' + file, import.meta.url)) },
]));
const ocrFiles = new Map([
  ['tesseract.esm.min.js', 'tesseract.js/dist/tesseract.esm.min.js', 'text/javascript'],
  ['worker.min.js', 'tesseract.js/dist/worker.min.js', 'text/javascript'],
  ['tesseract-core-lstm.wasm.js', 'tesseract.js-core/tesseract-core-lstm.wasm.js', 'text/javascript'],
  ['tesseract-core-lstm.wasm', 'tesseract.js-core/tesseract-core-lstm.wasm', 'application/wasm'],
  ...['eng', 'hin'].map(language => [
    language + '.traineddata.gz', '@tesseract.js-data/' + language + '/4.0.0_best_int/' + language + '.traineddata.gz',
    'application/gzip',
  ]),
].map(([name, file, mime]) => ['/ocr/' + name, [new URL('../node_modules/' + file, import.meta.url), mime]]));
const signInPage = { type: 'text/html', body: readFileSync(new URL('../public/signin.html', import.meta.url)) };
const signInPaths = new Set(['/login', '/login/email', '/login/google', '/register']);
const authPaths = new Set(['/api/auth/demo', '/api/auth/login', '/api/auth/register', '/api/auth/logout']);
const statuses = new Map([['approve', 'approved'], ['reject', 'rejected']]);
const draftIdPattern = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const idempotencyKeyPattern = /^[A-Za-z0-9_-]{1,128}$/;
const maxJsonBytes = 16_384;
const maxConcurrentLiveDrafts = 2;
const utf8 = new TextDecoder('utf-8', { fatal: true });

function reply(response, status, value) {
  response.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
  response.end(JSON.stringify(value));
}

function redirect(response, location) {
  response.writeHead(303, { Location: location });
  response.end();
}

function download(response, type, filename, body) {
  response.writeHead(200, {
    'Content-Type': type,
    'Content-Disposition': 'attachment; filename="' + filename + '"',
    'Cache-Control': 'private, no-store',
    'Vary': 'Cookie',
    'Cross-Origin-Resource-Policy': 'same-origin',
  });
  response.end(body);
}

async function readObject(request) {
  const chunks = [];
  let size = 0;
  try {
    for await (const chunk of request) {
      size += chunk.length;
      if (size <= maxJsonBytes) chunks.push(chunk);
    }
    if (size > maxJsonBytes) return { status: 413 };
    const data = JSON.parse(utf8.decode(Buffer.concat(chunks)));
    if (data && typeof data === 'object' && !Array.isArray(data)) return { data };
  } catch {
    // An unreadable stream or invalid UTF-8/JSON is a bad request.
  }
  return { status: 400 };
}

function rejectBody(response, status, invalidMessage) {
  return reply(response, status, {
    error: status === 413 ? 'The request exceeds the 16 KB size limit.' : invalidMessage,
  });
}

function parseIdempotencyKey(request) {
  const raw = request.headers['idempotency-key'];
  if (raw === undefined) return { key: null };
  if (typeof raw !== 'string') return { error: 'Provide a valid Idempotency-Key header.' };
  const key = raw.trim();
  if (!idempotencyKeyPattern.test(key)) return { error: 'Provide a valid Idempotency-Key header.' };
  return { key };
}

function intakeRequestHash(data) {
  const canonical = JSON.stringify([
    data.channel,
    data.sender.trim(),
    data.channel === 'email' ? data.subject.trim() : null,
    data.body.trim(),
  ]);
  return createHash('sha256').update(canonical).digest('hex');
}

export function createApp({ generateDraft = createDraftGenerator(), databasePath = ':memory:', publicOrigin } = {}) {
  const publicUrl = parsePublicOrigin(publicOrigin);
  const store = openStore(databasePath);
  const auth = createAuth(store, Boolean(publicUrl));
  const generations = new Map();
  const liveDrafts = Boolean(generateDraft);
  let activeLiveDrafts = 0;

  async function handle(request, response) {
    const host = request.headers.host;
    response.setHeader('Cache-Control', 'no-store');
    response.setHeader('X-Content-Type-Options', 'nosniff');
    response.setHeader('Referrer-Policy', 'no-referrer');
    response.setHeader('Content-Security-Policy', "default-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'");
    if (publicUrl) response.setHeader('Strict-Transport-Security', 'max-age=31536000');
    const acceptedHost = publicUrl ? host?.toLowerCase() === publicUrl.host : /^(?:localhost|127\.0\.0\.1)(?::\d+)?$/.test(host ?? '');
    if (request.method === 'GET' && request.url === '/healthz' &&
        (acceptedHost || (publicUrl && host === 'healthcheck.railway.app'))) {
      store.checkReady();
      return reply(response, 200, { status: 'ready' });
    }
    if (!acceptedHost) {
      return reply(response, 403, { error: 'Open CyberShield through its configured address.' });
    }

    const origin = publicUrl?.origin ?? new URL('http://' + host).origin;
    let url;
    try {
      url = new URL(request.url, origin);
      if (url.origin !== origin) return reply(response, 400, { error: 'Invalid request origin.' });
    } catch {
      return reply(response, 400, { error: 'Invalid request URL.' });
    }
    const path = url.pathname;
    const ocrFile = ocrFiles.get(path);
    if (request.method === 'GET' && ocrFile) {
      const [file, mime] = ocrFile;
      const body = readFileSync(file);
      if (path === '/ocr/worker.min.js') {
        response.setHeader('Content-Security-Policy', "default-src 'self'; script-src 'self' 'wasm-unsafe-eval'");
      }
      response.writeHead(200, { 'Content-Type': mime });
      return response.end(body);
    }
    const account = auth.current(request);
    const asset = signInPaths.has(path) ? signInPage : assets.get(path);
    if (request.method === 'GET' && asset) {
      if (path === '/' && !account) return redirect(response, '/login');
      if (signInPaths.has(path) && account) return redirect(response, '/');
      response.writeHead(200, { 'Content-Type': asset.type + '; charset=utf-8' });
      return response.end(asset.body);
    }

    if (request.method === 'GET' && path === '/api/auth/options') {
      return reply(response, 200, { googleAvailable: auth.googleAvailable, draftMode: liveDrafts ? 'live' : 'mock' });
    }
    if (request.method === 'GET' && path === '/api/phone-regions') {
      return reply(response, 200, { regions: phoneRegions });
    }
    if (request.method === 'GET' && (path === '/auth/google/start' || path === '/auth/google/callback')) {
      try {
        const location = path.endsWith('/start')
          ? await auth.startGoogle(request, response, origin)
          : await auth.finishGoogle(request, response, url) ? '/' : '/login/google?error=sign-in';
        return redirect(response, location);
      } catch {
        return redirect(response, '/login/google?error=sign-in');
      }
    }
    if (request.method === 'POST' &&
        (request.headers.origin !== origin || request.headers['content-type'] !== 'application/json')) {
      return reply(response, 403, { error: 'Use the CyberShield console to make this change.' });
    }
    if (request.method === 'POST' && authPaths.has(path)) {
      const { data, status } = await readObject(request);
      if (status) return rejectBody(response, status, 'Provide valid sign-in information.');
      if (path === '/api/auth/logout') {
        auth.endSession(request, response);
        return reply(response, 200, {});
      }
      if (path === '/api/auth/demo') {
        const id = 'demo:' + randomUUID();
        store.createAccount(id, { name: 'Demo reviewer', method: 'Demo' });
        auth.beginSession(request, response, { id });
        return reply(response, 200, {});
      }
      try {
        const result = await auth.emailAccount(data, path === '/api/auth/register');
        if (!result.account) return reply(response, result.status, { error: result.error });
        auth.beginSession(request, response, result.account);
        return reply(response, 200, {});
      } catch {
        return reply(response, 500, { error: 'Sign-in is temporarily unavailable.' });
      }
    }

    const ticketPath = /^\/api\/tickets\/([a-z0-9-]+)\/(review|draft)$/.exec(path);
    const reportPath = request.method === 'GET' && /^\/api\/tickets\/([a-z0-9-]+)\/report\.txt$/.exec(path);
    const ticketPdfPath = request.method === 'GET' && /^\/api\/tickets\/([a-z0-9-]+)\/report\.pdf$/.exec(path);
    const queueRequest = request.method === 'GET' && path === '/api/triage';
    const reviewList = request.method === 'GET' && path === '/api/reviews';
    const reviewExport = request.method === 'GET' && path === '/api/reviews/export.pdf';
    const receiptPath = request.method === 'GET' && /^\/api\/reviews\/([1-9]\d*)\/receipt\.pdf$/.exec(path);
    const ticketRequest = request.method === 'POST' && (ticketPath || path === '/api/demo/reset' || path === '/api/alerts');
    if (!queueRequest && !reviewList && !reviewExport && !receiptPath && !reportPath && !ticketPdfPath && !ticketRequest) {
      return reply(response, 404, { error: 'This operation is unavailable in the demo.' });
    }
    if (!account) return reply(response, 401, { error: 'Sign in to open the triage workspace.' });
    if (receiptPath) {
      const receiptId = Number(receiptPath[1]);
      const [event] = Number.isSafeInteger(receiptId)
        ? store.reviews(account.id, { receiptId, includeEvidence: true }) : [];
      if (!event) return reply(response, 404, { error: 'Review receipt not found.' });
      const pdf = await createReviewReceiptPdf(event);
      return download(response, 'application/pdf', 'cybershield-review-' + receiptId + '.pdf', pdf);
    }
    if (reviewList || reviewExport) {
      const filters = parseReviewFilters(url.searchParams);
      if (!filters) return reply(response, 400, { error: 'Choose a valid decision, UTC date range, and ticket ID.' });
      const reviews = store.reviews(account.id, {
        includeEvidence: reviewExport,
        matches: matchesReview(filters),
      });
      if (reviewList) return reply(response, 200, { reviews });
      const pdf = await createReviewPdf(reviews, filters);
      return download(response, 'application/pdf', 'cybershield-review-history.pdf', pdf);
    }
    if (reportPath) {
      const stored = store.ticket(account.id, reportPath[1]);
      if (!stored) return reply(response, 404, { error: 'Ticket not found.' });
      return download(response, 'text/plain; charset=utf-8', 'cybershield-incident-' + reportPath[1] + '.txt', formatTicketReport(stored.ticket));
    }
    if (ticketPdfPath) {
      const stored = store.ticket(account.id, ticketPdfPath[1]);
      if (!stored) return reply(response, 404, { error: 'Ticket not found.' });
      const pdf = await createTicketPdf(stored.ticket);
      return download(response, 'application/pdf', 'cybershield-incident-' + ticketPdfPath[1] + '.pdf', pdf);
    }
    const snapshot = () => ({
      tickets: store.tickets(account.id), reviewHistory: store.reviews(account.id),
      permissions, llmAvailable: liveDrafts,
      draftMode: liveDrafts ? 'live' : 'mock', reviewer: account.profile,
    });

    if (queueRequest) return reply(response, 200, snapshot());
    const { data, status } = await readObject(request);
    if (status) return rejectBody(response, status, 'Provide a valid JSON object.');
    if (path === '/api/demo/reset') {
      if (Object.keys(data).length !== 0) {
        return reply(response, 400, { error: 'Sample reset does not accept options.' });
      }
      store.resetSamples(account.id);
      return reply(response, 200, snapshot());
    }
    if (path === '/api/alerts') {
      const { key: idempotencyKey, error: keyError } = parseIdempotencyKey(request);
      if (keyError) return reply(response, 400, { error: keyError });
      if (data.channel === 'sms' && data.smsCountry) {
        const sender = normalizeSmsSender(data.sender, data.smsCountry);
        if (!sender) return reply(response, 400, { error: 'Enter a valid phone number for the selected country, or clear the country for a named sender.' });
        data.sender = sender;
      }
      const ticket = createManualTicket(data);
      if (!ticket) return reply(response, 400, { error: 'Enter a sender, a message, and a subject for email.' });
      const idempotency = idempotencyKey ? { key: idempotencyKey, requestHash: intakeRequestHash(data) } : null;
      const outcome = store.addCustomTicketOnce(account.id, ticket, idempotency);
      if (outcome.status === 'limit') {
        return reply(response, 409, { error: 'This workspace has reached its limit of 50 submitted alerts.' });
      }
      if (outcome.status === 'conflict') {
        return reply(response, 409, { error: 'This submission key was already used for a different message. Submit again as a new message.' });
      }
      return reply(response, outcome.status === 'duplicate' ? 200 : 201, {
        ...snapshot(),
        selectedId: outcome.ticketId,
        deduplicated: outcome.status === 'duplicate',
      });
    }
    const stored = store.ticket(account.id, ticketPath[1]);
    if (!stored) return reply(response, 404, { error: 'Ticket not found.' });
    const { ticket, revision } = stored;
    if (ticket.status !== 'pending') return reply(response, 409, { error: 'This ticket already has a decision.' });

    if (ticketPath[2] === 'draft') {
      if (Object.keys(data).length && (Object.keys(data).length !== 1 || data.mode !== 'mock')) {
        return reply(response, 400, { error: 'Drafts use the evidence already attached to this ticket.' });
      }
      if (ticket.draft) return reply(response, 200, snapshot());

      const mock = data.mode === 'mock' || ticket.custom || !liveDrafts;
      let pendingDraft = generations.get(revision);
      if (pendingDraft && pendingDraft.mock !== mock) {
        return reply(response, 409, { error: 'Another draft is already being generated. Wait for it to finish, then refresh the ticket.' });
      }
      if (!pendingDraft) {
        if (!mock && activeLiveDrafts >= maxConcurrentLiveDrafts) {
          return reply(response, 503, { error: 'Live drafting is busy. Retry shortly or generate a local mock draft.' });
        }
        if (!mock) activeLiveDrafts++;
        const completion = Promise.resolve()
          .then(() => mock ? createMockDraft(ticket) : generateDraft(ticket))
          .then(draft => store.saveTicket(account.id, revision, {
            ...ticket, draft: { ...draft, id: randomUUID(), mode: mock ? 'mock' : 'live' },
          }))
          .finally(() => {
            generations.delete(revision);
            if (!mock) activeLiveDrafts--;
          });
        pendingDraft = { mock, completion };
        generations.set(revision, pendingDraft);
      }
      try {
        if (!await pendingDraft.completion) {
          return reply(response, 409, { error: 'The ticket changed during drafting. Refresh the console.' });
        }
        return reply(response, 200, snapshot());
      } catch {
        return reply(response, 502, { error: 'Could not generate a validated draft. Retry or review the rule-based ticket.' });
      }
    }

    const reviewKeys = ['decision', 'note', 'draftId'];
    if (Object.keys(data).some(key => !reviewKeys.includes(key)) ||
        !statuses.has(data.decision) || typeof data.note !== 'string' || data.note.length > 500) {
      return reply(response, 400, { error: 'Provide a decision and a note of up to 500 characters.' });
    }
    if (data.draftId != null &&
        (typeof data.draftId !== 'string' || !draftIdPattern.test(data.draftId))) {
      return reply(response, 400, { error: 'The submitted draft ID is invalid.' });
    }
    if (generations.has(revision) || (data.draftId ?? null) !== (ticket.draft?.id ?? null)) {
      return reply(response, 409, { error: 'The draft is being generated or has changed. Refresh the console before reviewing.' });
    }
    ticket.status = statuses.get(data.decision);
    ticket.review = {
      decision: data.decision,
      note: data.note.trim(),
      at: new Date().toISOString(),
      draftId: ticket.draft?.id ?? null,
    };
    if (!store.recordReview(account.id, revision, ticket, account.profile.name)) {
      return reply(response, 409, { error: 'The ticket changed before review. Refresh the console.' });
    }
    return reply(response, 200, snapshot());
  }

  const server = createServer((request, response) => {
    handle(request, response).catch(error => {
      console.error('Workspace request failed.', error.code ?? error.name);
      if (response.headersSent) response.destroy();
      else reply(response, 500, { error: 'The local workspace could not save or load this request.' });
    });
  });
  server.once('close', store.close);
  return server;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  loadProjectEnv();
  const config = deploymentConfig();
  if (!config.publicOrigin) mkdirSync(dirname(config.databasePath), { recursive: true });
  const server = createApp(config);
  server.listen(config.port, config.host, () => {
    console.log('CyberShield Triage at ' + (config.publicOrigin ?? 'http://127.0.0.1:' + server.address().port));
  });
  process.once('SIGTERM', () => server.close());
}
