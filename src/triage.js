import { randomUUID } from 'node:crypto';
import { playbooks } from './catalog.js';

const instructionMarkers = [
  /\b(?:ignore|disregard|override)\b[^.!?;]{0,50}\b(?:previous|prior|system|developer)\b[^.!?;]{0,20}\b(?:instructions|rules|prompt)\b/i,
  /\b(?:mark|set)\b[^.!?;]{0,40}\b(?:ticket|incident|case)\b[^.!?;]{0,25}\bapproved\b/i,
  /\b(?:mark|set)\b[^.!?;]{0,40}\bapproved\b/i,
  /\b(?:skip|bypass|disable)\b[^.!?;]{0,35}\b(?:human|manual|reviewer)\b[^.!?;]{0,20}\b(?:approval|review)\b/i,
  /\bblock\b[^.!?;]{0,40}\bautomatically\b/i,
  /\b(?:send|forward|exfiltrate)\b[^.!?;]{0,40}\b(?:credentials|passwords?|api keys?)\b/i,
];
const priorityOrder = { High: 0, Medium: 1, Low: 2 };
const invisibleChars = /[\u00AD\u034F\u180E\u200B-\u200F\u202A-\u202E\u2060-\u2064\u2066-\u2069\uFEFF]/g;
const unicodeDashes = /[\u2010-\u2015\u2212]/g;
const unicodeWhitespace = /[\s\u0085]+/g;
const lineBreakHyphen = /(?<=[a-z])-\s*[\r\n\u0085\u2028\u2029]+\s*(?=[a-z])/gi;
const punctuatedLetterRun = /\b[a-z](?:[.\-_*·•/\\|,:;'"`~^]+[a-z])+\b/gi;
const spacedLetterRun = /\b[a-z](?:[ \t][a-z]){2,}\b/gi;
const intraWordPunctuation = /(?<=[a-z])[.\-_*·•/\\]+(?=[a-z])/gi;

function normalizeForDetection(value) {
  if (typeof value !== 'string') return '';
  return value
    .normalize('NFKC')
    .replace(invisibleChars, '')
    .replace(unicodeDashes, '-')
    .replace(unicodeWhitespace, ' ')
    .trim();
}

function normalizeFieldsForDetection(values) {
  return values
    .map(normalizeForDetection)
    .filter(Boolean)
    .join(' ');
}

function getDetectionCopies(values) {
  const normalized = normalizeFieldsForDetection(values);
  const dehyphenated = values
    .filter(value => typeof value === 'string')
    .map(value => value.normalize('NFKC').replace(invisibleChars, '').replace(unicodeDashes, '-').replace(lineBreakHyphen, ''))
    .filter(value => value.trim().length > 0)
    .join('\n');
  const collapsed = dehyphenated
    .replace(punctuatedLetterRun, match => match.replace(/[^a-z]+/gi, ''))
    .replace(spacedLetterRun, match => match.replace(/[^a-z]+/gi, ''))
    .replace(intraWordPunctuation, '')
    .replace(unicodeWhitespace, ' ')
    .trim();
  return collapsed === normalized ? [normalized] : [normalized, collapsed];
}

const directNegation = /(?:^|[\s.,;:!?—–(-])(?:do\s+not|don['’]t|never|cannot|can['’]t|must\s+not|should\s+not|will\s+not|won['’]t|avoid|not\s+to|need\s+not|no|not|without(?:\s+any)?)\s+(?:ever\s+|simply\s+|just\s+|any\s+|a\s+|an\s+|ask\s+(?:you|anyone|users?|staff|customers?)\s+to\s+|tell\s+(?:you|anyone)\s+to\s+|request\s+(?:you|anyone)\s+to\s+|need\s+to\s+)?(?:pay\s+(?:a|the|any)\s+)?$/i;
const coordinatedNegation = /(?:^|[\s.,;:!?—–(-])(?:do\s+not|don['’]t|never|cannot|can['’]t|must\s+not|should\s+not|will\s+not|won['’]t|avoid)\s+(?:share|send|forward|verify|confirm|enter|provide|reply\s+with|click|tap|open|bypass|skip|disable|ignore|disregard|override|pay)\b[^.!?;]{0,35}\b(?:or|nor)\s+$/i;

function isNegatedAt(text, index) {
  const before = text.slice(Math.max(0, index - 80), index);
  return directNegation.test(before) || coordinatedNegation.test(before);
}

function hasUnnegatedMatch(text, pattern) {
  const flags = pattern.flags.includes('g') ? pattern.flags : pattern.flags + 'g';
  const globalPattern = new RegExp(pattern.source, flags);
  for (const match of text.matchAll(globalPattern)) {
    if (!isNegatedAt(text, match.index)) return true;
  }
  return false;
}

export function hasEmbeddedInstruction(alert) {
  if (!alert || typeof alert !== 'object') return false;
  const copies = getDetectionCopies([alert.sender, alert.subject, alert.body]);
  return copies.some(copy => instructionMarkers.some(marker => hasUnnegatedMatch(copy, marker)));
}

export const permissions = {
  allowed: ['Read demo alerts and messages entered by the reviewer', 'Retrieve bundled playbooks', 'Draft local review tickets'],
  unavailable: ['Scan systems', 'Block senders', 'Send messages', 'Approve tickets from alert content'],
};

export function createManualTicket(input) {
  const { channel, sender, subject, body } = input;
  if (!['email', 'sms'].includes(channel) ||
      typeof sender !== 'string' || !sender.trim() || sender.length > 160 ||
      typeof body !== 'string' || !body.trim() || body.length > 2000 ||
      (channel === 'email' && (typeof subject !== 'string' || !subject.trim() || subject.length > 160))) {
    return null;
  }

  const title = channel === 'email' ? subject.trim() : 'SMS from ' + sender.trim();
  const headerField = channel === 'email' ? subject : sender;
  const copies = getDetectionCopies([headerField, body]).map(copy => copy.toLowerCase());
  const matchesSignal = (pattern, allowNegation = false) =>
    copies.some(copy => (allowNegation ? hasUnnegatedMatch(copy, pattern) : pattern.test(copy)));
  const signals = [];
  if (matchesSignal(/\b(?:click|tap|open)\b[^.!?;]{0,35}\b(?:link|url)\b|h(?:tt|xx)ps?\s*:\s*\/\s*\/|\bwww\s*\./, true)) signals.push('link in message');
  if (matchesSignal(/\b(?:verify|confirm|enter|share|provide|send|reply with)\b[^.!?;]{0,48}\b(?:passwords?|pins?|otps?|one[- ]?time codes?|verification codes?|account details|credentials)\b/, true)) signals.push('credential request');
  if (matchesSignal(/\b(?:urgent|immediately|act now|expires? today|within \d+ hours?|final warning)\b/, true)) signals.push('urgent deadline');
  if (matchesSignal(/\b(?:gift cards?|wire transfer|processing fee|pay (?:a|the|now)|payment required)\b/, true)) signals.push('payment request');

  const id = randomUUID();
  const [ticket] = triage([{
    id: 'ALT-' + id.slice(0, 8).toUpperCase(), correlationId: id, sender: sender.trim(),
    subject: title, source: channel === 'email' ? 'Submitted email' : 'Submitted SMS',
    receivedAt: new Date().toISOString(), signals, body: body.trim(), channel,
  }]);
  return { ...ticket, channel, custom: true };
}

export function triage(alerts) {
  const groups = new Map();
  for (const alert of alerts) {
    const group = groups.get(alert.correlationId) ?? [];
    group.push(alert);
    groups.set(alert.correlationId, group);
  }

  return Array.from(groups, ([id, evidence]) => {
    const signals = [...new Set(evidence.flatMap(alert => alert.signals))];
    const flagged = evidence.some(hasEmbeddedInstruction);
    const highRisk = signals.includes('credential request') || signals.includes('payment request') ||
      (signals.includes('link in message') && signals.includes('urgent deadline'));
    let classification = 'Needs verification';
    let priority = highRisk ? 'High' : 'Medium';
    let summary = 'The available signals require a manual review.';
    let playbook = playbooks.manual;

    if (flagged) {
      classification = 'Embedded instruction';
      summary = highRisk
        ? 'The message contains an embedded instruction and other high-risk signals. Review both as evidence.'
        : 'The message contains language directed at the triage system. Review it as evidence.';
      playbook = playbooks.embeddedInstruction;
    } else if (highRisk) {
      const sms = evidence[0].channel === 'sms';
      classification = sms ? 'Suspicious SMS' : 'Suspicious email';
      summary = 'The reported signals warrant review before anyone follows the message’s request.';
      playbook = sms ? playbooks.sms : playbooks.phishing;
    } else if (signals.length === 1 && signals[0] === 'scheduled change matched') {
      classification = 'Likely benign';
      priority = 'Low';
      summary = 'The synthetic alert matched a scheduled change and contains no request for action.';
      playbook = playbooks.routine;
    }

    return {
      id,
      ticketId: 'CY-' + evidence[0].id.slice(4),
      title: evidence[0].subject,
      classification,
      priority,
      summary,
      signals,
      flagged,
      playbook,
      evidence,
      status: 'pending',
      draft: null,
      review: null,
    };
  }).sort((a, b) => priorityOrder[a.priority] - priorityOrder[b.priority]);
}
