// Build 4: a repository that keeps everything in memory.
// It only reads and writes. Every rule lives in the services.
// Build 5 adds src/repositories/sqlite.js with the same async methods. The
// server uses SQLite; this one stays for fast tests and comparison.
//
// Records are copied in and out, so a caller can never change stored data by
// editing an object it was handed. That is how a real database behaves too.

const copy = (record) => (record === undefined ? undefined : structuredClone(record));

export function createMemoryRepository() {
  const users = new Map(); // userId -> user
  const events = new Map(); // eventId -> event
  const tiers = new Map(); // tierId -> tier
  const bookings = new Map(); // reference -> booking  (O(1) lookup by reference)
  const waitlist = new Map(); // entryId -> waitlistEntry
  let waitlistSeq = 0;

  return {
    async insertUser(user) {
      if ([...users.values()].some((existing) => existing.email === user.email)) {
        throw new Error('UNIQUE constraint failed: users.email');
      }
      users.set(user.id, copy(user));
      return copy(user);
    },
    async findUserByEmail(email) {
      return copy([...users.values()].find((user) => user.email === email));
    },
    async findUserById(id) {
      return copy(users.get(id));
    },

    async insertEvent(event) {
      events.set(event.id, copy(event));
      return copy(event);
    },
    async findEvent(id) {
      return copy(events.get(id));
    },
    async updateEvent(event) {
      events.set(event.id, copy(event));
      return copy(event);
    },
    async listEvents() {
      return [...events.values()].map(copy);
    },
    async listEventsByOrganizer(organizerId) {
      return [...events.values()].filter((event) => event.organizerId === organizerId).map(copy);
    },

    async insertTier(tier) {
      tiers.set(tier.id, copy(tier));
      return copy(tier);
    },
    async findTier(id) {
      return copy(tiers.get(id));
    },
    async updateTier(tier) {
      tiers.set(tier.id, copy(tier));
      return copy(tier);
    },
    async listTiersForEvent(eventId) {
      return [...tiers.values()].filter((tier) => tier.eventId === eventId).map(copy);
    },

    // The same contract as sqlite.js: check and take the seats in one step.
    // There is no `await` between the check and the change, and JavaScript
    // runs one piece of code at a time, so no other request can get in between.
    async reserveSeats(tierId, quantity) {
      const tier = tiers.get(tierId);
      if (!tier || tier.sold + quantity > tier.capacity) return false;
      tier.sold += quantity;
      return true;
    },
    async releaseSeats(tierId, quantity) {
      const tier = tiers.get(tierId);
      if (!tier || tier.sold < quantity) return false;
      tier.sold -= quantity;
      return true;
    },

    async insertBooking(booking) {
      bookings.set(booking.reference, copy(booking));
      return copy(booking);
    },
    async findBookingByReference(reference) {
      return copy(bookings.get(reference));
    },
    async listBookingsForUser(userId) {
      // Newest first, the same order as sqlite.js.
      return [...bookings.values()].filter((booking) => booking.userId === userId).reverse().map(copy);
    },
    async updateBooking(booking) {
      bookings.set(booking.reference, copy(booking));
      return copy(booking);
    },
    // Atomic compare-and-set: updates only if current status is in expectedStatuses.
    async transitionBookingStatus(reference, expectedStatuses, patch) {
      const current = bookings.get(reference);
      if (!current || !expectedStatuses.includes(current.status)) return null;
      const updated = { ...current, ...patch };
      bookings.set(reference, copy(updated));
      return copy(updated);
    },
    async checkInBooking(reference, checkedInAt) {
      return this.transitionBookingStatus(reference, ['paid'], { status: 'checked_in', checkedInAt });
    },
    async listExpiredPendingBookings(nowIso) {
      return [...bookings.values()]
        .filter((b) => b.status === 'pending' && b.holdUntil && b.holdUntil <= nowIso)
        .map(copy);
    },

    async insertWaitlistEntry(entry) {
      for (const existing of waitlist.values()) {
        if (
          existing.tierId === entry.tierId &&
          existing.userId === entry.userId &&
          (existing.status === 'waiting' || existing.status === 'offered')
        ) {
          throw new Error('UNIQUE constraint failed: waitlist_active_user_tier');
        }
      }
      waitlistSeq += 1;
      const stored = { ...copy(entry), _seq: waitlistSeq };
      waitlist.set(entry.id, stored);
      const { _seq, ...clean } = stored;
      return copy(clean);
    },
    async findWaitlistEntry(id) {
      const found = waitlist.get(id);
      if (!found) return undefined;
      const { _seq, ...clean } = found;
      return copy(clean);
    },
    async findActiveWaitlistEntry(tierId, userId) {
      for (const entry of waitlist.values()) {
        if (
          entry.tierId === tierId &&
          entry.userId === userId &&
          (entry.status === 'waiting' || entry.status === 'offered')
        ) {
          const { _seq, ...clean } = entry;
          return copy(clean);
        }
      }
      return undefined;
    },
    async listWaitlistForTier(tierId, status) {
      return [...waitlist.values()]
        .filter((entry) => entry.tierId === tierId && (status === undefined || entry.status === status))
        .sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a._seq - b._seq)
        .map(({ _seq, ...clean }) => copy(clean));
    },
    async listWaitlistForUser(userId) {
      return [...waitlist.values()]
        .filter((entry) => entry.userId === userId)
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt) || b._seq - a._seq)
        .map(({ _seq, ...clean }) => copy(clean));
    },
    async listExpiredWaitlistOffers(nowIso) {
      return [...waitlist.values()]
        .filter((entry) => entry.status === 'offered' && entry.offerExpiresAt && entry.offerExpiresAt <= nowIso)
        .sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a._seq - b._seq)
        .map(({ _seq, ...clean }) => copy(clean));
    },
    async transitionWaitlistStatus(id, expectedStatus, patch) {
      const current = waitlist.get(id);
      if (!current || current.status !== expectedStatus) return null;
      const updated = { ...current, ...patch };
      waitlist.set(id, updated);
      const { _seq, ...clean } = updated;
      return copy(clean);
    },

    close() {},
  };
}
