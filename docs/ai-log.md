# AI log

Every time you give an AI tool a significant prompt, add an entry. Three lines each.
"Nothing was wrong" is allowed, but it is rarely true. Your instructor will read this.

## Build 1

### Prompt 1: Build 1 domain core (docs/build-1.md)
- **What I asked:** The Build 1 prompt: a `DomainError` carrying a machine-readable code, `node:crypto` ids and readable reference codes, a linked-list FIFO `Queue`, the domain rules (`createStore`, `createEvent`, `addTier`, `bookTickets`, `cancelBooking`, `findBookingByReference`, `joinWaitlist`), `scripts/demo.js` and `scripts/benchmark-lookup.js`, and the `demo`/`benchmark` scripts in `package.json`.
- **What came back:** `src/domain/errors.js`, `ids.js`, `waitlistQueue.js`, `inventory.js`, `scripts/demo.js`, `scripts/benchmark-lookup.js`, and `package.json` with `"type": "module"`.
- **What was wrong (or "nothing"):** Reviewing against the rules found that a cancelled booking could be cancelled again (releasing seats twice) and that quantities of 0, 11 or 2.5 were not rejected. Added the missing state and input checks so a failed booking or cancel changes nothing. Checked that `waitlistQueue.js` is O(1) with real private fields and no `array.shift()`, and confirmed with the benchmark that `Map.get` stays flat while `Array.find` grows when `BOOKINGS` is doubled.

## Build 2

### Prompt 1: Build 2 prompt (docs/build-2.md)
- **What I asked:** Add `src/domain/sorting.js` (our own stable merge sort, no `Array.prototype.sort`, returns a new array), `publishEvent` and `listEventSummaries` in `inventory.js`, pure `src/domain/eventSearch.js` (`filterEvents`, `sortEvents`, `searchEvents`), the `npm test` script and `node:test` coverage for S02, S03, S05, S06 and the S04 criteria our class wrote.
- **What came back:** The merge sort and comparator, event summaries with draft hiding, event search/filter/sort functions with tie-breaking by title then id, and the first tests under `test/`.
- **What was wrong (or "nothing"):** The first draft mutated the input array while filtering, broke date ties with an unstable shortcut, and treated a date-only `to` as midnight so events later that day were left out. Replaced with a stable merge sort, copied inputs, and made a date-only `to` cover the whole day. We filled in the three S04 acceptance criteria in `docs/build-2.md` in pairs before pasting the prompt.

### Prompt 2: check every acceptance criterion
- **What I asked:** Re-read every criterion in `docs/build-2.md` and add missing boundary tests: case-insensitive search, inclusive date ranges, events with no tiers under price filters, unchanged input lists, sort stability and every error code.
- **What came back:** Extra tests in `test/eventSearch.test.js` and `test/sorting.test.js`, plus small fixes to validation helpers.
- **What was wrong (or "nothing"):** Price filtering counted events with no ticket tiers as price 0 instead of leaving them out, and a fractional `maxPriceCents` was accepted. Fixed both, then ran `npm test` until the whole suite passed.

## Build 3

### Prompt 1: Build 3 prompt (docs/build-3.md)
- **What I asked:** Add the architecture diagrams, booking state machine, Node HTTP router/server, configuration, startup script, and tests.
- **What came back:** A layered architecture document, explicit booking transitions, static-file HTTP server, `/health` route, startup configuration, and `node:test` coverage.
- **What was wrong (or "nothing"):** The first server draft relied on an implicit response/request property for HEAD handling and had redundant error-status logic; both were simplified. Added a regression test proving static requests cannot escape `public/`.

## Build 4

