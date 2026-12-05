import { completeStaffSetup, getStaffSetup } from '../api.js';
import { saveToken } from '../session.js';
import { el } from '../ui.js';

const feedback = document.querySelector('#staff-setup-feedback');
const form = document.querySelector('#staff-setup-form');
const token = new URLSearchParams(window.location.search).get('token');

function showMessage(message, isError = false) {
  feedback.replaceChildren(el('p', {
    className: isError ? 'error-message' : 'success-message',
    role: isError ? 'alert' : 'status',
  }, message));
}

if (!token) {
  showMessage('A staff setup token is required.', true);
  form.hidden = true;
} else {
  try {
    const details = await getStaffSetup(token);
    showMessage(`Set a password for ${details.email}.`);
  } catch (error) {
    showMessage(error.message, true);
    form.hidden = true;
  }
}

form.addEventListener('submit', async (event) => {
  event.preventDefault();
  const button = form.querySelector('button[type="submit"]');
  const password = new FormData(form).get('password');
  button.disabled = true;
  try {
    const result = await completeStaffSetup(token, password);
    saveToken(result.token);
    showMessage('Staff account activated. Redirecting to check-in…');
    window.location.assign('./checkin.html');
  } catch (error) {
    showMessage(error.message, true);
  } finally {
    button.disabled = false;
  }
});
