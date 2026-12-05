# Build 12 Physical Device Test Report

## Automated Implementation Evidence

- Secure-context and HTTPS/localhost check
- `navigator.mediaDevices.getUserMedia`
- Rear-camera preference
- Camera/device selection
- `BarcodeDetector` QR detection
- Detected text submitted through `checkInTicket`
- Manual entry form remains present
- Stream tracks stop on explicit stop, page hide and before unload

## Automated Test Evidence

`test/build-04.test.js` verifies camera API references, manual-entry preservation and cleanup patterns.

## Physical Testing Status

**PARTIALLY VERIFIED**

No camera hardware, physical QR print, target browser or camera permission prompt was used in this environment. Therefore, successful device permission, preview rendering, mobile QR framing and browser-specific QR detection are not claimed.
