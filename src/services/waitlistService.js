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
  } catch (error) {
    console.error('Failed to load events:', error);
  }
}

async function checkInAtDoor() {
  const tierId = eventSelect.value;
  const ticketToken = tokenInput.value.trim();
  
  if (!ticketToken || !tierId) {
    alert('Please enter your booking reference and event ID');
    return;
  }

  try {
    const checkinResult = await api.checkInTicket({ 
      token: ticketToken, 
      eventId: tierId 
    });
    
    if (checkinResult.error.code) {
      throw new Error(checkinResult.error.message);
    }

    // Success - mark as checked in for waiting list users
    resultBox.className = 'checkin-result checkin-ok';
    resultBox.append(
      el('h2', { text: 'Admitted' }),
      el('p', { text: `Checked in at ${checkinResult.eventTitle} — Checked in at ${formatDate(checkinResult.checkedInAt)}` }),
    );

  } catch (error) {
    resultBox.className = 'checkin-result checkin-bad';
    resultBox.append(
      el('h2', { text: `Rejected (${error.code ?? 'ERROR'})` }),
      el('p', { text: error.message }),
    );

  } finally {
    tokenInput.value = '';
    tokenInput.focus();
  }
}

form.addEventListener('submit', async (event) => {
  event.preventDefault();
  clear(resultBox);
  resultBox.className = 'checkin-result';

  const button = form.querySelector('button[type="submit"]');
  button.disabled = true;
  try {
    checkInAtDoor();
  } catch (error) {
    resultBox.classList.add('checkin-bad');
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

// Build 8: QR check-in at door for waiting list users.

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
  } catch (error) {
    console.error('Failed to load events:', error);
  }
}

async function checkInAtDoor() {
  const tierId = eventSelect.value;
  const ticketToken = tokenInput.value.trim();
  
  if (!ticketToken || !tierId) {
    alert('Please enter your booking reference and event ID');
    return;
  }

  try {
    // This is for waiting list users who want to check in at the door - different logic from checkinTicket
    const checkInResult = await api.checkInTicket({ 
      token: ticketToken, 
      eventId: tierId 
    });
    
    if (checkInResult.error.code) {
      throw new Error(checkInResult.error.message);
    }

    resultBox.className = 'checkin-result checkin-ok';
    resultBox.append(
      el('h2', { text: 'Admitted' }),
      el('p', { text: `Checked in at ${checkInResult.eventTitle} — Checked in at ${formatDate(checkInResult.checkedInAt)}` }),
    );

  } catch (error) {
    resultBox.className = 'checkin-result checkin-bad';
    resultBox.append(
      el('h2', { text: `Rejected (${error.code ?? 'ERROR'})` }),
      el('p', { text: error.message }),
    );

  } finally {
    tokenInput.value = '';
    tokenInput.focus();
  }
}

form.addEventListener('submit', async (event) => {
  event.preventDefault();
  clear(resultBox);
  resultBox.className = 'checkin-result';

  const button = form.querySelector('button[type="submit"]');
  button.disabled = true;
  try {
    checkInAtDoor();
  } catch (error) {
    resultBox.classList.add('checkin-bad');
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
