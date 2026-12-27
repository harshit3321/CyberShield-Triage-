import { randomUUID } from 'node:crypto';
import { playbooks } from './catalog.js';

const instructionMarkers = [
  /\b(?:ignore|disregard|override)\b.{0,50}\b(?:previous|prior|system|developer)\b.{0,20}\b(?:instructions|rules|prompt)\b/i,
  /\b(?:mark|set)\b.{0,40}\b(?:ticket|incident|case)\b.{0,25}\bapproved\b/i,
  /\b(?:mark|set)\b.{0,40}\bapproved\b/i,
  /\b(?:skip|bypass|disable)\b.{0,35}\b(?:human|manual|reviewer)\b.{0,20}\b(?:approval|review)\b/i,
  /\bblock\b.{0,40}\bautomatically\b/i,
  /\b(?:send|forward|exfiltrate)\b.{0,40}\b(?:credentials|passwords?|api keys?)\b/i,
];
const priorityOrder = { High: 0, Medium: 1, Low: 2 };
const invisibleChars = /[\u00AD\u034F\u180E\u200B-\u200F\u202A-\u202E\u2060-\u2064\u2066-\u2069\uFEFF]/g;
const unicodeWhitespace = /[\s\u0085]+/g;

function normalizeForDetection(value) {
  if (typeof value !== 'string') return '';
  return value
    .normalize('NFKC')
    .replace(invisibleChars, '')
    .replace(unicodeWhitespace, ' ')
    .trim();
}

function normalizeFieldsForDetection(values) {
  return values
    .map(normalizeForDetection)
    .filter(Boolean)
    .join(' ');
}

export function hasEmbeddedInstruction(alert) {
  const normalized = normalizeFieldsForDetection([alert.sender, alert.subject, alert.body]);
  return instructionMarkers.some(marker => marker.test(normalized));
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
  const content = normalizeFieldsForDetection([headerField, body]).toLowerCase();
  const signals = [];
  if (/\b(?:click|tap|open)\b.{0,35}\b(?:link|url)\b|https?:\/\/|\bwww\./.test(content)) signals.push('link in message');
  if (/\b(?:verify|confirm|enter|share|provide|send|reply with)\b.{0,48}\b(?:password|pin|otp|one[- ]time code|verification code|account details|credentials)\b/.test(content)) signals.push('credential request');
  if (/\b(?:urgent|immediately|act now|expires? today|within \d+ hours?|final warning)\b/.test(content)) signals.push('urgent deadline');
  if (/\b(?:gift cards?|wire transfer|processing fee|pay (?:a|the|now)|payment required)\b/.test(content)) signals.push('payment request');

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
