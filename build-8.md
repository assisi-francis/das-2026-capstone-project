# Build 8: Refunds, waitlist, expiry, real test suite

*Week 12 of the course. Starts from the finished state of Build 7.*

**You deliver:** a refund policy based on time to the event, cancelling and refunding paid bookings, a waitlist with timed offers, unpaid bookings that expire and release their seats, and a test suite that proves each rule. You finish with a debugging exercise.

**You practise:** unit and integration tests, boundary cases, a controllable clock, scheduled jobs, debugging method.

**Done when**
- Tests cover every refund boundary, cancelling twice, waitlist order, an offer expiring and passing to the next person, and an unpaid hold expiring.
- The website shows the refund amount before you confirm a cancel, offers "Join waitlist" on sold-out tiers, and shows offers with a countdown.
- Your debugging exercise write-up is complete.

## User stories in this build

### S07: As an attendee, I want to cancel a booking and get a refund by the policy, so that I am not stuck if plans change

- **Given** a paid booking and an event 10 days away
  - **When** the attendee cancels
  - **Then** 100% is refunded and the seats are released once.
- **Given** an event 3 days away
  - **When** the attendee cancels
  - **Then** 50% is refunded.
- **Given** an event 1 day away
  - **When** the attendee cancels
  - **Then** nothing is refunded, but the seats are still released.
- **Given** a booking that is already cancelled or refunded
  - **When** the attendee cancels again
  - **Then** the request is rejected and the seats are not released a second time.

### S10: As an attendee, I want to have unpaid bookings expire, so that seats are not locked forever

- **Given** a pending booking older than the hold time
  - **When** the expiry job runs
  - **Then** the booked seat is free and can be taken by another attendee.
