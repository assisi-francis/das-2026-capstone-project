import { randomBytes } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import {
  AUTH_SECRET,
  DATABASE_PATH,
  HOLD_MS,
  MAINTENANCE_INTERVAL_MS,
  PORT,
  TICKET_SECRET,
  WAITLIST_OFFER_MS,
} from './config.js';
import { createAppServer } from './http/app.js';
import { Router } from './http/router.js';
import { registerApiRoutes } from './http/routes.js';
import { createMaintenanceJob } from './jobs/maintenance.js';
import { systemClock } from './lib/clock.js';
import { createMockPaymentGateway } from './lib/mockPaymentGateway.js';
import { createRateLimiter } from './lib/rateLimit.js';
import { signTicketToken } from './lib/ticketToken.js';
import { createSqliteRepository } from './repositories/sqlite.js';
import { createAuthService } from './services/authService.js';
import { createBookingService } from './services/bookingService.js';
import { createCheckinService } from './services/checkinService.js';
import { createEventService } from './services/eventService.js';
import { createSeatService } from './services/seatService.js';
import { createWaitlistService } from './services/waitlistService.js';

// The one place where the layers are wired together. Tests call this too, and
// can pass in their own repository, clock, secrets, or payment gateway.
export function createTicketingServer({
  repository = createSqliteRepository(),
  paymentGateway = createMockPaymentGateway(),
  clock = systemClock,
  authSecret = AUTH_SECRET ?? randomBytes(32).toString('hex'),
  ticketSecret = TICKET_SECRET,
  holdMs = HOLD_MS,
  offerMs = WAITLIST_OFFER_MS,
  loginRateLimiter = createRateLimiter({ max: 20, windowMs: 60_000, now: clock.nowMs }),
  checkinRateLimiter = createRateLimiter({ max: 60, windowMs: 60_000, now: clock.nowMs }),
  maintenanceIntervalMs = MAINTENANCE_INTERVAL_MS,
} = {}) {
  const signTicket = ticketSecret
    ? (reference) => signTicketToken(reference, ticketSecret, { now: clock.nowMs })
    : undefined;

  const seatService = createSeatService({ repository });
  const eventService = createEventService({ repository });
  const bookingService = createBookingService({
    repository,
    paymentGateway,
    seatService,
    signTicket,
    now: clock.now,
    holdMs,
  });
  const waitlistService = createWaitlistService({
    repository,
    seatService,
    bookingService,
    now: clock.now,
    offerMs,
  });
  // Expire overdue waitlist offers lazily before a new booking takes seats.
  bookingService.setOnBeforeReserve(() => waitlistService.expireOffers());
  const checkinService = createCheckinService({
    repository,
    ticketSecret,
    now: clock.now,
  });
  const authService = createAuthService({ repository, authSecret, now: clock.nowMs });
  const maintenanceJob = createMaintenanceJob({
    bookingService,
    waitlistService,
    intervalMs: maintenanceIntervalMs,
  });

  const router = registerApiRoutes(new Router(), {
    eventService,
    bookingService,
    authService,
    waitlistService,
    checkinService,
    loginRateLimiter,
    checkinRateLimiter,
    authSecret,
    now: clock.nowMs,
  });

  const server = createAppServer({ router });
  // Attach for tests that call runOnce() directly or inspect services.
  server.maintenanceJob = maintenanceJob;
  server.services = { eventService, bookingService, waitlistService, checkinService, authService, seatService };
  return server;
}

// The real server keeps its data in a SQLite file, so it survives a restart.
export function startServer(port = PORT, databasePath = DATABASE_PATH) {
  const repository = createSqliteRepository({ path: databasePath });
  const server = createTicketingServer({ repository });
  server.maintenanceJob.start();
  server.on('close', () => {
    server.maintenanceJob.stop();
    repository.close();
  });
  server.listen(port, () => {
    console.log(`Event ticketing server listening on port ${port}`);
    console.log(`Data is stored in ${databasePath}`);
    if (!AUTH_SECRET) console.log('AUTH_SECRET is not set: logins end when the server restarts.');
    if (!TICKET_SECRET) console.log('TICKET_SECRET is not set: QR ticket signing and check-in are disabled.');
  });

  const shutDown = () => server.close(() => process.exit(0));
  process.once('SIGINT', shutDown);
  process.once('SIGTERM', shutDown);
  return server;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  startServer();
}
