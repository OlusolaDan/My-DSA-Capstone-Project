import { checkInTicket, listStaffEvents, me } from '../api.js';
import { getToken } from '../session.js';
import { el, formatEventDate } from '../ui.js';

const feedback = document.querySelector('#checkin-feedback');
const section = document.querySelector('#checkin-section');
const form = document.querySelector('#checkin-form');
const eventSelect = document.querySelector('#checkin-event');
const codeInput = document.querySelector('#checkin-code');
const result = document.querySelector('#checkin-result');
const scanButton = document.querySelector('#scan-qr-button');
const stopButton = document.querySelector('#stop-camera-button');
const cameraSelect = document.querySelector('#camera-select');
const cameraPreview = document.querySelector('#camera-preview');
const cameraStatus = document.querySelector('#camera-status');
let cameraStream = null;
let detector = null;
let detectionFrame = null;
let scanningLocked = false;

function showFeedback(message, isError = false) {
  feedback.replaceChildren(el('p', {
    className: isError ? 'error-message' : 'success-message',
    role: isError ? 'alert' : 'status',
  }, message));
}

function stopCamera() {
  if (detectionFrame !== null) cancelAnimationFrame(detectionFrame);
  detectionFrame = null;
  if (cameraStream) {
    cameraStream.getTracks().forEach((track) => track.stop());
  }
  cameraStream = null;
  cameraPreview.srcObject = null;
  cameraPreview.hidden = true;
  stopButton.hidden = true;
  scanButton.disabled = false;
  scanningLocked = false;
  cameraStatus.textContent = 'Camera stopped.';
}

async function populateCameras() {
  if (!navigator.mediaDevices?.enumerateDevices) return;
  const devices = await navigator.mediaDevices.enumerateDevices();
  const cameras = devices.filter((device) => device.kind === 'videoinput');
  cameraSelect.replaceChildren(el('option', { value: '' }, 'Default camera'));
  cameraSelect.append(...cameras.map((camera, index) => el(
    'option',
    { value: camera.deviceId },
    camera.label || `Camera ${index + 1}`,
  )));
  cameraSelect.hidden = cameras.length < 2;
}

async function submitDetectedCode(code) {
  if (scanningLocked) return;
  scanningLocked = true;
  codeInput.value = code;
  if (!eventSelect.value) {
    cameraStatus.textContent = 'QR detected. Choose an event, then check in.';
    scanningLocked = false;
    return;
  }
  try {
    const checkedIn = await checkInTicket(code, eventSelect.value);
    result.replaceChildren(el('p', { className: 'success-message', role: 'status' },
      `Ticket ${checkedIn.bookingReference} checked in at ${checkedIn.checkedInAt}.`));
    codeInput.value = '';
    stopCamera();
  } catch (error) {
    result.replaceChildren(el('p', { className: 'error-message', role: 'alert' }, error.message));
    scanningLocked = false;
  }
}

async function detectFrames() {
  if (!cameraStream || !detector) return;
  try {
    const codes = await detector.detect(cameraPreview);
    if (codes.length) {
      await submitDetectedCode(codes[0].rawValue);
    }
  } catch {
    cameraStatus.textContent = 'Camera is running, but this frame could not be scanned.';
  }
  if (cameraStream && !scanningLocked) {
    detectionFrame = requestAnimationFrame(detectFrames);
  }
}

async function startCamera() {
  if (!window.isSecureContext) {
    cameraStatus.textContent = 'Camera access requires HTTPS or localhost.';
    return;
  }
  if (!navigator.mediaDevices?.getUserMedia) {
    cameraStatus.textContent = 'Camera scanning is unavailable in this browser. Use manual entry.';
    return;
  }
  if (!('BarcodeDetector' in window)) {
    cameraStatus.textContent = 'QR camera detection is unsupported. Use manual entry or a scanner app.';
    return;
  }
  stopCamera();
  scanButton.disabled = true;
  try {
    detector ??= new BarcodeDetector({ formats: ['qr_code'] });
    const constraints = cameraSelect.value
      ? { video: { deviceId: { exact: cameraSelect.value } }, audio: false }
      : { video: { facingMode: 'environment' }, audio: false };
    cameraStream = await navigator.mediaDevices.getUserMedia(constraints);
    cameraPreview.srcObject = cameraStream;
    await cameraPreview.play();
    cameraPreview.hidden = false;
    stopButton.hidden = false;
    cameraStatus.textContent = 'Camera active. Point it at the QR code.';
    await populateCameras();
    detectionFrame = requestAnimationFrame(detectFrames);
  } catch (error) {
    stopCamera();
    if (error.name === 'NotAllowedError') {
      cameraStatus.textContent = 'Camera permission was denied. Use manual entry or allow camera access.';
    } else if (error.name === 'NotFoundError') {
      cameraStatus.textContent = 'No camera was found. Use manual entry.';
    } else {
      cameraStatus.textContent = 'The camera could not be started. Use manual entry.';
    }
  }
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
    const events = await listStaffEvents();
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

scanButton.addEventListener('click', () => {
  void startCamera();
});

stopButton.addEventListener('click', stopCamera);

cameraSelect.addEventListener('change', () => {
  if (cameraStream) void startCamera();
});

window.addEventListener('pagehide', stopCamera);
window.addEventListener('beforeunload', stopCamera);

await initialize();
