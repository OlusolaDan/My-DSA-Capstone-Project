import { checkInTicket, listEvents, me } from '../api.js';
import { getToken } from '../session.js';
import { el, formatEventDate } from '../ui.js';

const feedback = document.querySelector('#checkin-feedback');
const section = document.querySelector('#checkin-section');
const form = document.querySelector('#checkin-form');
const eventSelect = document.querySelector('#checkin-event');
const codeInput = document.querySelector('#checkin-code');
const result = document.querySelector('#checkin-result');

function showFeedback(message, isError = false) {
  feedback.replaceChildren(el('p', {
    className: isError ? 'error-message' : 'success-message',
    role: isError ? 'alert' : 'status',
  }, message));
}

async function initialize() {
  if (!getToken()) {
    showFeedback('Please log in with a staff account to check in tickets.', true);
    feedback.append(el('p', {}, [
      el('a', { href: './login.html?next=%2Fcheckin.html' }, 'Log in'),
    ]));
    return;
  }

  try {
    const { user } = await me();
    if (user.role !== 'staff') {
      showFeedback('Only staff accounts can check in tickets.', true);
      return;
    }
    const events = await listEvents();
    eventSelect.append(...events.map((event) => el(
      'option',
      { value: event.id },
      `${event.title} · ${formatEventDate(event.date)}`,
    )));
    section.hidden = false;
  } catch (error) {
    showFeedback(error.message, true);
  }
}

form.addEventListener('submit', async (event) => {
  event.preventDefault();
  result.replaceChildren();
  const submit = form.querySelector('button[type="submit"]');
  submit.disabled = true;
  try {
    const checkedIn = await checkInTicket(codeInput.value.trim(), eventSelect.value);
    result.replaceChildren(el('p', { className: 'success-message', role: 'status' },
      `Ticket ${checkedIn.bookingReference} checked in at ${checkedIn.checkedInAt}.`));
    codeInput.value = '';
  } catch (error) {
    result.replaceChildren(el('p', { className: 'error-message', role: 'alert' }, error.message));
  } finally {
    submit.disabled = false;
  }
});

await initialize();
