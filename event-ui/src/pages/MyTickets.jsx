import { useState } from 'react';
import { Link as RouterLink } from 'react-router-dom';
import { Alert, Button, Chip, Paper, Stack, Typography } from '@mui/material';
import { acceptWaitlistOffer, cancelBooking, pay, previewRefund } from '../api/api.js';
import QrCode from '../components/QrCode.jsx';
import { useCountdown } from '../hooks/useCountdown.js';
import { useMyBookings } from '../hooks/useMyBookings.js';
import { useMyWaitlist } from '../hooks/useMyWaitlist.js';
import { formatCountdown, formatDate, formatMoney } from '../lib/format.js';

const STATUS_COLOR = { paid: 'success', checked_in: 'success', pending: 'warning', cancelled: 'default', refunded: 'default' };
const WAITLIST_COLOR = { waiting: 'info', offered: 'warning', accepted: 'success', expired: 'default', cancelled: 'default' };

function BookingCard({ booking, onChanged }) {
  const [feedback, setFeedback] = useState('');
  const [quote, setQuote] = useState(null);
  const [busy, setBusy] = useState(false);

  async function run(action) {
    setBusy(true);
    setFeedback('');
    try {
      await action();
    } catch (err) {
      setFeedback(err.message);
    } finally {
      setBusy(false);
    }
  }

  const handlePay = () =>
    run(async () => {
      await pay(booking.reference, 'tok_success');
      await onChanged();
    });

  const handlePreview = () =>
    run(async () => {
      setQuote(await previewRefund(booking.reference));
    });

  const handleConfirmCancel = () =>
    run(async () => {
      await cancelBooking(booking.reference);
      setQuote(null);
      await onChanged();
    });

  const summary =
    booking.status === 'paid'
      ? `Refund policy: ${quote?.refundPercent ?? 0}% refund (${formatMoney(quote?.refundCents ?? 0)} of ${formatMoney(booking.amountCents)}).`
      : 'This booking is unpaid. Cancelling releases your held seats.';

  return (
    <Paper component="li" variant="outlined" sx={{ p: 2 }}>
      <Stack spacing={2}>
        <Stack direction="row" spacing={2} sx={{ justifyContent: 'space-between', alignItems: 'flex-start' }}>
          <div>
            <Typography variant="h6" component="h2">
              {booking.event?.title ?? 'Event'}
            </Typography>
            <Typography color="text.secondary">
              {booking.event?.venue ?? ''}
              {booking.event?.venue ? ', ' : ''}
              {booking.event?.city ?? ''} · {booking.event?.startsAt ? formatDate(booking.event.startsAt) : ''}
            </Typography>
            <Typography sx={{ mt: 1 }}>
              {booking.quantity} × {booking.tierName ?? 'Ticket'} · {formatMoney(booking.amountCents)}
            </Typography>
            <Typography variant="body2" color="text.secondary">
              Reference <strong>{booking.reference}</strong>
            </Typography>
            {booking.refundCents != null && (
              <Typography variant="body2" color="text.secondary">
                Refunded: {formatMoney(booking.refundCents)}
              </Typography>
            )}
            {booking.checkedInAt && (
              <Typography variant="body2" color="text.secondary">
                Checked in: {formatDate(booking.checkedInAt)}
              </Typography>
            )}
          </div>
          <Chip label={booking.status} color={STATUS_COLOR[booking.status] ?? 'default'} size="small" />
        </Stack>

        {booking.status === 'paid' && booking.ticketToken && (
          <Paper variant="outlined" sx={{ p: 2, textAlign: 'center', alignSelf: 'flex-start' }}>
            <QrCode value={booking.ticketToken} />
            <Typography variant="body2" color="text.secondary" sx={{ mt: 1 }}>
              Show this QR code at the door
            </Typography>
            <Typography
              component="code"
              variant="caption"
              sx={{ display: 'block', mt: 1, maxWidth: 240, wordBreak: 'break-all' }}
            >
              {booking.ticketToken}
            </Typography>
          </Paper>
        )}

        {!quote && (booking.status === 'pending' || booking.status === 'paid') && (
          <Stack direction="row" spacing={1} sx={{ flexWrap: 'wrap' }} useFlexGap>
            {booking.status === 'pending' && (
              <Button variant="contained" onClick={handlePay} disabled={busy}>
                {busy ? 'Paying…' : `Pay ${formatMoney(booking.amountCents)}`}
              </Button>
            )}
            <Button variant="outlined" color="warning" onClick={handlePreview} disabled={busy}>
              Cancel booking
            </Button>
          </Stack>
        )}

        {quote && (
          <Paper variant="outlined" sx={{ p: 2, bgcolor: 'action.hover' }}>
            <Stack spacing={1.5}>
              <Typography variant="body2">{summary}</Typography>
              <Stack direction="row" spacing={1} sx={{ flexWrap: 'wrap' }} useFlexGap>
                <Button variant="contained" color="error" onClick={handleConfirmCancel} disabled={busy}>
                  {booking.status === 'paid'
                    ? `Confirm cancel (${formatMoney(quote.refundCents)} refund)`
                    : 'Confirm cancel'}
                </Button>
                <Button variant="outlined" onClick={() => setQuote(null)} disabled={busy}>
                  Keep booking
                </Button>
              </Stack>
            </Stack>
          </Paper>
        )}

        {feedback && <Alert severity="error">{feedback}</Alert>}
      </Stack>
    </Paper>
  );
}

