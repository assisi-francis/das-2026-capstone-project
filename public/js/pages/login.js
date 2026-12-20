import * as api from '../api.js';
import { saveSession } from '../session.js';
import { renderHeader } from '../ui.js';

renderHeader();

const nextParam = new URLSearchParams(location.search).get('next');
function destinationFor(role) {
  if (nextParam && nextParam.startsWith('/') && !nextParam.startsWith('//')) return nextParam;
  if (role === 'organizer') return '/organizer';
  if (role === 'staff') return '/checkin';
  return '/';
}

const loginForm = document.querySelector('#login-form');
const loginError = document.querySelector('#login-error');
loginForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  loginError.textContent = '';
  const data = new FormData(loginForm);
  const button = loginForm.querySelector('button[type="submit"]');
  button.disabled = true;
  try {
    const result = await api.login({
      email: String(data.get('email') || ''),
      password: String(data.get('password') || ''),
    });
    saveSession(result);
    location.href = destinationFor(result.user.role);
  } catch (error) {
    loginError.textContent = error.message;
    button.disabled = false;
  }
});

const signupForm = document.querySelector('#signup-form');
const signupError = document.querySelector('#signup-error');
signupForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  signupError.textContent = '';
  const data = new FormData(signupForm);
  const button = signupForm.querySelector('button[type="submit"]');
  button.disabled = true;
  try {
    const result = await api.signup({
      name: String(data.get('name') || ''),
      email: String(data.get('email') || ''),
      password: String(data.get('password') || ''),
      role: String(data.get('role') || 'attendee'),
    });
    saveSession(result);
    location.href = destinationFor(result.user.role);
  } catch (error) {
    signupError.textContent = error.message;
    button.disabled = false;
  }
});
