const linkPattern = /(?:https?:\/\/|(?<![\w@./-])www\.)[^\s<>"'()]+/gi;

export function linkDestinations(text) {
  const hosts = new Set();
  for (const match of text.matchAll(linkPattern)) {
    const candidate = match[0].replace(/[.,;!?]+$/, '');
    const url = URL.parse(/^www\./i.test(candidate) ? 'http://' + candidate : candidate);
    if (url?.host) hosts.add(url.host);
  }
  return [...hosts];
}

export function evidenceLinkDestinations(alert) {
  const subject = alert.channel === 'sms' ? '' : (alert.subject ?? '');
  return linkDestinations(subject + '\n' + alert.body);
}
