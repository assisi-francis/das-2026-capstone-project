# Debugging Exercise Write-Up (Build 8)

## Bug Investigated: Double Cancellation / Double Seat Release Under Concurrency

### 1. Symptom
If an attendee clicks **Cancel** twice quickly (or two HTTP `POST /api/bookings/:reference/cancel` requests arrive at the same moment) on a paid booking:
- Both requests read `status === 'paid'`.
- Both requests pass `assertTransition('paid', 'cancelled')`.
- Both requests call `paymentGateway.refund(...)` and `repository.releaseSeats(...)`, returning more money than was paid and reducing `sold` below the actual number of active bookings (creating phantom seats).

### 2. Hypothesis
The root cause is the same **check-then-act (time-of-check to time-of-use / TOCTOU)** race we saw in Build 5's overselling bug: the booking status check happened in JavaScript before an `await`, with no atomic guard on the state update.

### 3. Reproduction
Firing two concurrent cancel requests with `Promise.all([cancel(ref), cancel(ref)])` against a `mockPaymentGateway({ delayMs: 20 })` before the fix lets both requests enter the refund branch while the booking still looks `paid`.

### 4. Fix
Use an atomic **compare-and-set** update on the booking status *before* issuing the refund or releasing seats (`repository.transitionBookingStatus(reference, ['paid'], { status: 'refunded', ... })`):
- In SQLite: `UPDATE bookings SET status = ?, refund_cents = ?, refunded_at = ? WHERE reference = ? AND status IN ('paid')`.
- In memory: synchronous check-and-mutate with no `await` between reading and updating `status`.
- Only the single request with `changes === 1` proceeds to call `paymentGateway.refund(...)` and `seatService.releaseSeatsAndOffer(...)`.
- The losing request immediately gets `409 INVALID_TRANSITION`, with zero duplicate refund and zero duplicate seat release.

### 5. Verification
`test/waitlistAndExpiry.test.js` runs two concurrent `cancel` calls against both `memory` and `sqlite` repositories with a delayed mock payment gateway and asserts:
- Exactly 1 returns `200`, exactly 1 returns `409 INVALID_TRANSITION`.
- `gateway.refundCount === 1`.
- Seats left increases by `booking.quantity` exactly once.

The exact same atomic pattern also protects:
- `POST /api/bookings` (`reserveSeats`) — prevents overselling.
- `expirePendingBookings` (`transitionBookingStatus(..., ['pending'], ...)`) — prevents double seat release on expiry vs manual cancel.
- `acceptOffer` / `expireOffers` (`transitionWaitlistStatus(..., 'offered', ...)`) — prevents double seat release when an offer expires at the same instant it is accepted.
- `POST /api/checkin` (`checkInBooking`) — prevents two simultaneous QR scans from both admitting the same ticket.
