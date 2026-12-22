# event-ui

The React website for the Event Ticketing capstone: browse events, book, and check out. It talks to the Node API in the repo root through `src/api/api.js`, and nothing else calls `fetch`.

Stack: Vite, React, Material UI (MUI) and React Router.

## Run it

Two terminals. In the repo root:

    npm run seed      # once
    npm start         # API on http://localhost:3000

In this folder:

    npm install
    npm run dev       # website on http://localhost:5173

Vite forwards `/api` to the Node server (see `vite.config.js`), so the browser only talks to one address.

## Layout

    src/api/         api.js: the only file that calls the server
    src/lib/         format.js (money and dates), qr.js (vendored QR encoder)
    src/hooks/       useEvents, useEvent, useMyBookings, useMyWaitlist, useCountdown
    src/components/  EventCard, TicketForm, Checkout, QrCode
    src/pages/       Home, EventPage, MyTickets, Organizer, Staff, Login
    src/theme.js     colours, shape and component defaults

## Notes

- Money is whole cents. Only `src/lib/format.js` turns it into text.
- Every request that needs a login sends `Authorization: Bearer <token>`; `api.js` clears the session when the server rejects it.
- The server now sends `holdUntil` with bookings, so the checkout countdown uses the real deadline. Unpaid holds are expired and released by the server's maintenance job.
- `npm run build` writes `dist/`. Serving it from the Node server comes later.

## Builds 8-9: accounts, roles, refunds, waitlist and QR check-in

The app has login and signup, role dashboards, refunds, waitlists and staff check-in. Start the API with secrets so logins and QR tickets work:

```
AUTH_SECRET=some-long-random-text TICKET_SECRET=another-long-random-text npm start   # in the repo root
npm run dev                                                                         # in event-ui
```

- Attendees: browse, book, pay, see **My tickets** with a QR code, cancel after seeing the refund preview, and join sold-out tier waitlists and accept timed offers from **My tickets**.
- Organizers: **My events** (create, add tiers, publish).
- Staff: **Check-in** — paste a scanned QR token (optionally checking the event) to admit a ticket. Forged, duplicate, wrong-event, cancelled and unpaid tickets are rejected by the server.

The server enforces every role. Hiding a link in the UI is only courtesy.
Seeded events belong to a demo organizer with no password, so sign up as an organizer and create your own.
