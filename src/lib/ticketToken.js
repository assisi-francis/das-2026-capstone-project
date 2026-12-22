// Build 9: signed QR ticket tokens using HMAC-SHA256 from node:crypto.
//
// Format:  <base64url(payload)>.<base64url(hmac)>
// Payload holds ONLY the booking reference and issued-at timestamp (unix seconds).
// Never includes name, email, or any other personal data.
//
// Uses a SEPARATE secret from login tokens (TICKET_SECRET), with NO default
// value in production code.

import { createHmac, timingSafeEqual } from 'node:crypto';

function requireSecret(secret) {
  if (typeof secret !== 'string' || secret.length < 16) {
    throw new TypeError('TICKET_SECRET must be a string of at least 16 characters');
  }
}

function hmac(data, secret) {
  return createHmac('sha256', secret).update(data).digest();
}

export function signTicketToken(reference, secret, { now = Date.now } = {}) {
  requireSecret(secret);
  if (typeof reference !== 'string' || reference.trim() === '') {
    throw new TypeError('Booking reference is required to sign a ticket token');
  }
  const ref = reference.trim().toUpperCase();
  const iat = Math.floor(now() / 1000);
  const payload = Buffer.from(JSON.stringify({ ref, iat })).toString('base64url');
  const signature = hmac(payload, secret).toString('base64url');
  return `${payload}.${signature}`;
}

export function verifyTicketToken(token, secret) {
  requireSecret(secret);
  if (typeof token !== 'string') return null;
  const parts = token.trim().split('.');
  if (parts.length !== 2) return null;
  const [payload, signature] = parts;
  if (!payload || !signature) return null;

  try {
    const expected = hmac(payload, secret);
    const actual = Buffer.from(signature, 'base64url');
    if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) return null;

    const data = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
    if (
      data === null ||
      typeof data !== 'object' ||
      typeof data.ref !== 'string' ||
      data.ref.trim() === '' ||
      typeof data.iat !== 'number'
    ) {
      return null;
    }
    return { ref: data.ref, iat: data.iat };
  } catch {
    return null;
  }
}
