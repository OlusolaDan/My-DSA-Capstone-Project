import { createHmac, timingSafeEqual } from 'node:crypto';
import { DomainError } from '../domain/errors.js';

function getSecret(secret) {
  const value = secret ?? process.env.TICKET_TOKEN_SECRET;
  if (typeof value !== 'string' || Buffer.byteLength(value) < 32) {
    throw new Error('TICKET_TOKEN_SECRET must contain at least 32 bytes');
  }
  if (process.env.AUTH_TOKEN_SECRET && value === process.env.AUTH_TOKEN_SECRET) {
    throw new Error('TICKET_TOKEN_SECRET must be different from AUTH_TOKEN_SECRET');
  }
  return value;
}

function invalidTicket() {
  throw new DomainError('INVALID', 'Ticket code is invalid');
}

function encode(value) {
  return Buffer.from(JSON.stringify(value)).toString('base64url');
}

export function signTicketToken(bookingReference, { secret, now = Date.now() } = {}) {
  if (typeof bookingReference !== 'string' || !bookingReference.trim()) {
    throw new TypeError('A booking reference is required');
  }
  if (!Number.isSafeInteger(now) || now < 0) throw new TypeError('Ticket token time must be a non-negative integer');

  const payload = encode({ bookingReference, iat: Math.floor(now / 1000) });
  const signature = createHmac('sha256', getSecret(secret)).update(payload).digest('base64url');
  return `${payload}.${signature}`;
}

export function verifyTicketToken(token, { secret } = {}) {
  if (typeof token !== 'string') invalidTicket();
  const parts = token.split('.');
  if (parts.length !== 2 || parts.some((part) => !part)) invalidTicket();

  let payload;
  let supplied;
  try {
    const payloadBytes = Buffer.from(parts[0], 'base64url');
    supplied = Buffer.from(parts[1], 'base64url');
    if (payloadBytes.toString('base64url') !== parts[0]
      || supplied.toString('base64url') !== parts[1]) invalidTicket();
    payload = JSON.parse(payloadBytes.toString('utf8'));
  } catch (error) {
    if (error instanceof DomainError) throw error;
    invalidTicket();
  }

  if (!payload || typeof payload !== 'object' || Array.isArray(payload)
    || Object.keys(payload).length !== 2
    || typeof payload.bookingReference !== 'string'
    || !payload.bookingReference.trim()
    || !Number.isSafeInteger(payload.iat) || payload.iat < 0
    || supplied.length !== 32) {
    invalidTicket();
  }

  const expected = createHmac('sha256', getSecret(secret)).update(parts[0]).digest();
  if (!timingSafeEqual(supplied, expected)) invalidTicket();
  return payload;
}
