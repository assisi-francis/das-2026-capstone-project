import { fileURLToPath } from 'node:url';

const portValue = process.env.PORT;
export const PORT = portValue === undefined || portValue === '' ? 3000 : Number(portValue);

if (!Number.isInteger(PORT) || PORT < 0 || PORT > 65535) {
  throw new RangeError('PORT must be an integer between 0 and 65535');
}

// Where the server keeps its SQLite file. data/ is in .gitignore.
const DEFAULT_DATABASE_PATH = fileURLToPath(new URL('../data/ticketing.db', import.meta.url));
export const DATABASE_PATH = process.env.DATABASE_PATH || DEFAULT_DATABASE_PATH;

// Build 7/9: the secret that signs login tokens. Set AUTH_SECRET to a long random
// string (at least 16 characters) and never commit it. If it is not set, the
// server makes a random one each time it starts, so everyone is logged out on
// a restart.
export const AUTH_SECRET = process.env.AUTH_SECRET || undefined;

// Build 9: separate secret for signing QR ticket tokens. No default in
// production code: if unset, QR signing/check-in refuses to run unless a caller
// (or server startup warning) provides TICKET_SECRET.
export const TICKET_SECRET = process.env.TICKET_SECRET || undefined;

// Build 8: hold and waitlist offer durations (configurable via env).
function positiveMinutes(name, fallback) {
  const raw = process.env[name];
  if (raw === undefined || raw === '') return fallback * 60 * 1000;
  const parsed = Number(raw);
  if (!Number.isFinite(parsed) || parsed <= 0) {
    throw new RangeError(`${name} must be a positive number of minutes`);
  }
  return Math.round(parsed * 60 * 1000);
}

export const HOLD_MS = positiveMinutes('HOLD_MINUTES', 10);
export const WAITLIST_OFFER_MS = positiveMinutes('WAITLIST_OFFER_MINUTES', 10);
export const MAINTENANCE_INTERVAL_MS = 30 * 1000;
