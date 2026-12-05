import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

test('check-in page exposes camera controls and preserves manual entry', async () => {
  const html = await readFile(new URL('../public/checkin.html', import.meta.url), 'utf8');
  assert.match(html, /id="scan-qr-button"/);
  assert.match(html, /id="stop-camera-button"/);
  assert.match(html, /id="camera-preview"/);
  assert.match(html, /id="camera-select"/);
  assert.match(html, /id="checkin-code"/);
  assert.match(html, /id="checkin-form"/);
});

test('camera script uses browser APIs, releases tracks and submits through the check-in API', async () => {
  const script = await readFile(new URL('../public/js/pages/checkin.js', import.meta.url), 'utf8');
  assert.match(script, /navigator\.mediaDevices\.getUserMedia/);
  assert.match(script, /BarcodeDetector/);
  assert.match(script, /getTracks\(\)\.forEach/);
  assert.match(script, /checkInTicket/);
  assert.match(script, /pagehide|beforeunload/);
});
