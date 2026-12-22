// Build 8: refunds, double cancel, unpaid hold expiry, waitlist FIFO & timed offers (S09-S12).

import { after, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createTicketingServer } from '../src/server.js';
import { createFixedClock } from '../src/lib/clock.js';
import { createMockPaymentGateway } from '../src/lib/mockPaymentGateway.js';
import { createMemoryRepository } from '../src/repositories/memory.js';
import { createSqliteRepository } from '../src/repositories/sqlite.js';
import { signToken } from '../src/lib/token.js';
import { MS_PER_DAY } from '../src/domain/refundPolicy.js';

const SECRET = 'test-auth-secret-123456';
const TICKET_SECRET = 'test-ticket-secret-654321';
const HOLD_MS = 10 * 60 * 1000;
const OFFER_MS = 5 * 60 * 1000;

const tokenFor = (user, nowMs) =>
  signToken(
    { sub: user, role: user.startsWith('org') ? 'organizer' : 'attendee' },
    SECRET,
    { expiresInSeconds: 30 * 24 * 60 * 60, now: () => nowMs },
  );

for (const [name, makeRepository] of Object.entries({ memory: createMemoryRepository, sqlite: createSqliteRepository })) {
  describe(`Build 8: refunds, expiry & waitlist (${name} repository)`, () => {
    let server;
    let baseUrl;
    let clock;
    let gateway;

    beforeEach(async () => {
      if (server) await new Promise((resolve) => server.close(resolve));
      clock = createFixedClock('2026-12-01T12:00:00.000Z');
      gateway = createMockPaymentGateway({ delayMs: 10 });
      server = createTicketingServer({
        repository: makeRepository(),
        paymentGateway: gateway,
        clock,
        authSecret: SECRET,
        ticketSecret: TICKET_SECRET,
        holdMs: HOLD_MS,
        offerMs: OFFER_MS,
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

    async function call(method, path, { user, body } = {}) {
      const headers = {};
      if (user) headers.authorization = `Bearer ${tokenFor(user, clock.nowMs())}`;
      if (body !== undefined) headers['content-type'] = 'application/json';
      const response = await fetch(`${baseUrl}${path}`, {
        method,
        headers,
        body: body === undefined ? undefined : JSON.stringify(body),
      });
      return { status: response.status, body: await response.json() };
    }

    async function setupEvent({ daysFromNow = 10, capacity = 1, priceCents = 10000 } = {}) {
      const startsAt = new Date(clock.nowMs() + daysFromNow * MS_PER_DAY).toISOString();
      const event = (
        await call('POST', '/api/events', {
          user: 'org-1',
          body: { title: 'Summit', city: 'Lagos', venue: 'Hall', startsAt },
        })
      ).body;
      const tier = (
        await call('POST', `/api/events/${event.id}/tiers`, {
          user: 'org-1',
          body: { name: 'General', priceCents, capacity },
        })
      ).body;
      await call('POST', `/api/events/${event.id}/publish`, { user: 'org-1' });
      return { event, tier };
    }

    async function bookAndPay(user, tierId, quantity = 1) {
      const booking = (await call('POST', '/api/bookings', { user, body: { tierId, quantity } })).body;
      const paid = await call('POST', `/api/bookings/${booking.reference}/pay`, {
        user,
        body: { paymentToken: 'tok_success' },
      });
      assert.equal(paid.status, 200);
      return paid.body;
    }

    describe('S09 refunds & releasing seats once', () => {
      it('refunds 100% at 10 days, 50% at 3 days, and 0% at 1 day while releasing seats', async () => {
        for (const [days, expectedCents, expectedPercent] of [
          [10, 10000, 100],
          [3, 5000, 50],
          [1, 0, 0],
        ]) {
          const { event, tier } = await setupEvent({ daysFromNow: days, capacity: 2, priceCents: 10000 });
          const paid = await bookAndPay('ada', tier.id, 1);

          const preview = await call('GET', `/api/bookings/${paid.reference}/refund-preview`, { user: 'ada' });
          assert.equal(preview.status, 200);
          assert.equal(preview.body.refundCents, expectedCents);
          assert.equal(preview.body.refundPercent, expectedPercent);

          const cancelled = await call('POST', `/api/bookings/${paid.reference}/cancel`, { user: 'ada' });
          assert.equal(cancelled.status, 200);
          assert.equal(cancelled.body.status, 'refunded');
          assert.equal(cancelled.body.refundCents, expectedCents);

          const refreshed = (await call('GET', `/api/events/${event.id}`)).body;
          assert.equal(refreshed.tiers[0].seatsLeft, 2);
        }
      });

      it('rejects cancelling twice concurrently and releases seats/refunds exactly once', async () => {
        const { event, tier } = await setupEvent({ daysFromNow: 10, capacity: 2, priceCents: 5000 });
        const paid = await bookAndPay('ada', tier.id, 1);

        const [a, b] = await Promise.all([
          call('POST', `/api/bookings/${paid.reference}/cancel`, { user: 'ada' }),
          call('POST', `/api/bookings/${paid.reference}/cancel`, { user: 'ada' }),
        ]);

        const statuses = [a.status, b.status].sort();
        assert.deepEqual(statuses, [200, 409]);
        const loser = a.status === 409 ? a : b;
        assert.equal(loser.body.error.code, 'INVALID_TRANSITION');
        assert.equal(gateway.refundCount, 1);
        assert.equal(gateway.totalRefundedCents, 5000);
        assert.equal((await call('GET', `/api/events/${event.id}`)).body.tiers[0].seatsLeft, 2);
      });

      it('keeps the booking paid and releases no seats if the refund gateway fails, and a retry succeeds once', async () => {
        const { event, tier } = await setupEvent({ daysFromNow: 10, capacity: 2, priceCents: 5000 });
        const paid = await bookAndPay('ada', tier.id, 1);
        const realRefund = gateway.refund;

        gateway.refund = async () => {
          throw new Error('gateway down');
        };
        const failed = await call('POST', `/api/bookings/${paid.reference}/cancel`, { user: 'ada' });
        assert.equal(failed.status, 502);
        assert.equal(failed.body.error.code, 'REFUND_FAILED');
        const afterFailure = (await call('GET', `/api/bookings/${paid.reference}`, { user: 'ada' })).body;
        assert.equal(afterFailure.status, 'paid');
        assert.ok(afterFailure.refundCents == null);
        assert.equal((await call('GET', `/api/events/${event.id}`)).body.tiers[0].seatsLeft, 1);
        assert.equal(gateway.refundCount, 0);

        gateway.refund = async () => ({ status: 'failed' });
        const failedAgain = await call('POST', `/api/bookings/${paid.reference}/cancel`, { user: 'ada' });
        assert.equal(failedAgain.status, 502);
        assert.equal(failedAgain.body.error.code, 'REFUND_FAILED');
        assert.equal((await call('GET', `/api/bookings/${paid.reference}`, { user: 'ada' })).body.status, 'paid');

        gateway.refund = realRefund;
        const retried = await call('POST', `/api/bookings/${paid.reference}/cancel`, { user: 'ada' });
        assert.equal(retried.status, 200);
        assert.equal(retried.body.status, 'refunded');
        assert.equal(retried.body.refundCents, 5000);
        assert.equal(gateway.refundCount, 1);
        assert.equal(gateway.totalRefundedCents, 5000);
        assert.equal((await call('GET', `/api/events/${event.id}`)).body.tiers[0].seatsLeft, 2);
      });
    });

    describe('S10 unpaid bookings expire', () => {
      it('cancels overdue pending bookings, releases seats once, and rejects late payment', async () => {
        const { event, tier } = await setupEvent({ daysFromNow: 10, capacity: 2 });
        const unpaid = (await call('POST', '/api/bookings', { user: 'ada', body: { tierId: tier.id, quantity: 1 } })).body;
        const paid = await bookAndPay('bayo', tier.id, 1);

        clock.advance(HOLD_MS + 1000);
        await server.maintenanceJob.runOnce();

        const unpaidAfter = (await call('GET', `/api/bookings/${unpaid.reference}`, { user: 'ada' })).body;
        assert.equal(unpaidAfter.status, 'cancelled');
        const paidAfter = (await call('GET', `/api/bookings/${paid.reference}`, { user: 'bayo' })).body;
        assert.equal(paidAfter.status, 'paid');
        assert.equal((await call('GET', `/api/events/${event.id}`)).body.tiers[0].seatsLeft, 1);

        const latePay = await call('POST', `/api/bookings/${unpaid.reference}/pay`, {
          user: 'ada',
          body: { paymentToken: 'tok_success' },
        });
        assert.equal(latePay.status, 409);
        assert.equal(latePay.body.error.code, 'INVALID_TRANSITION');
      });

      it('returns BOOKING_EXPIRED if payment is attempted after hold expiry before the job runs', async () => {
        const { event, tier } = await setupEvent({ daysFromNow: 10, capacity: 1 });
        const unpaid = (await call('POST', '/api/bookings', { user: 'ada', body: { tierId: tier.id, quantity: 1 } })).body;

        clock.advance(HOLD_MS + 1000);
        const latePay = await call('POST', `/api/bookings/${unpaid.reference}/pay`, {
          user: 'ada',
          body: { paymentToken: 'tok_success' },
        });
        assert.equal(latePay.status, 409);
        assert.equal(latePay.body.error.code, 'BOOKING_EXPIRED');
        assert.equal((await call('GET', `/api/events/${event.id}`)).body.tiers[0].seatsLeft, 1);
      });
    });

    describe('S11 & S12 waitlist FIFO and timed offers', () => {
      it('rejects joining when seats remain or joining twice', async () => {
        const { tier } = await setupEvent({ capacity: 1 });
        const notSoldOut = await call('POST', '/api/waitlist', { user: 'ada', body: { tierId: tier.id, quantity: 1 } });
        assert.equal(notSoldOut.status, 409);
        assert.equal(notSoldOut.body.error.code, 'NOT_SOLD_OUT');

        await call('POST', '/api/bookings', { user: 'holder', body: { tierId: tier.id, quantity: 1 } });
        const joined = await call('POST', '/api/waitlist', { user: 'ada', body: { tierId: tier.id, quantity: 1 } });
        assert.equal(joined.status, 201);

        const again = await call('POST', '/api/waitlist', { user: 'ada', body: { tierId: tier.id, quantity: 1 } });
        assert.equal(again.status, 409);
        assert.equal(again.body.error.code, 'ALREADY_ON_WAITLIST');
      });

      it('offers freed seats in A -> B -> C order, truly holds them, and passes expired offers onward', async () => {
        const { event, tier } = await setupEvent({ daysFromNow: 10, capacity: 1 });
        const holder = (await call('POST', '/api/bookings', { user: 'holder', body: { tierId: tier.id, quantity: 1 } })).body;

        const entryA = (await call('POST', '/api/waitlist', { user: 'user-a', body: { tierId: tier.id } })).body;
        const entryB = (await call('POST', '/api/waitlist', { user: 'user-b', body: { tierId: tier.id } })).body;
        await call('POST', '/api/waitlist', { user: 'user-c', body: { tierId: tier.id } });

        // Holder cancels -> A is offered and the seat is held for A.
        await call('POST', `/api/bookings/${holder.reference}/cancel`, { user: 'holder' });
        assert.equal((await call('GET', `/api/events/${event.id}`)).body.tiers[0].seatsLeft, 0);

        const listA = (await call('GET', '/api/waitlist', { user: 'user-a' })).body.entries;
        assert.equal(listA[0].status, 'offered');
        const listB = (await call('GET', '/api/waitlist', { user: 'user-b' })).body.entries;
        assert.equal(listB[0].status, 'waiting');

        // A random buyer cannot steal the held seat.
        const steal = await call('POST', '/api/bookings', { user: 'stranger', body: { tierId: tier.id, quantity: 1 } });
        assert.equal(steal.status, 409);
        assert.equal(steal.body.error.code, 'SOLD_OUT');

        // Offer for A expires -> passes to B; A gets OFFER_EXPIRED.
        clock.advance(OFFER_MS + 1000);
        const lateAccept = await call('POST', `/api/waitlist/${entryA.id}/accept`, { user: 'user-a' });
        assert.equal(lateAccept.status, 409);
        assert.equal(lateAccept.body.error.code, 'OFFER_EXPIRED');

        const listBAfter = (await call('GET', '/api/waitlist', { user: 'user-b' })).body.entries;
        assert.equal(listBAfter[0].status, 'offered');

        // B accepts within the window and receives a pending booking using the held seat.
        const accepted = await call('POST', `/api/waitlist/${entryB.id}/accept`, { user: 'user-b' });
        assert.equal(accepted.status, 200);
        assert.equal(accepted.body.entry.status, 'accepted');
        assert.equal(accepted.body.booking.status, 'pending');

        const paid = await call('POST', `/api/bookings/${accepted.body.booking.reference}/pay`, {
          user: 'user-b',
          body: { paymentToken: 'tok_success' },
        });
        assert.equal(paid.status, 200);
        assert.equal(paid.body.status, 'paid');
      });

      it('does not let a large head-of-line waiter block a smaller waiter behind them', async () => {
        const { tier } = await setupEvent({ daysFromNow: 10, capacity: 3 });
        const bigHolder = (
          await call('POST', '/api/bookings', { user: 'holder-big', body: { tierId: tier.id, quantity: 2 } })
        ).body;
        const smallHolder = (
          await call('POST', '/api/bookings', { user: 'holder-small', body: { tierId: tier.id, quantity: 1 } })
        ).body;
        const entryA = (await call('POST', '/api/waitlist', { user: 'user-a', body: { tierId: tier.id, quantity: 2 } })).body;
        const entryB = (await call('POST', '/api/waitlist', { user: 'user-b', body: { tierId: tier.id, quantity: 1 } })).body;

        // One seat frees up: A wants two, so B gets it instead of the line stalling.
        await call('POST', `/api/bookings/${smallHolder.reference}/cancel`, { user: 'holder-small' });
        const listAAfterOne = (await call('GET', '/api/waitlist', { user: 'user-a' })).body.entries;
        const listBAfterOne = (await call('GET', '/api/waitlist', { user: 'user-b' })).body.entries;
        assert.equal(listAAfterOne.find((entry) => entry.id === entryA.id).status, 'waiting');
        assert.equal(listBAfterOne.find((entry) => entry.id === entryB.id).status, 'offered');

        // Two more seats free up: A is still next in line and gets its full party.
        await call('POST', `/api/bookings/${bigHolder.reference}/cancel`, { user: 'holder-big' });
        const listAAfterMore = (await call('GET', '/api/waitlist', { user: 'user-a' })).body.entries;
        assert.equal(listAAfterMore.find((entry) => entry.id === entryA.id).status, 'offered');
      });

      it('expires an overdue offer lazily when someone lists their waitlist, without the maintenance job', async () => {
        const { event, tier } = await setupEvent({ daysFromNow: 10, capacity: 1 });
        const holder = (await call('POST', '/api/bookings', { user: 'holder', body: { tierId: tier.id, quantity: 1 } })).body;
        const entryA = (await call('POST', '/api/waitlist', { user: 'user-a', body: { tierId: tier.id } })).body;
        const entryB = (await call('POST', '/api/waitlist', { user: 'user-b', body: { tierId: tier.id } })).body;
        await call('POST', `/api/bookings/${holder.reference}/cancel`, { user: 'holder' });

        clock.advance(OFFER_MS + 1000);
        const listB = (await call('GET', '/api/waitlist', { user: 'user-b' })).body.entries;
        assert.equal(listB.find((entry) => entry.id === entryB.id).status, 'offered');
        const listA = (await call('GET', '/api/waitlist', { user: 'user-a' })).body.entries;
        assert.equal(listA.find((entry) => entry.id === entryA.id).status, 'expired');
        // The seat is held for B now, not left free for a random buyer.
        assert.equal((await call('GET', `/api/events/${event.id}`)).body.tiers[0].seatsLeft, 0);
      });

      it('frees an overdue offer seat before a new booking so a stranger can buy it', async () => {
        const { event, tier } = await setupEvent({ daysFromNow: 10, capacity: 1 });
        const holder = (await call('POST', '/api/bookings', { user: 'holder', body: { tierId: tier.id, quantity: 1 } })).body;
        const entryA = (await call('POST', '/api/waitlist', { user: 'user-a', body: { tierId: tier.id } })).body;
        await call('POST', `/api/bookings/${holder.reference}/cancel`, { user: 'holder' });

        clock.advance(OFFER_MS + 1000);
        const stranger = await call('POST', '/api/bookings', { user: 'stranger', body: { tierId: tier.id, quantity: 1 } });
        assert.equal(stranger.status, 201);
        const listA = (await call('GET', '/api/waitlist', { user: 'user-a' })).body.entries;
        assert.equal(listA.find((entry) => entry.id === entryA.id).status, 'expired');
        assert.equal((await call('GET', `/api/events/${event.id}`)).body.tiers[0].seatsLeft, 0);
      });
    });
  });
}
