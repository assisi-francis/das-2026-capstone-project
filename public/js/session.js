// Build 7: browser session storage for the signed bearer token and user info.

const STORAGE_KEY = 'ticketing.session';
export const SESSION_EXPIRED = 'ticketing:session-expired';

export function saveSession(session) {
  localStorage.setItem(STORAGE_KEY, JSON.stringify({ token: session.token, user: session.user }));
}

export function loadSession() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed?.token || !parsed?.user) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function clearSession() {
  localStorage.removeItem(STORAGE_KEY);
}
