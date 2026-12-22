// The API seam. Pages call only these functions and never call fetch directly.
// Build 7: talks to the real API with Authorization: Bearer <token>.

import { clearSession, loadSession, SESSION_EXPIRED } from './session.js';

async function request(path, { method = 'GET', body } = {}) {
  const token = loadSession()?.token;
  let response;
  try {
    response = await fetch(path, {
      method,
      headers: {
        ...(token ? { authorization: `Bearer ${token}` } : {}),
        ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw Object.assign(new Error('Cannot reach the server. Is it running?'), { status: 0, code: 'NETWORK' });
  }

  let data = null;
  try {
    data = await response.json();
  } catch {
    // Non-JSON or empty response body handled below.
  }

  if (!response.ok) {
    const { code = 'ERROR', message = 'Something went wrong' } = data?.error ?? {};
    if (response.status === 401 && code === 'UNAUTHENTICATED' && token) {
      clearSession();
      window.dispatchEvent(new Event(SESSION_EXPIRED));
    }
    throw Object.assign(new Error(message), { status: response.status, code });
  }
  return data;
}

// --- Accounts ---
export function signup({ name, email, password, role }) {
  return request('/api/auth/signup', { method: 'POST', body: { name, email, password, role } });
}

export function login({ email, password }) {
  return request('/api/auth/login', { method: 'POST', body: { email, password } });
}

export function me() {
  return request('/api/auth/me');
}

// --- Events (public + organizer) ---
export function listEvents({ q = '', city = '', maxPriceCents, onlyAvailable = false, sort = 'date', limit = 20, offset = 0 } = {}) {
  const params = new URLSearchParams();
  if (q && q.trim()) params.set('q', q.trim());
  if (city) params.set('city', city);
  if (Number.isFinite(maxPriceCents)) params.set('maxPriceCents', String(maxPriceCents));
  if (onlyAvailable) params.set('onlyAvailable', 'true');
  params.set('sort', sort);
  params.set('limit', String(limit));
  params.set('offset', String(offset));
  return request(`/api/events?${params}`);
}

export function getEvent(id) {
  return request(`/api/events/${encodeURIComponent(id)}`);
}

export function listMyEvents() {
  return request('/api/my/events');
}

export function createEvent({ title, city, venue, startsAt }) {
  return request('/api/events', { method: 'POST', body: { title, city, venue, startsAt } });
}

export function addTier(eventId, { name, priceCents, capacity }) {
  return request(`/api/events/${encodeURIComponent(eventId)}/tiers`, {
    method: 'POST',
    body: { name, priceCents, capacity },
  });
}

export function publishEvent(eventId) {
  return request(`/api/events/${encodeURIComponent(eventId)}/publish`, { method: 'POST' });
}

export function unpublishEvent(eventId) {
  return request(`/api/events/${encodeURIComponent(eventId)}/unpublish`, { method: 'POST' });
}

// --- Bookings (attendee) ---
export function createBooking({ tierId, quantity }) {
  return request('/api/bookings', { method: 'POST', body: { tierId, quantity } });
}

export function pay(reference, paymentToken) {
  return request(`/api/bookings/${encodeURIComponent(reference)}/pay`, {
    method: 'POST',
    body: { paymentToken },
  });
}

export function listMyBookings() {
  return request('/api/bookings');
}

export function previewRefund(reference) {
  return request(`/api/bookings/${encodeURIComponent(reference)}/refund-preview`);
}

export function cancelBooking(reference) {
  return request(`/api/bookings/${encodeURIComponent(reference)}/cancel`, { method: 'POST' });
}

// --- Waitlist (attendee) ---
export function joinWaitlist({ tierId, quantity = 1 }) {
  return request('/api/waitlist', { method: 'POST', body: { tierId, quantity } });
}

export function listMyWaitlist() {
  return request('/api/waitlist');
}

export function acceptWaitlistOffer(entryId) {
  return request(`/api/waitlist/${encodeURIComponent(entryId)}/accept`, { method: 'POST' });
}

// --- Check-in (staff) ---
export function checkinTicket({ token, eventId }) {
  return request('/api/checkin', {
    method: 'POST',
    body: eventId ? { token, eventId } : { token },
  });
}