### Prompt 1: Build 4 prompt (docs/build-4.md)
- **What I asked:** The Build 4 prompt: an in-memory repository, event and booking services, a mock payment gateway, the API routes, `docs/api-examples.md` and API tests that start the real server.
- **What came back:** `src/repositories/memory.js`, `src/services/eventService.js`, `src/services/bookingService.js`, `src/lib/mockPaymentGateway.js`, `src/http/routes.js`, wiring in `src/server.js`, an error-code-to-status map in `src/http/app.js`, `docs/api-examples.md` and `test/api.test.js`.
- **What was wrong (or "nothing"):** In the Build 3 code, every DomainError came back as 400, so `SOLD_OUT` and `NOT_FOUND` would have had the wrong status; added one code-to-status map in `app.js`. The validation helpers lived privately inside `inventory.js`, so reusing them meant moving them to `src/domain/validation.js` rather than copying. Known gap left on purpose: two bookings at the same moment can both take the last seat (Build 5). *(My own review: add what you find when you read the code.)*
- **Rules I was unsure about:** whether `venue` is required (kept optional, as in Build 2); whether a stranger paying someone else's booking should get 403 or 404 (chose 403 `FORBIDDEN`); added `unpublish`, `GET /api/events/:id` and `GET /api/bookings/:reference`, which the prompt did not list but S04 and the curl examples need.

## Build 5

### Prompt 1: move to SQLite and reproduce the problem (docs/build-5.md)
- **What I asked:** `src/db/schema.sql` and `src/db/connection.js` on `node:sqlite`, a SQLite repository with the same methods as `memory.js`, `scripts/seed.js`, and `scripts/oversell-demo.js` firing 50 bookings at the last seat with `Promise.all`.
- **What came back:** The schema (users, events, ticket_tiers, bookings with PRIMARY KEY, FOREIGN KEY, UNIQUE and CHECK, including `CHECK (sold >= 0 AND sold <= capacity)`), `src/repositories/sqlite.js` with prepared `?` statements, the seed and oversell scripts, and `seed`/`oversell` in `package.json`.
- **What was wrong (or "nothing"):** The CHECK on `sold` did **not** catch the bug: every racing request saved `sold = 9 + 1 = 10`, so the column looked right while 50 bookings existed for 1 seat (a lost update). The demo had to count rows in `bookings`, not just read `sold`. SQLite also ignores FOREIGN KEY unless `PRAGMA foreign_keys = ON` is set on every connection. There is no signup yet, so bookings would fail their FOREIGN KEY on `users`; the repository inserts a bare user row the first time an id is seen (`INSERT OR IGNORE`).
- **Rules I was unsure about:** whether `users` should exist before Build 7 (kept it, with name, email and role empty for now).

### Prompt 2: fix it
- **What I asked:** Reserve seats with one atomic UPDATE and use the changed-row count; add `test/oversell.test.js`; show the demo before and after.
- **What came back:** `reserveSeats` and `releaseSeats` in both repositories, `bookingService.book` using `reserveSeats` instead of read-check-write, `cancel` using `releaseSeats`, and the oversell test. Demo before: 50 succeeded, 59 bookings for 10 seats. After: 1 succeeded, 49 `SOLD_OUT`, 10 bookings for 10 seats.
- **Why a lock variable or a second check does not work:** A second check reads the same stale number, because every request can read before any of them writes; checking twice only makes the gap smaller, not gone. A lock variable lives in one Node process, so a second server process (or a script writing to the same database) never sees it, and a forgotten unlock after an error blocks every later booking.
- **What was wrong (or "nothing"):** If saving the booking failed after the seat was taken, the seat stayed taken forever; added a `releaseSeats` in a `catch`. I checked that the test fails without the fix by putting the Build 4 lines back: all 4 oversell tests failed, then passed again with the fix. Known gap for Build 8: two cancel requests at the same moment could both pass the status check (refunds must release seats exactly once).


## Build 6

### Prompt 1: Build 6 frontend on mock data (docs/build-6.md)
- **What I asked:** Build the plain HTML/CSS/JS website: `public/index.html` to browse, search, filter by city and maximum price, and sort events; `public/event.html` for one event, its tiers, a quantity picker and checkout; `public/js/ui.js` with a safe `el(tag, props, children)` helper; `public/js/mockData.js` and `public/js/api.js`; pages in `public/js/pages/`; and `public/css/styles.css`.
- **What came back:** The pages, DOM helper, mock data module, the API seam and styles. Pages called only functions exported by `api.js` and never called `fetch` directly.
- **What was wrong (or "nothing"):** The first draft rendered event text with `innerHTML`, allowed a sold-out tier's form to submit, and left the Pay button disabled forever after a declined card. Switched all data rendering to `textContent`/DOM nodes, marked sold-out tiers and disabled their forms, re-enabled Pay after `tok_declined` so the user can retry, and calculated the checkout countdown from a fixed deadline so it stops at zero instead of drifting.

