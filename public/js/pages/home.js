import * as api from '../api.js';
import { el, clear, formatMoney, formatDate, renderHeader } from '../ui.js';

renderHeader();

const form = document.querySelector('#filters');
const list = document.querySelector('#events');
const status = document.querySelector('#status');
const citySelect = document.querySelector('#city');
const pager = document.querySelector('#pager');

const PAGE_SIZE = 20;
let offset = 0;

function readFilters() {
  const data = new FormData(form);
  const maxNaira = data.get('maxPrice');
  return {
    q: data.get('q') || '',
    city: data.get('city') || '',
    sort: data.get('sort') || 'date',
    maxPriceCents: maxNaira === '' ? undefined : Math.round(Number(maxNaira) * 100),
    limit: PAGE_SIZE,
    offset,
  };
}

function card(event) {
  const minPrice = event.minPriceCents;
  const left = event.seatsLeft ?? 0;
  return el('li', { class: 'card' }, [
    el('h2', {}, [el('a', { href: `/event?id=${encodeURIComponent(event.id)}`, text: event.title })]),
    el('p', { class: 'meta', text: event.venue ? `${event.city} · ${event.venue}` : event.city }),
    el('p', { class: 'meta', text: formatDate(event.startsAt) }),
    minPrice !== null && minPrice !== undefined
      ? el('p', { class: 'price', text: minPrice === 0 ? 'Free' : `From ${formatMoney(minPrice)}` })
      : el('p', { class: 'meta', text: 'No tickets yet' }),
    left === 0
      ? el('p', { class: 'badge badge-soldout', text: 'Sold out' })
      : el('p', { class: 'meta', text: `${left} seats left` }),
  ]);
}

function renderPager(total) {
  if (!pager) return;
  clear(pager);
  if (total <= PAGE_SIZE) return;
  const start = offset + 1;
  const end = Math.min(offset + PAGE_SIZE, total);
  pager.append(
    el('button', {
      type: 'button',
      text: 'Previous',
      disabled: offset === 0,
      onclick: () => {
        offset = Math.max(0, offset - PAGE_SIZE);
        load();
      },
    }),
    el('span', { class: 'meta', text: `Showing ${start}–${end} of ${total}` }),
    el('button', {
      type: 'button',
      text: 'Next',
      disabled: offset + PAGE_SIZE >= total,
      onclick: () => {
        offset += PAGE_SIZE;
        load();
      },
    }),
  );
}

async function load() {
  status.textContent = 'Loading events…';
  clear(list);
  if (pager) clear(pager);
  try {
    const { events, total = events.length } = await api.listEvents(readFilters());
    if (events.length === 0) {
      status.textContent = 'No events match. Try changing the filters.';
      return;
    }
    status.textContent = `${total} event(s) found`;
    list.append(...events.map(card));
    renderPager(total);
  } catch (error) {
    status.textContent = `Could not load events: ${error.message}`;
  }
}

async function fillCities() {
  try {
    const { events } = await api.listEvents({ limit: 100, offset: 0 });
    const cities = [...new Set(events.map((e) => e.city))].sort();
    citySelect.append(...cities.map((city) => el('option', { value: city, text: city })));
  } catch {
    // Non-fatal: user can still search without city dropdown options.
  }
}

form.addEventListener('submit', (event) => {
  event.preventDefault();
  offset = 0;
  load();
});
for (const id of ['city', 'sort']) {
  document.querySelector(`#${id}`).addEventListener('change', () => {
    offset = 0;
    load();
  });
}

await fillCities();
load();
