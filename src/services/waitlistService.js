// Build 8: waitlist with FIFO ordering and timed offers that truly hold seats.

import { DomainError } from '../domain/errors.js';
import { newId } from '../domain/ids.js';
import { requireQuantity, requireText, seatsLeft } from '../domain/validation.js';
import { requireActor } from './eventService.js';

export const DEFAULT_OFFER_MS = 10 * 60 * 1000;

export function createWaitlistService({
  repository,
  seatService,
  bookingService,
  now = () => new Date(),
  offerMs = DEFAULT_OFFER_MS,
}) {
  async function offerNextForTier(tierId) {
    const offered = [];
    const waiting = await repository.listWaitlistForTier(tierId, 'waiting');

    for (const entry of waiting) {
      // Reserve seats FIRST so no concurrent booking can steal the offered seat.
      const reserved = await repository.reserveSeats(tierId, entry.quantity);
      if (!reserved) {
        // This waiter's full party does not fit yet. Keep them waiting in
        // place and let smaller parties behind them use the freed seats.
        continue;
      }

      const offeredAt = now();
      const offerExpiresAt = new Date(offeredAt.getTime() + offerMs).toISOString();
      const updated = await repository.transitionWaitlistStatus(entry.id, 'waiting', {
        status: 'offered',
        offeredAt: offeredAt.toISOString(),
        offerExpiresAt,
      });

      if (updated) {
        offered.push(updated);
      } else {
        await repository.releaseSeats(tierId, entry.quantity);
      }
    }

    return offered;
  }

  // Register hook so any seat release (cancel or expiry) offers freed seats.
  if (seatService?.setOnSeatsFreed) {
    seatService.setOnSeatsFreed(offerNextForTier);
  }

  async function expireExpiredOffers() {
    const nowIso = now().toISOString();
    const overdue = await repository.listExpiredWaitlistOffers(nowIso);
    const expired = [];

    for (const entry of overdue) {
      const transitioned = await repository.transitionWaitlistStatus(entry.id, 'offered', { status: 'expired' });
      if (transitioned) {
        expired.push(transitioned);
        await seatService.releaseSeatsAndOffer(entry.tierId, entry.quantity);
      }
    }

    return expired;
  }

  return {
    offerNextForTier,

    async join(actorId, input) {
      const userId = requireActor(actorId);
      if (input === null || typeof input !== 'object' || Array.isArray(input)) {
        throw new DomainError('VALIDATION', 'Request body must be a JSON object');
      }
      const tierId = requireText(input.tierId, 'tierId');
      const quantity = input.quantity === undefined ? 1 : requireQuantity(input.quantity);

      const tier = await repository.findTier(tierId);
      if (!tier) throw new DomainError('NOT_FOUND', 'Ticket tier not found');
      const event = await repository.findEvent(tier.eventId);
      if (!event || event.status !== 'published') {
        throw new DomainError('INVALID_STATE', 'This event is not open');
      }

      const existing = await repository.findActiveWaitlistEntry(tierId, userId);
      if (existing) {
        throw new DomainError('ALREADY_ON_WAITLIST', 'You are already on the waitlist for this tier');
      }

      if (seatsLeft(tier) > 0) {
        throw new DomainError('NOT_SOLD_OUT', 'Seats are still available in this tier');
      }

      const entry = {
        id: newId(),
        tierId,
        eventId: event.id,
        userId,
        quantity,
        status: 'waiting',
        createdAt: now().toISOString(),
      };
      try {
        return await repository.insertWaitlistEntry(entry);
      } catch (error) {
        if (/UNIQUE/i.test(String(error.message))) {
          throw new DomainError('ALREADY_ON_WAITLIST', 'You are already on the waitlist for this tier');
        }
        throw error;
      }
    },

    async listMine(actorId) {
      const userId = requireActor(actorId);
      // Lazy sweep: an overdue offer is expired and passed on as soon as a
      // waiter looks at their waitlist, even if the maintenance job has not run.
      await expireExpiredOffers();
      const entries = await repository.listWaitlistForUser(userId);
      return Promise.all(
        entries.map(async (entry) => {
          const [event, tier] = await Promise.all([
            repository.findEvent(entry.eventId),
            repository.findTier(entry.tierId),
          ]);
          const { userId: _hidden, ...visible } = entry;
          return {
            ...visible,
            tierName: tier?.name,
            priceCents: tier?.priceCents,
            event: event && {
              id: event.id,
              title: event.title,
              city: event.city,
              venue: event.venue,
              startsAt: event.startsAt,
            },
          };
        }),
      );
    },

    async acceptOffer(actorId, entryId) {
      const userId = requireActor(actorId);
      const entry = await repository.findWaitlistEntry(entryId);
      if (!entry) throw new DomainError('NOT_FOUND', 'Waitlist entry not found');
      if (entry.userId !== userId) {
        throw new DomainError('FORBIDDEN', 'Only the person who received this offer can accept it');
      }
      if (entry.status === 'expired') {
        throw new DomainError('OFFER_EXPIRED', 'This waitlist offer has expired');
      }
      if (entry.status !== 'offered') {
        throw new DomainError('INVALID_STATE', 'This waitlist entry does not have an active offer');
      }

      const current = now();
      if (entry.offerExpiresAt && entry.offerExpiresAt <= current.toISOString()) {
        // Expire it atomically and pass the seats to the next person in line.
        const expired = await repository.transitionWaitlistStatus(entry.id, 'offered', { status: 'expired' });
        if (expired) {
          await seatService.releaseSeatsAndOffer(entry.tierId, entry.quantity);
        }
        throw new DomainError('OFFER_EXPIRED', 'This waitlist offer has expired');
      }

      const accepted = await repository.transitionWaitlistStatus(entry.id, 'offered', {
        status: 'accepted',
        acceptedAt: current.toISOString(),
      });
      if (!accepted) {
        throw new DomainError('OFFER_EXPIRED', 'This waitlist offer is no longer available');
      }

      try {
        const booking = await bookingService.createBookingFromHeldSeats({
          userId,
          tierId: entry.tierId,
          quantity: entry.quantity,
        });
        return { entry: accepted, booking };
      } catch (error) {
        // Give the seats back if booking creation unexpectedly failed.
        await seatService.releaseSeatsAndOffer(entry.tierId, entry.quantity);
        throw error;
      }
    },

    async expireOffers() {
      return expireExpiredOffers();
    },
  };
}
