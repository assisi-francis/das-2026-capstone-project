// Build 8: scheduled job that expires unpaid bookings and overdue waitlist
// offers. Tests call runOnce() directly; the server runs it on an interval.

export function createMaintenanceJob({ bookingService, waitlistService, intervalMs = 30_000 }) {
  let timer = null;
  let running = false;

  async function runOnce() {
    if (running) return { expiredBookings: [], expiredOffers: [] };
    running = true;
    try {
      const expiredBookings = await bookingService.expirePendingBookings();
      const expiredOffers = waitlistService ? await waitlistService.expireOffers() : [];
      return { expiredBookings, expiredOffers };
    } finally {
      running = false;
    }
  }

  return {
    runOnce,

    start() {
      if (timer) return;
      timer = setInterval(() => {
        runOnce().catch((error) => {
          console.error('Maintenance job error:', error.message);
        });
      }, intervalMs);
      // Do not keep the Node process alive just for the background timer.
      if (typeof timer.unref === 'function') timer.unref();
    },

    stop() {
      if (!timer) return;
      clearInterval(timer);
      timer = null;
    },
  };
}
