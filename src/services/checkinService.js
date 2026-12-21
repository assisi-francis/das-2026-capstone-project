import * as api from '../api.js';
import { loadSession } from '../session.js';
import { el, clear, formatDate, renderHeader } from '../ui.js';

renderHeader();

const session = loadSession();
if (!session) {
  location.href = `/login?next=${encodeURIComponent('/checkin')}`;
}

const form = document.querySelector('#checkin-form');
const eventSelect = document.querySelector('#eventId');
const tokenInput = document.querySelector('#token');
const resultBox = document.querySelector('#result');

async function loadEvents() {
  try {
    const { events } = await api.listEvents({ limit: 100, offset: 0 });
    eventSelect.append(
      ...events.map((event) => el('option', { value: event.id, text: `${event.title} (${event.city})` })),
    );
  } catch {
    // Optional dropdown; staff can still check in without picking an event.
  }
}

form.addEventListener('submit', async (event) => {
  event.preventDefault();
  clear(resultBox);
  resultBox.className = 'checkin-result';

  const button = form.querySelector('button[type="submit"]');
  button.disabled = true;
  try {
    const admitted = await api.checkinTicket({
      token: tokenInput.value.trim(),
      eventId: eventSelect.value || undefined,
    });
    resultBox.classList.add('checkin-ok');
    resultBox.append(
      el('h2', { text: 'Admitted' }),
      el('p', { text: `${admitted.eventTitle ?? 'Event'} — ${admitted.quantity} × ${admitted.tierName ?? 'Ticket'}` }),
      el('p', { class: 'meta', text: `Reference: ${admitted.reference} · Checked in at ${formatDate(admitted.checkedInAt)}` }),
    );
    tokenInput.value = '';
    tokenInput.focus();
  } catch (error) {
    resultBox.classList.add('checkin-bad');
    resultBox.append(
      el('h2', { text: `Rejected (${error.code ?? 'ERROR'})` }),
      el('p', { text: error.message }),
    );
  } finally {
    button.disabled = false;
  }
});

if (session && session.user.role !== 'staff') {
  resultBox.className = 'checkin-result checkin-bad';
  resultBox.append(el('p', { text: 'Only staff accounts can check in tickets.' }));
} else if (session) {
  loadEvents();
}
