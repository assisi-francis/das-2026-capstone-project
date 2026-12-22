import * as api from '../api.js';
import { renderQrSvg } from '../qr.js';
import { loadSession } from '../session.js';
import { el, clear, formatMoney, formatDate, formatCountdown, renderHeader } from '../ui.js';

renderHeader();

const session = loadSession();
if (!session) {
  location.href = `/login?next=${encodeURIComponent('/tickets')}`;
}

const status = document.querySelector('#status');
const bookingsList = document.querySelector('#bookings');
const waitlistList = document.querySelector('#waitlist');
const timers = [];

function clearTimers() {
  while (timers.length > 0) clearInterval(timers.pop());
}

function renderWaitlistItem(entry) {
  const errorBox = el('p', { role: 'alert', class: 'error', text: '' });
  const countdownEl = el('p', { class: 'countdown-inline', role: 'timer', text: '' });
  const actions = el('div', { class: 'row-actions' });

  if (entry.status === 'offered' && entry.offerExpiresAt) {
    const expiresMs = new Date(entry.offerExpiresAt).getTime();
    const acceptBtn = el('button', {
      type: 'button',
      class: 'primary',
      text: 'Accept offer',
      onclick: async () => {
        errorBox.textContent = '';
        acceptBtn.disabled = true;
        try {
          await api.acceptWaitlistOffer(entry.id);
          load();
        } catch (error) {
          errorBox.textContent = error.message;
          if (error.code === 'OFFER_EXPIRED') load();
          else acceptBtn.disabled = false;
        }
      },
    });
    const tick = () => {
      const secs = Math.ceil((expiresMs - Date.now()) / 1000);
      if (secs <= 0) {
        countdownEl.textContent = 'Offer expired.';
        acceptBtn.disabled = true;
        return;
      }
      countdownEl.textContent = `Offer expires in ${formatCountdown(secs)}`;
    };
    tick();
    timers.push(setInterval(tick, 1000));
    actions.append(acceptBtn);
  }

  return el('li', { class: 'card' }, [
    el('div', { class: 'ticket-header' }, [
      el('div', {}, [
        el('h3', { text: entry.event?.title ?? 'Event' }),
        el('p', {
          class: 'meta',
          text: `${entry.tierName ?? 'Tier'} · ${entry.quantity} ticket(s)${entry.event?.startsAt ? ' · ' + formatDate(entry.event.startsAt) : ''}`,
        }),
      ]),
      el('span', { class: `badge badge-${entry.status}`, text: entry.status }),
    ]),
    countdownEl,
    actions,
    errorBox,
  ]);
}

function renderBookingItem(booking) {
  const feedback = el('p', { role: 'alert', class: 'error', text: '' });
  const confirmArea = el('div', { class: 'confirm-area' });
  const actions = el('div', { class: 'row-actions' });

  let qrBox = null;
  if (booking.status === 'paid' && booking.ticketToken) {
    qrBox = el('div', { class: 'qr-box' }, [
      renderQrSvg(booking.ticketToken, { sizePx: 148 }),
      el('p', { class: 'meta qr-caption', text: 'Show this QR code at the door' }),
      el('code', { class: 'token-preview', text: booking.ticketToken }),
    ]);
  }

  if (booking.status === 'pending') {
    const payBtn = el('button', {
      type: 'button',
      class: 'primary',
      text: `Pay ${formatMoney(booking.amountCents)}`,
      onclick: async () => {
        feedback.textContent = '';
        payBtn.disabled = true;
        try {
          await api.pay(booking.reference, 'tok_success');
          load();
        } catch (error) {
          feedback.textContent = error.message;
          payBtn.disabled = false;
        }
      },
    });
    actions.append(payBtn);
  }

  if (booking.status === 'pending' || booking.status === 'paid') {
    const cancelBtn = el('button', {
      type: 'button',
      text: 'Cancel booking',
      onclick: async () => {
        feedback.textContent = '';
        clear(confirmArea);
        cancelBtn.disabled = true;
        try {
          const quote = await api.previewRefund(booking.reference);
          const summaryText = booking.status === 'paid'
            ? `Refund policy: ${quote.refundPercent}% refund (${formatMoney(quote.refundCents)} of ${formatMoney(quote.amountCents)}).`
            : 'This booking is unpaid. Cancelling releases your held seats.';
          const confirmBtn = el('button', {
            type: 'button',
            class: 'danger',
            text: booking.status === 'paid' ? `Confirm cancel (${formatMoney(quote.refundCents)} refund)` : 'Confirm cancel',
            onclick: async () => {
              confirmBtn.disabled = true;
              try {
                await api.cancelBooking(booking.reference);
                load();
              } catch (error) {
                feedback.textContent = error.message;
                confirmBtn.disabled = false;
              }
            },
          });
          const keepBtn = el('button', {
            type: 'button',
            text: 'Keep booking',
            onclick: () => {
              clear(confirmArea);
              cancelBtn.disabled = false;
            },
          });
          confirmArea.append(
            el('p', { class: 'confirm-text', text: summaryText }),
            el('div', { class: 'row-actions' }, [confirmBtn, keepBtn]),
          );
        } catch (error) {
          feedback.textContent = error.message;
          cancelBtn.disabled = false;
        }
      },
    });
    actions.append(cancelBtn);
  }

  return el('li', { class: 'card ticket-card' }, [
    el('div', { class: 'ticket-header' }, [
      el('div', {}, [
        el('h3', { text: booking.event?.title ?? 'Event' }),
        el('p', {
          class: 'meta',
          text: `${booking.event?.city ?? ''}${booking.event?.venue ? ' · ' + booking.event.venue : ''}${booking.event?.startsAt ? ' · ' + formatDate(booking.event.startsAt) : ''}`,
        }),
        el('p', {
          text: `${booking.quantity} × ${booking.tierName ?? 'Tier'} · ${formatMoney(booking.amountCents)}`,
        }),
        el('p', { class: 'meta', text: `Reference: ${booking.reference}` }),
        booking.refundCents !== undefined
          ? el('p', { class: 'meta', text: `Refunded: ${formatMoney(booking.refundCents)}` })
          : null,
        booking.checkedInAt
          ? el('p', { class: 'meta', text: `Checked in: ${formatDate(booking.checkedInAt)}` })
          : null,
      ]),
      el('span', { class: `badge badge-${booking.status}`, text: booking.status.replace('_', ' ') }),
    ]),
    qrBox,
    actions,
    confirmArea,
    feedback,
  ]);
}

async function load() {
  clearTimers();
  status.textContent = 'Loading your tickets…';
  clear(bookingsList);
  clear(waitlistList);
  try {
    const [{ bookings }, { entries }] = await Promise.all([
      api.listMyBookings(),
      api.listMyWaitlist(),
    ]);
    if (entries.length === 0) {
      waitlistList.append(el('li', { class: 'meta', text: 'You are not on any waitlists.' }));
    } else {
      waitlistList.append(...entries.map(renderWaitlistItem));
    }

    if (bookings.length === 0) {
      bookingsList.append(el('li', { class: 'meta', text: 'You have no bookings yet.' }));
    } else {
      bookingsList.append(...bookings.map(renderBookingItem));
    }
    status.textContent = '';
  } catch (error) {
    status.textContent = error.code === 'FORBIDDEN'
      ? 'Only attendee accounts have tickets.'
      : `Could not load your tickets: ${error.message}`;
  }
}

if (session) load();
