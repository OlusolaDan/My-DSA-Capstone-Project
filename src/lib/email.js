import { createHash, randomBytes } from 'node:crypto';

const RETRYABLE_STATUS = new Set([408, 429, 500, 502, 503, 504]);

export function createMockEmailProvider({ deliveries = [] } = {}) {
  return {
    name: 'mock',
    async send(message) {
      deliveries.push({ ...message, providerMessageId: `mock-${randomBytes(8).toString('hex')}` });
      return { accepted: true, messageId: deliveries.at(-1).providerMessageId };
    },
  };
}

export function createResendEmailProvider({ apiKey, fromAddress, fromName }) {
  if (!apiKey || !fromAddress) {
    throw new Error('Resend email delivery requires EMAIL_API_KEY and EMAIL_FROM_ADDRESS');
  }
  return {
    name: 'resend',
    async send(message) {
      const response = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          authorization: `Bearer ${apiKey}`,
          'content-type': 'application/json',
        },
        body: JSON.stringify({
          from: fromName ? `${fromName} <${fromAddress}>` : fromAddress,
          to: [message.to],
          subject: message.subject,
          html: message.html,
          text: message.text,
        }),
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) {
        const error = new Error(payload.message || 'Email provider rejected the request');
        error.status = response.status;
        throw error;
      }
      return { accepted: true, messageId: payload.id ?? null };
    },
  };
}

function escapeHtml(value) {
  return String(value ?? '').replaceAll('&', '&amp;').replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;').replaceAll('"', '&quot;').replaceAll("'", '&#39;');
}

export function renderEmailTemplate({ kind, name, actionUrl, expiresAt }) {
  const safeName = escapeHtml(name || 'there');
  const safeUrl = escapeHtml(actionUrl);
  const expiry = expiresAt ? `This link expires ${escapeHtml(expiresAt)}.` : '';
  const copy = {
    organizer_invitation: ['Organizer invitation', 'You have been invited to become an organizer.', 'Accept organizer invitation'],
    staff_invitation: ['Staff invitation', 'You have been invited to set up a staff account.', 'Set up staff account'],
    password_reset: ['Password reset', 'You requested to reset your account password.', 'Reset password'],
    organizer_confirmation: ['Organizer account ready', 'Your organizer account is now active.', 'Open Gather'],
  }[kind] ?? ['Gather notification', 'A notification from Gather.', 'Continue'];
  const [subject, intro, action] = copy;
  const html = `<!doctype html><html><body style="margin:0;font-family:Arial,sans-serif;background:#f5f2eb;color:#172033">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:24px">
  <table role="presentation" width="100%" style="max-width:600px;background:#fff;border-radius:12px;padding:32px">
  <tr><td><h1 style="margin-top:0">Gather</h1><p>Hello ${safeName},</p><p>${escapeHtml(intro)}</p>
  ${actionUrl ? `<p><a href="${safeUrl}" style="display:inline-block;padding:12px 18px;background:#172033;color:#fff;text-decoration:none;border-radius:6px">${escapeHtml(action)}</a></p>` : ''}
  ${expiry ? `<p>${expiry}</p>` : ''}<p>If you did not request this action, you can ignore this email.</p></td></tr>
  </table></td></tr></table></body></html>`;
  const text = `Gather\n\nHello ${name || 'there'},\n\n${intro}\n\n${actionUrl ? `${action}: ${actionUrl}\n\n` : ''}${expiry}\nIf you did not request this action, ignore this email.`;
  return { subject, html, text };
}

export function createEmailService({ provider, repository, appBaseUrl = 'http://localhost:3000', maxAttempts = 3 }) {
  if (!provider) throw new Error('Email provider is required');
  const sendOnce = async (message, deliveryId) => {
    let attempt = 0;
    while (attempt < maxAttempts) {
      attempt += 1;
      try {
        const result = await provider.send(message);
        if (repository?.updateEmailDelivery) {
          await repository.updateEmailDelivery(deliveryId, {
            status: 'accepted',
            providerMessageId: result.messageId ?? null,
            attemptCount: attempt,
            errorCode: null,
          });
        }
        return { status: 'accepted', messageId: result.messageId ?? null };
      } catch (error) {
        const retryable = error.status == null || RETRYABLE_STATUS.has(error.status);
        if (!retryable || attempt >= maxAttempts) {
          if (repository?.updateEmailDelivery) {
            await repository.updateEmailDelivery(deliveryId, {
              status: 'failed',
              attemptCount: attempt,
              errorCode: error.status ? `HTTP_${error.status}` : 'PROVIDER_ERROR',
            });
          }
          return { status: 'failed', errorCode: error.status ? `HTTP_${error.status}` : 'PROVIDER_ERROR' };
        }
        await new Promise((resolve) => setTimeout(resolve, 100 * (2 ** (attempt - 1))));
      }
    }
    return { status: 'failed', errorCode: 'PROVIDER_ERROR' };
  };

  return {
    async send({ workflow, to, name, kind, actionPath, expiresAt }) {
      if (typeof to !== 'string' || !to.includes('@')) {
        throw new Error('A valid recipient email is required');
      }
      const actionUrl = actionPath
        ? new URL(actionPath, appBaseUrl).toString()
        : null;
      const template = renderEmailTemplate({ kind, name, actionUrl, expiresAt });
      const recipientHash = createHash('sha256').update(to.trim().toLowerCase()).digest('hex');
      let deliveryId = null;
      if (repository?.recordEmailDelivery) {
        const delivery = await repository.recordEmailDelivery({
          workflow,
          recipientHash,
          provider: provider.name,
          status: 'queued',
          attemptCount: 0,
        });
        deliveryId = delivery.id;
      }
      return sendOnce({
        to: to.trim().toLowerCase(),
        subject: template.subject,
        html: template.html,
        text: template.text,
      }, deliveryId);
    },
  };
}
