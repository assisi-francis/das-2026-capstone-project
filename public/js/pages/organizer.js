import * as api from '../api.js';
import { loadSession } from '../session.js';
import { el, clear, formatMoney, formatDate, renderHeader } from '../ui.js';

renderHeader();

const session = loadSession();
if (!session) {
  location.href = `/login?next=${encodeURIComponent('/organizer')}`;
}

const status = document.querySelector('#status');
const list = document.querySelector('#my-events');
const createForm = document.querySelector('#create-event-form');
const createError = document.querySelector('#create-event-error');

createForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  createError.textContent = '';
  const data = new FormData(createForm);
  const button = createForm.querySelector('button[type="submit"]');
  button.disabled = true;
  try {
    const rawDate = String(data.get('startsAt') || '');
    await api.createEvent({
      title: String(data.get('title') || ''),
      city: String(data.get('city') || ''),
      venue: String(data.get('venue') || ''),
      startsAt: new Date(rawDate).toISOString(),
    });
    createForm.reset();
    load();
  } catch (error) {
    createError.textContent = error.message;
  } finally {
    button.disabled = false;
  }
});

function eventCard(event) {
  const feedback = el('p', { role: 'alert', class: 'error', text: '' });
  const publishBtn = el('button', {
    type: 'button',
    class: event.status === 'published' ? '' : 'primary',
    text: event.status === 'published' ? 'Unpublish' : 'Publish',
    onclick: async () => {
      feedback.textContent = '';
      publishBtn.disabled = true;
      try {
        if (event.status === 'published') await api.unpublishEvent(event.id);
        else await api.publishEvent(event.id);
        load();
      } catch (error) {
        feedback.textContent = error.message;
        publishBtn.disabled = false;
      }
    },
  });

  const nameId = `tier-name-${event.id}`;
  const priceId = `tier-price-${event.id}`;
  const capId = `tier-cap-${event.id}`;
  const tierForm = el('form', { class: 'tier-add-form' }, [
    el('div', { class: 'field' }, [
      el('label', { for: nameId, text: 'Tier name' }),
      el('input', { id: nameId, name: 'name', type: 'text', required: true, placeholder: 'General' }),
    ]),
    el('div', { class: 'field' }, [
      el('label', { for: priceId, text: 'Price (₦)' }),
      el('input', { id: priceId, name: 'price', type: 'number', min: 0, step: '1', required: true, placeholder: '5000' }),
    ]),
    el('div', { class: 'field' }, [
      el('label', { for: capId, text: 'Capacity' }),
      el('input', { id: capId, name: 'capacity', type: 'number', min: 1, step: '1', required: true, placeholder: '100' }),
    ]),
    el('button', { type: 'submit', text: 'Add tier' }),
  ]);

  tierForm.addEventListener('submit', async (submitEvent) => {
    submitEvent.preventDefault();
    feedback.textContent = '';
    const data = new FormData(tierForm);
    const submitBtn = tierForm.querySelector('button[type="submit"]');
    submitBtn.disabled = true;
    try {
      await api.addTier(event.id, {
        name: String(data.get('name') || ''),
        priceCents: Math.round(Number(data.get('price')) * 100),
        capacity: Number(data.get('capacity')),
      });
      load();
    } catch (error) {
      feedback.textContent = error.message;
      submitBtn.disabled = false;
    }
  });

  return el('li', { class: 'card' }, [
    el('div', { class: 'ticket-header' }, [
      el('div', {}, [
        el('h3', { text: event.title }),
        el('p', { class: 'meta', text: `${event.city}${event.venue ? ' · ' + event.venue : ''} · ${formatDate(event.startsAt)}` }),
      ]),
      el('span', { class: `badge badge-${event.status}`, text: event.status }),
    ]),
    event.tiers.length === 0
      ? el('p', { class: 'meta', text: 'No ticket tiers yet. Add at least one before publishing.' })
      : el(
          'ul',
          { class: 'mini-tier-list' },
          event.tiers.map((tier) =>
            el('li', {
              text: `${tier.name} — ${tier.priceCents === 0 ? 'Free' : formatMoney(tier.priceCents)} (${tier.sold}/${tier.capacity} sold)`,
            }),
          ),
        ),
    tierForm,
    el('div', { class: 'row-actions' }, [publishBtn]),
    feedback,
  ]);
}

async function load() {
  status.textContent = 'Loading your events…';
  clear(list);
  try {
    const { events } = await api.listMyEvents();
    if (events.length === 0) {
      status.textContent = 'You have not created any events yet.';
      return;
    }
    status.textContent = '';
    list.append(...events.map(eventCard));
  } catch (error) {
    status.textContent = error.code === 'FORBIDDEN'
      ? 'Only organizer accounts can manage events.'
      : `Could not load events: ${error.message}`;
  }
}

if (session) load();