## Build 7 (frontend connected)
- **What I asked:** Connect `public/` vanilla ES module pages to the real API using `Authorization: Bearer <token>`, adding `session.js`, `login.html`, `tickets.html`, and `organizer.html`.
- **What came back:** Replaced mock `public/js/api.js` with `fetch` + bearer token handling and 401 session expiry redirect, added `renderHeader()` in `ui.js`, and implemented `login`, `tickets`, and `organizer` pages with loading/error states and `el()`/`textContent` only.
- **What was wrong (or "nothing"):** `home.js` previously assumed every event always had at least one tier (`Math.min(...prices)`), which would display `Infinity` for tierless summaries from `/api/events`; switched to `event.minPriceCents` and added pagination controls.

## Build 8 (refunds, waitlist, expiry)
- **What I asked:** Add `clock.js`, `refundPolicy.js`, idempotent mock refunds, atomic compare-and-set cancel/expiry, waitlist FIFO offers that hold seats, maintenance job, UI refund preview/waitlist/countdown, and boundary/concurrency tests.
- **What came back:** Pure `calculateRefund`, `seatService.js`, `waitlistService.js`, updated `bookingService.js`, `src/jobs/maintenance.js`, schema migrations for existing SQLite DBs, and UI updates on `event.html` and `tickets.html`.
- **What was wrong (or "nothing"):** An existing Build 4 test asserted paid bookings could not be cancelled "for now"; updated it to match Build 8 S09 refund behaviour. Also updated `sqliteRepository.test.js` because newly created bookings now include `holdUntil`.

## Build 9 (QR check-in, CI, security)
- **What I asked:** Add separate-secret HMAC-SHA256 QR ticket tokens (no PII, no default secret), vendored `public/js/qr.js`, atomic staff check-in route and page, CSP/security headers, IP rate limiting, GitHub Actions CI, `.env.example`, and `docs/security-checklist.md`.
- **What came back:** `src/lib/ticketToken.js`, `src/services/checkinService.js`, `src/http/securityHeaders.js`, `src/lib/rateLimit.js`, `public/js/qr.js`, `public/checkin.html`, `.github/workflows/ci.yml`, `.env.example`, and tests.
- **What was wrong (or "nothing"):** `/docs` loads the Scalar API reference from a CDN with an inline script (checked by `test/httpApp.test.js`), so `securityHeaders.js` skips the strict `script-src 'self'` CSP only on `/docs` while enforcing it on every application page and API route.

## Pre-submission review fixes

### Prompt 1: close submission gaps and edge cases
- **What I asked:** Review the project against the submission checklist and fix what was missing: fill in the AI log entries for Builds 1, 2 and 6; bring the React `event-ui` up to the Builds 8-9 features (refund preview and cancel, waitlist join/offers with countdown, QR ticket display, staff check-in page); make a failed refund gateway call leave the booking paid and retryable; stop a waiter asking for more seats than are free from blocking smaller parties behind them; expire overdue waitlist offers lazily on waitlist reads and before a new booking.
- **What came back:** Complete AI log entries; React `api.js` helpers and `useMyWaitlist`/`QrCode`; updated `MyTickets.jsx`, `TicketForm.jsx`, `Staff.jsx` and README; rollback to `paid` with `502 REFUND_FAILED` when the gateway throws or declines; `continue` instead of `break` in `offerNextForTier`; lazy expiry in `listMine` and `beforeReserve`; new tests in `test/waitlistAndExpiry.test.js` and updated OpenAPI docs.
- **What was wrong (or "nothing"):** The old `event-ui` README still described a placeholder staff page and no server hold time, and the React app was missing features the vanilla `public/` pages already had. Found that the refund path had already marked the booking `refunded` before calling the gateway, so a gateway failure left no refund and no released seats; fixed by rolling back to `paid` before returning the error. Also verified the new tests pass in both memory and SQLite repositories (`npm test`).
