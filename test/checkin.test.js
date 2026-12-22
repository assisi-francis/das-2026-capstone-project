// Build 9: HMAC ticket tokens, staff check-in, security headers & rate limiting (S14, S15).

import { after, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createTicketingServer } from '../src/server.js';
import { createFixedClock } from '../src/lib/clock.js';
import { createRateLimiter } from '../src/lib/rateLimit.js';
import { signTicketToken, verifyTicketToken } from '../src/lib/ticketToken.js';
import { createMemoryRepository } from '../src/repositories/memory.js';
import { createSqliteRepository } from '../src/repositories/sqlite.js';
import { signToken } from '../src/lib/token.js';

const AUTH_SECRET = 'auth-secret-value-123456';
const TICKET_SECRET = 'ticket-secret-value-654321';

describe('ticketToken (HMAC-SHA256)', () => {
  it('signs only ref and iat with no personal data', () => {
    const token = signTicketToken('abcd1234', TICKET_SECRET, { now: () => 1_700_000_000_000 });
    const [payload] = token.split('.');
    const decoded = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
    assert.deepEqual(Object.keys(decoded).sort(), ['iat', 'ref']);
    assert.equal(decoded.ref, 'ABCD1234');
    assert.deepEqual(verifyTicketToken(token, TICKET_SECRET), { ref: 'ABCD1234', iat: 1_700_000_000 });
  });

  it('requires a valid secret with no default', () => {
    assert.throws(() => signTicketToken('ABCD1234', undefined), TypeError);
    assert.throws(() => verifyTicketToken('a.b', ''), TypeError);
  });

  it('rejects tampered tokens or tokens signed with the login secret', () => {
    const valid = signTicketToken('ABCD1234', TICKET_SECRET);
    assert.equal(verifyTicketToken(valid, AUTH_SECRET), null);

    const [payload, sig] = valid.split('.');
    const forgedPayload = Buffer.from(JSON.stringify({ ref: 'ZZZZ9999', iat: 1 })).toString('base64url');
    assert.equal(verifyTicketToken(`${forgedPayload}.${sig}`, TICKET_SECRET), null);
    assert.equal(verifyTicketToken(`${payload}.not-the-sig`, TICKET_SECRET), null);
    assert.equal(verifyTicketToken('junk', TICKET_SECRET), null);
  });
});

