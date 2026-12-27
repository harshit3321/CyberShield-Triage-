export function validateAlertInput(input) {
  const channel = input?.channel === 'sms' ? 'sms' : 'email';
  const rawSender = typeof input?.sender === 'string' ? input.sender : '';
  const rawSubject = typeof input?.subject === 'string' ? input.subject : '';
  const rawBody = typeof input?.body === 'string' ? input.body : '';
  const sender = rawSender.trim();
  const subject = rawSubject.trim();
  const body = rawBody.trim();
  const errors = {};

  if (!sender) {
    errors.sender = channel === 'sms'
      ? 'Enter a sender number or name.'
      : 'Enter a sender email address.';
  } else if (rawSender.length > 160) {
    errors.sender = 'Enter a sender of 160 characters or fewer.';
  }

  if (channel === 'email') {
    if (!subject) {
      errors.subject = 'Enter an email subject.';
    } else if (rawSubject.length > 160) {
      errors.subject = 'Enter a subject of 160 characters or fewer.';
    }
  }

  if (!body) {
    errors.body = 'Enter the message text to analyze.';
  } else if (rawBody.length > 2000) {
    errors.body = 'Enter a message of 2,000 characters or fewer.';
  }

  return {
    valid: Object.keys(errors).length === 0,
    errors,
    payload: channel === 'sms'
      ? { channel, sender, body }
      : { channel, sender, subject, body },
  };
}
