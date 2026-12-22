// Booking rules for the API: book, pay (mock), cancel/refund, expiry.
//
// Overselling (Build 5): checking and reserving seats happen in one atomic
// repository call (`reserveSeats`), so concurrent requests never oversell.
//
// Refunds & expiry (Build 8): cancelling and expiring both use compare-and-set
// (`transitionBookingStatus`) so seats are released and refunds issued exactly
// once, even if two requests arrive at the same moment.

import { assertTransition } from '../domain/bookingStateMachine.js';
import { DomainError } from '../domain/errors.js';
import { newId, referenceCode } from '../domain/ids.js';
import { calculateRefund } from '../domain/refundPolicy.js';
import { requireQuantity, requireText, soldOutError } from '../domain/validation.js';
import { requireActor } from './eventService.js';

export const DEFAULT_HOLD_MS = 10 * 60 * 1000;

export function createBookingService({
  repository,
  paymentGateway,
  seatService,
  signTicket,
  now = () => new Date(),
  holdMs = DEFAULT_HOLD_MS,
  beforeReserve = null,
}) {
  let onBeforeReserve = beforeReserve;

  function toPublicBooking(booking) {
    const { id, userId, chargeId, refundId, ...visible } = booking;
    if (visible.status === 'paid' && signTicket) {
      visible.ticketToken = signTicket(visible.reference);
    }
    return visible;
  }

  async function releaseSeats(tierId, quantity) {
    if (seatService) return seatService.releaseSeatsAndOffer(tierId, quantity);
    return repository.releaseSeats(tierId, quantity);
  }

  async function getOwnBooking(actorId, reference) {
    const booking = await repository.findBookingByReference(String(reference).toUpperCase());
    if (!booking) throw new DomainError('NOT_FOUND', 'Booking not found');
    if (booking.userId !== actorId) {
      throw new DomainError('FORBIDDEN', 'Only the person who made this booking can do that');
    }
    return booking;
  }

  async function uniqueReference() {
    let reference;
    do {
      reference = referenceCode();
    } while (await repository.findBookingByReference(reference));
    return reference;
  }

  async function createBookingRecord({ userId, eventId, tier, quantity }) {
    const createdAt = now();
    const holdUntil = new Date(createdAt.getTime() + holdMs).toISOString();
    const booking = {
      id: newId(),
      reference: await uniqueReference(),
      userId,
      eventId,
      tierId: tier.id,
      quantity,
      amountCents: tier.priceCents * quantity,
      status: 'pending',
      createdAt: createdAt.toISOString(),
      holdUntil,
    };
    return toPublicBooking(await repository.insertBooking(booking));
  }

  async function rollbackRefund(reference) {
    return repository.transitionBookingStatus(reference, ['refunded'], {
      status: 'paid',
      refundCents: null,
      refundedAt: null,
    });
  }

  return {
    // Lets the server run a lazy sweep (for example, expire overdue waitlist
    // offers) before seats are reserved, without bookingService knowing about
    // the waitlist service.
    setOnBeforeReserve(fn) {
      onBeforeReserve = fn;
    },

    async book(actorId, input) {
      const userId = requireActor(actorId);
      if (input === null || typeof input !== 'object' || Array.isArray(input)) {
        throw new DomainError('VALIDATION', 'Request body must be a JSON object');
      }
      const { tierId, quantity } = input;
      requireText(tierId, 'tierId');
      requireQuantity(quantity);

      // Expired waitlist offers are released before new seats are sold.
      if (onBeforeReserve) await onBeforeReserve();

      const tier = await repository.findTier(tierId);
      if (!tier) throw new DomainError('NOT_FOUND', 'Ticket tier not found');
      const event = await repository.findEvent(tier.eventId);
      if (!event || event.status !== 'published') {
        throw new DomainError('INVALID_STATE', 'This event is not open for booking');
      }

      // One atomic step decides who gets the seats.
      if (!(await repository.reserveSeats(tierId, quantity))) {
        throw soldOutError((await repository.findTier(tierId)) ?? tier);
      }

      try {
        return await createBookingRecord({ userId, eventId: event.id, tier, quantity });
      } catch (error) {
        await releaseSeats(tierId, quantity);
        throw error;
      }
    },

    // Used by waitlistService.acceptOffer when seats are already reserved.
    async createBookingFromHeldSeats({ userId, tierId, quantity }) {
      const tier = await repository.findTier(tierId);
      if (!tier) throw new DomainError('NOT_FOUND', 'Ticket tier not found');
      return createBookingRecord({ userId, eventId: tier.eventId, tier, quantity });
    },

    async listMine(actorId) {
      const bookings = await repository.listBookingsForUser(requireActor(actorId));
      return Promise.all(
        bookings.map(async (booking) => {
          const [event, tier] = await Promise.all([
            repository.findEvent(booking.eventId),
            repository.findTier(booking.tierId),
          ]);
          return {
            ...toPublicBooking(booking),
            event: event && { title: event.title, city: event.city, venue: event.venue, startsAt: event.startsAt },
            tierName: tier?.name,
          };
        }),
      );
    },

    async getBooking(actorId, reference) {
      return toPublicBooking(await getOwnBooking(requireActor(actorId), reference));
    },

    async previewRefund(actorId, reference) {
      const booking = await getOwnBooking(requireActor(actorId), reference);
      if (booking.status === 'pending') {
        return {
          reference: booking.reference,
          status: booking.status,
          amountCents: booking.amountCents,
          refundCents: 0,
          refundPercent: 0,
          policyTier: 'unpaid',
        };
      }
      assertTransition(booking.status, 'refunded');
      const event = await repository.findEvent(booking.eventId);
      if (!event) throw new DomainError('NOT_FOUND', 'Event not found');
      const quote = calculateRefund({
        amountCents: booking.amountCents,
        startsAt: event.startsAt,
        now: now(),
      });
      return {
        reference: booking.reference,
        status: booking.status,
        amountCents: booking.amountCents,
        startsAt: event.startsAt,
        ...quote,
      };
    },

    async pay(actorId, reference, input) {
      const booking = await getOwnBooking(requireActor(actorId), reference);
      assertTransition(booking.status, 'paid');

      // Check unpaid hold expiry before charging the card.
      const current = now();
      if (booking.holdUntil && booking.holdUntil <= current.toISOString()) {
        const expired = await repository.transitionBookingStatus(booking.reference, ['pending'], {
          status: 'cancelled',
          cancelledAt: current.toISOString(),
        });
        if (expired) {
          await releaseSeats(booking.tierId, booking.quantity);
        }
        throw new DomainError('BOOKING_EXPIRED', 'This booking expired before payment was completed');
      }

      const paymentToken = requireText(input?.paymentToken, 'paymentToken');

      const charge = await paymentGateway.charge({
        amountCents: booking.amountCents,
        paymentToken,
        idempotencyKey: booking.reference,
      });
      if (charge.status !== 'succeeded') {
        throw new DomainError('PAYMENT_DECLINED', 'The card was declined. Try another card.');
      }

      const updated = await repository.transitionBookingStatus(booking.reference, ['pending'], {
        status: 'paid',
        chargeId: charge.chargeId,
        paidAt: now().toISOString(),
      });
      if (!updated) {
        // Another request transitioned this booking while the charge ran.
        const latest = await repository.findBookingByReference(booking.reference);
        assertTransition(latest?.status ?? 'cancelled', 'paid');
        throw new DomainError('INVALID_TRANSITION', 'Booking could not be marked as paid');
      }
      return toPublicBooking(updated);
    },

    async cancel(actorId, reference) {
      const booking = await getOwnBooking(requireActor(actorId), reference);
      assertTransition(booking.status, 'cancelled');

      const current = now();
      const nowIso = current.toISOString();

      if (booking.status === 'pending') {
        const cancelled = await repository.transitionBookingStatus(booking.reference, ['pending'], {
          status: 'cancelled',
          cancelledAt: nowIso,
        });
        if (!cancelled) {
          const latest = await repository.findBookingByReference(booking.reference);
          assertTransition(latest?.status ?? 'cancelled', 'cancelled');
          throw new DomainError('INVALID_TRANSITION', 'Booking can no longer be cancelled');
        }
        await releaseSeats(booking.tierId, booking.quantity);
        return toPublicBooking(cancelled);
      }

      // Paid booking: apply refund policy, transition atomically FIRST so two
      // simultaneous cancels cannot both refund or release seats twice.
      const event = await repository.findEvent(booking.eventId);
      if (!event) throw new DomainError('NOT_FOUND', 'Event not found');
      const quote = calculateRefund({
        amountCents: booking.amountCents,
        startsAt: event.startsAt,
        now: current,
      });

      const refunded = await repository.transitionBookingStatus(booking.reference, ['paid'], {
        status: 'refunded',
        refundCents: quote.refundCents,
        refundedAt: nowIso,
      });
      if (!refunded) {
        const latest = await repository.findBookingByReference(booking.reference);
        assertTransition(latest?.status ?? 'refunded', 'cancelled');
        throw new DomainError('INVALID_TRANSITION', 'Booking has already been cancelled or refunded');
      }

      let finalBooking = refunded;
      if (quote.refundCents > 0 && paymentGateway.refund) {
        let refundResult;
        try {
          refundResult = await paymentGateway.refund({
            chargeId: booking.chargeId,
            amountCents: quote.refundCents,
            idempotencyKey: `refund:${booking.reference}`,
          });
        } catch {
          refundResult = null;
        }
        if (!refundResult || (refundResult.status && refundResult.status !== 'succeeded')) {
          // The refund did not go through: put the booking back to paid so the
          // attendee can retry. Seats are only released after a successful refund.
          const rolledBack = await rollbackRefund(booking.reference);
          if (!rolledBack) {
            throw new DomainError('REFUND_FAILED', 'The refund failed and the booking could not be restored. Please contact support.');
          }
          throw new DomainError('REFUND_FAILED', 'The refund could not be processed. Please try again.');
        }
        if (refundResult.refundId) {
          finalBooking = await repository.updateBooking({ ...refunded, refundId: refundResult.refundId });
        }
      }

      await releaseSeats(booking.tierId, booking.quantity);
      return {
        ...toPublicBooking(finalBooking),
        refundPercent: quote.refundPercent,
        policyTier: quote.policyTier,
      };
    },

    async expirePendingBookings() {
      const nowIso = now().toISOString();
      const overdue = await repository.listExpiredPendingBookings(nowIso);
      const expired = [];

      for (const booking of overdue) {
        const transitioned = await repository.transitionBookingStatus(booking.reference, ['pending'], {
          status: 'cancelled',
          cancelledAt: nowIso,
        });
        if (transitioned) {
          expired.push(transitioned);
          await releaseSeats(booking.tierId, booking.quantity);
        }
      }

      return expired;
    },
  };
}
