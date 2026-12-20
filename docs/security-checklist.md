# Security Checklist (Build 9)

| Area | Threat | How we protect against it |
|---|---|---|
| Passwords | Credential leaks from a database dump | `src/lib/password.js` hashes with `scrypt`, a random 16-byte salt per password, and compares with `crypto.timingSafeEqual`. Plaintext passwords are never stored, logged, or returned. |
| Account enumeration | Attackers discovering which emails exist | `src/services/authService.js` always runs `verifyPassword` against a dummy hash for unknown emails and returns the exact same `INVALID_CREDENTIALS` error and message. |
| Login tokens | Forged tokens, role tampering, `alg: "none"` | `src/lib/token.js` signs HS256 tokens with `AUTH_SECRET`, enforces `alg === 'HS256'`, verifies with `timingSafeEqual`, and rejects expired tokens. |
| Authorization | Privilege escalation, reading another user's bookings, editing another organizer's events | `src/http/guards.js` enforces roles server-side (`requireRole`) and services enforce ownership on every booking, waitlist entry, and event mutation. |
| QR ticket tokens | Forged QR codes, leaking personal data in QR payloads | `src/lib/ticketToken.js` signs only `{ ref, iat }` (zero PII) with HMAC-SHA256 using a separate `TICKET_SECRET` env var (no production default) and compares in constant time. |
| Replay / concurrent door scans | Two staff admitting the same ticket at once | `src/repositories/sqlite.js` (`checkInBooking`) executes one atomic `UPDATE bookings SET status = 'checked_in' WHERE reference = ? AND status = 'paid'`. Only one request changes a row; the other gets `409 DUPLICATE_SCAN` with the first scan timestamp. |
| Overselling & double refunds | Concurrent bookings or double cancellations | Atomic `reserveSeats` SQLite `UPDATE` with `CHECK (sold >= 0 AND sold <= capacity)`, and atomic compare-and-set (`transitionBookingStatus`) so refunds and seat releases run exactly once. |
| SQL injection | Malicious input interpreted as SQL | Every SQLite query uses prepared `?` placeholders (`src/repositories/sqlite.js`). |
| Path traversal | Reading files outside `public/` | `src/http/app.js` resolves paths against `publicDirectory` and checks `realpath` stays inside the root before serving. |
| XSS & clickjacking | Untrusted data injected into DOM, inline script execution, framing | `public/js/ui.js` builds DOM nodes via `textContent` (never `innerHTML` for data). `src/http/securityHeaders.js` sends `Content-Security-Policy` (`script-src 'self'`), `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`, and `X-Frame-Options: DENY`. |
| Brute force / abuse | Flooding login or check-in endpoints | `src/lib/rateLimit.js` rate-limits `POST /api/auth/login` (20 req/min/IP) and `POST /api/checkin` (60 req/min/IP), returning `429 RATE_LIMITED` with `Retry-After`. |
| Error leakage | Exposing stack traces or internal details | `src/http/app.js` returns `{ error: { code, message } }` for all errors and hides unexpected exception details behind `500 INTERNAL_ERROR`. |
| Secrets in Git | Accidentally committing keys or `.env` | `.env` is in `.gitignore`; `.env.example` holds placeholder names only. |
