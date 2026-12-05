import { completeOrganizerSetup, getOrganizerSetup } from '../api.js';
import { saveToken } from '../session.js';
import { el } from '../ui.js';

const feedback = document.querySelector('#organizer-setup-feedback');
const form = document.querySelector('#organizer-setup-form');
const tokenInput = document.querySelector('#organizer-setup-token');
const token = new URLSearchParams(window.location.search).get('token');

function show(message, isError = false) {
  feedback.replaceChildren(el('p', { className: isError ? 'error-message' : 'success-message', role: isError ? 'alert' : 'status' }, message));
}

tokenInput.value = token ?? '';

if (!token) {
  show('This organizer invitation link is incomplete.', true);
  form.hidden = true;
} else {
  try {
    const invitation = await getOrganizerSetup(token);
    show(`Invitation for ${invitation.email}.`);
  } catch (error) {
    show(error.message, true);
    form.hidden = true;
  }
}

form.addEventListener('submit', async (event) => {
  event.preventDefault();
  const button = form.querySelector('button[type="submit"]');
  button.disabled = true;
  try {
    const values = new FormData(form);
    const result = await completeOrganizerSetup(values.get('token'), values.get('password'));
    saveToken(result.token);
    show('Organizer account activated.');
    form.hidden = true;
    window.setTimeout(() => window.location.assign('./organizer.html'), 500);
  } catch (error) {
    show(error.message, true);
  } finally {
    button.disabled = false;
  }
});
