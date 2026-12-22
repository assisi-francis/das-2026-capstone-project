// Build 9: staff door check-in using signed QR tokens and an atomic UPDATE
// so two simultaneous scans of the same ticket admit exactly one person.

import { DomainError } from '../domain/errors.js';
import { requireText } from '../domain/validation.js';
import { verifyTicketToken } from '../lib/ticketToken.js';

export function createCheckinService({ repository, ticketSecret, now = () => new Date() }) {
  return {
    async checkin(input) {
      if (input === null || typeof input !== 'object' || Array.isArray(input)) {
        throw new DomainError('VALIDATION', 'Request body must be a JSON object');
      }
      const token = requireText(input.token, 'token');
      const expectedEventId = input.eventId === undefined || input.eventId === ''
        ? undefined
        : requireText(input.eventId, 'eventId');

      if (!ticketSecret) {
        throw new DomainError('SERVICE_UNAVAILABLE', 'TICKET_SECRET is not configured on the server');
      }

      const verified = verifyTicketToken(token, ticketSecret);
      if (!verified) {
        throw new DomainError('INVALID_TICKET', 'Ticket QR code is invalid or has been tampered with');
      }

      const booking = await repository.findBookingByReference(verified.ref);
      if (!booking) {
        throw new DomainError('INVALID_TICKET', 'Ticket booking was not found');
      }

      if (expectedEventId && booking.eventId !== expectedEventId) {
        throw new DomainError('WRONG_EVENT', 'This ticket is for a different event');
      }

      if (booking.status === 'cancelled' || booking.status === 'refunded') {
        throw new DomainError('INVALID_TRANSITION', `This ticket has been ${booking.status} and cannot be used`);
      }

      if (booking.status === 'pending') {
        throw new DomainError('INVALID_TRANSITION', 'This booking has not been paid yet');
      }

      const checkedInAt = now().toISOString();
      // Single atomic UPDATE: if two staff scan at the exact same moment, only one succeeds.
      const updated = await repository.checkInBooking(booking.reference, checkedInAt);
      if (!updated) {
        const latest = await repository.findBookingByReference(booking.reference);
        if (latest?.status === 'checked_in') {
          throw new DomainError(
            'DUPLICATE_SCAN',
            `Ticket already checked in at ${latest.checkedInAt}`,
            { checkedInAt: latest.checkedInAt, reference: latest.reference },
          );
        }
        throw new DomainError(
          'INVALID_TRANSITION',
          `This ticket is ${latest?.status ?? 'unavailable'} and cannot be checked in`,
        );
      }

      const [event, tier] = await Promise.all([
        repository.findEvent(updated.eventId),
        repository.findTier(updated.tierId),
      ]);

      return {
        status: 'admitted',
        reference: updated.reference,
        eventId: updated.eventId,
        eventTitle: event?.title,
        tierName: tier?.name,
        quantity: updated.quantity,
        checkedInAt: updated.checkedInAt,
      };
    },
  };
}
