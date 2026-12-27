// Keep retry state in this tab only. Message text never enters URL or storage.
export function createMessageSubmission(send, newKey = () => crypto.randomUUID()) {
  let attempt;
  let active;
  return {
    submit(input) {
      if (active) return active;
      const fingerprint = JSON.stringify([
        input.channel, input.sender.trim(),
        input.channel === 'sms' ? input.smsCountry || null : null,
        input.channel === 'email' ? input.subject.trim() : null, input.body.trim(),
      ]);
      if (attempt?.fingerprint !== fingerprint) attempt = { fingerprint, key: newKey() };
      active = Promise.resolve().then(() => send(input, attempt.key)).then(result => {
        attempt = undefined;
        return result;
      }).finally(() => { active = undefined; });
      return active;
    },
  };
}
