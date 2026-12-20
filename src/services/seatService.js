// Build 8: coordinates releasing seats and immediately offering them to the
// waitlist so freed seats are held for the next person in FIFO order.

export function createSeatService({ repository, onSeatsFreed }) {
  let listener = onSeatsFreed ?? null;

  return {
    setOnSeatsFreed(fn) {
      listener = fn;
    },

    async releaseSeatsAndOffer(tierId, quantity) {
      const released = await repository.releaseSeats(tierId, quantity);
      if (released && listener) {
        await listener(tierId);
      }
      return released;
    },
  };
}