function OfferPanel({ entry, onChanged }) {
  const [feedback, setFeedback] = useState('');
  const [busy, setBusy] = useState(false);
  const seconds = useCountdown(entry.offerExpiresAt);
  const expired = seconds === 0;

  async function handleAccept() {
    setBusy(true);
    setFeedback('');
    try {
      await acceptWaitlistOffer(entry.id);
      await onChanged();
    } catch (err) {
      setFeedback(err.message);
      if (err.code === 'OFFER_EXPIRED') await onChanged();
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <Typography role="timer" color={expired ? 'error' : 'text.secondary'}>
        {expired ? 'Offer expired.' : `Offer expires in ${formatCountdown(seconds)}`}
      </Typography>
      <Button
        variant="contained"
        onClick={handleAccept}
        disabled={busy || expired}
        sx={{ alignSelf: 'flex-start' }}
      >
        {busy ? 'Accepting…' : 'Accept offer'}
      </Button>
      {feedback && <Alert severity="error">{feedback}</Alert>}
    </>
  );
}

function WaitlistCard({ entry, onChanged }) {
  return (
    <Paper component="li" variant="outlined" sx={{ p: 2 }}>
      <Stack spacing={1.5}>
        <Stack direction="row" spacing={2} sx={{ justifyContent: 'space-between', alignItems: 'flex-start' }}>
          <div>
            <Typography variant="h6" component="h2">
              {entry.event?.title ?? 'Event'}
            </Typography>
            <Typography color="text.secondary">
              {entry.tierName ?? 'Tier'} · {entry.quantity} ticket(s)
              {entry.event?.startsAt ? ` · ${formatDate(entry.event.startsAt)}` : ''}
            </Typography>
          </div>
          <Chip label={entry.status} color={WAITLIST_COLOR[entry.status] ?? 'default'} size="small" />
        </Stack>

        {entry.status === 'offered' && <OfferPanel entry={entry} onChanged={onChanged} />}
      </Stack>
    </Paper>
  );
}

export default function MyTickets() {
  const bookings = useMyBookings();
  const waitlist = useMyWaitlist();
  const refresh = () => {
    bookings.reload();
    waitlist.reload();
  };

  return (
    <Stack spacing={4}>
      <Stack spacing={2}>
        <Typography variant="h4" component="h1">
          My tickets
        </Typography>

        {bookings.status === 'loading' && <Typography role="status">Loading your tickets…</Typography>}
        {bookings.status === 'error' && (
          <Alert severity="error">Could not load your tickets. {bookings.error}</Alert>
        )}
        {bookings.status === 'empty' && (
          <Stack spacing={2} sx={{ alignItems: 'flex-start' }}>
            <Typography role="status">You have no tickets yet.</Typography>
            <Button component={RouterLink} to="/" variant="contained">
              Find an event
            </Button>
          </Stack>
        )}
        {bookings.status === 'ready' && (
          <Stack component="ul" spacing={2} sx={{ listStyle: 'none', p: 0, m: 0 }}>
            {bookings.bookings.map((booking) => (
              <BookingCard key={booking.reference} booking={booking} onChanged={refresh} />
            ))}
          </Stack>
        )}
      </Stack>

      <Stack spacing={2}>
        <Typography variant="h5" component="h2">
          Waitlist
        </Typography>
        {waitlist.status === 'loading' && <Typography role="status">Loading your waitlist…</Typography>}
        {waitlist.status === 'error' && (
          <Alert severity="error">Could not load your waitlist. {waitlist.error}</Alert>
        )}
        {waitlist.status === 'empty' && (
          <Typography role="status" color="text.secondary">
            You are not on any waitlists.
          </Typography>
        )}
        {waitlist.status === 'ready' && (
          <Stack component="ul" spacing={2} sx={{ listStyle: 'none', p: 0, m: 0 }}>
            {waitlist.entries.map((entry) => (
              <WaitlistCard key={entry.id} entry={entry} onChanged={refresh} />
            ))}
          </Stack>
        )}
      </Stack>
    </Stack>
  );
}