for (const [name, makeRepository] of Object.entries({ memory: createMemoryRepository, sqlite: createSqliteRepository })) {
  describe(`Build 9: check-in & security (${name} repository)`, () => {
    let server;
    let baseUrl;
    let clock;

    beforeEach(async () => {
      if (server) await new Promise((resolve) => server.close(resolve));
      clock = createFixedClock('2026-12-01T12:00:00.000Z');
      server = createTicketingServer({
        repository: makeRepository(),
        clock,
        authSecret: AUTH_SECRET,
        ticketSecret: TICKET_SECRET,
        loginRateLimiter: createRateLimiter({ max: 3, windowMs: 60_000, now: clock.nowMs }),
        checkinRateLimiter: createRateLimiter({ max: 20, windowMs: 60_000, now: clock.nowMs }),
      });
      await new Promise((resolve, reject) => {
        server.once('error', reject);
        server.listen(0, '127.0.0.1', resolve);
      });
      baseUrl = `http://127.0.0.1:${server.address().port}`;
    });

    after(async () => {
      if (server) await new Promise((resolve) => server.close(resolve));
    });

    const tokenFor = (sub, role) =>
      signToken({ sub, role }, AUTH_SECRET, { expiresInSeconds: 3600, now: clock.nowMs });

    async function call(method, path, { user, role, body } = {}) {
      const headers = {};
      if (user) headers.authorization = `Bearer ${tokenFor(user, role)}`;
      if (body !== undefined) headers['content-type'] = 'application/json';
      const response = await fetch(`${baseUrl}${path}`, {
        method,
        headers,
        body: body === undefined ? undefined : JSON.stringify(body),
      });
      return { status: response.status, headers: response.headers, body: await response.json() };
    }

    async function createPaidTicket(title = 'Lagos Show') {
      const event = (
        await call('POST', '/api/events', {
          user: 'org-1',
          role: 'organizer',
          body: { title, city: 'Lagos', venue: 'Venue', startsAt: '2026-12-20T18:00:00Z' },
        })
      ).body;
      const tier = (
        await call('POST', `/api/events/${event.id}/tiers`, {
          user: 'org-1',
          role: 'organizer',
          body: { name: 'General', priceCents: 5000, capacity: 5 },
        })
      ).body;
      await call('POST', `/api/events/${event.id}/publish`, { user: 'org-1', role: 'organizer' });
      const pending = (
        await call('POST', '/api/bookings', { user: 'ada', role: 'attendee', body: { tierId: tier.id, quantity: 1 } })
      ).body;
      const paid = (
        await call('POST', `/api/bookings/${pending.reference}/pay`, {
          user: 'ada',
          role: 'attendee',
          body: { paymentToken: 'tok_success' },
        })
      ).body;
      assert.ok(paid.ticketToken);
      return { event, paid };
    }

    it('admits a valid ticket once, records timestamp, and rejects duplicates with first scan time', async () => {
      const { event, paid } = await createPaidTicket();
      const first = await call('POST', '/api/checkin', {
        user: 'staff-1',
        role: 'staff',
        body: { token: paid.ticketToken, eventId: event.id },
      });
      assert.equal(first.status, 200);
      assert.equal(first.body.status, 'admitted');
      assert.equal(first.body.checkedInAt, clock.now().toISOString());

      const second = await call('POST', '/api/checkin', {
        user: 'staff-1',
        role: 'staff',
        body: { token: paid.ticketToken, eventId: event.id },
      });
      assert.equal(second.status, 409);
      assert.equal(second.body.error.code, 'DUPLICATE_SCAN');
      assert.match(second.body.error.message, new RegExp(clock.now().toISOString()));
    });

    it('allows only one admission when two staff scan the exact same ticket simultaneously', async () => {
      const { event, paid } = await createPaidTicket();
      const [scanA, scanB] = await Promise.all([
        call('POST', '/api/checkin', { user: 'staff-1', role: 'staff', body: { token: paid.ticketToken, eventId: event.id } }),
        call('POST', '/api/checkin', { user: 'staff-2', role: 'staff', body: { token: paid.ticketToken, eventId: event.id } }),
      ]);
      assert.deepEqual([scanA.status, scanB.status].sort(), [200, 409]);
      const rejected = scanA.status === 409 ? scanA : scanB;
      assert.equal(rejected.body.error.code, 'DUPLICATE_SCAN');
    });

    it('rejects wrong event, wrong role, forged token, and refunded booking', async () => {
      const { paid } = await createPaidTicket('Event A');
      const otherEvent = await createPaidTicket('Event B');

      const wrongRole = await call('POST', '/api/checkin', {
        user: 'ada',
        role: 'attendee',
        body: { token: paid.ticketToken },
      });
      assert.equal(wrongRole.status, 403);
      assert.equal(wrongRole.body.error.code, 'FORBIDDEN');

      const wrongEvent = await call('POST', '/api/checkin', {
        user: 'staff-1',
        role: 'staff',
        body: { token: paid.ticketToken, eventId: otherEvent.event.id },
      });
      assert.equal(wrongEvent.status, 409);
      assert.equal(wrongEvent.body.error.code, 'WRONG_EVENT');

      const forged = await call('POST', '/api/checkin', {
        user: 'staff-1',
        role: 'staff',
        body: { token: `${paid.ticketToken}x` },
      });
      assert.equal(forged.status, 400);
      assert.equal(forged.body.error.code, 'INVALID_TICKET');

      await call('POST', `/api/bookings/${paid.reference}/cancel`, { user: 'ada', role: 'attendee' });
      const refundedScan = await call('POST', '/api/checkin', {
        user: 'staff-1',
        role: 'staff',
        body: { token: paid.ticketToken },
      });
      assert.equal(refundedScan.status, 409);
      assert.equal(refundedScan.body.error.code, 'INVALID_TRANSITION');
    });

    it('sends security headers with strict no-inline-script CSP and rate-limits login', async () => {
      const health = await call('GET', '/health');
      assert.equal(health.headers.get('x-content-type-options'), 'nosniff');
      assert.equal(health.headers.get('referrer-policy'), 'no-referrer');
      assert.match(health.headers.get('content-security-policy'), /script-src 'self'/);
      assert.doesNotMatch(health.headers.get('content-security-policy'), /unsafe-inline/);

      for (let i = 0; i < 3; i += 1) {
        const res = await call('POST', '/api/auth/login', { body: { email: 'a@b.com', password: 'wrong' } });
        assert.equal(res.status, 401);
      }
      const blocked = await call('POST', '/api/auth/login', { body: { email: 'a@b.com', password: 'wrong' } });
      assert.equal(blocked.status, 429);
      assert.equal(blocked.body.error.code, 'RATE_LIMITED');
      assert.ok(blocked.headers.get('retry-after'));
    });
  });
}
