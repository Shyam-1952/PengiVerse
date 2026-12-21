# PengiVerse

**Tagline:** Just You. Just Me. Just Us.

Premium local-first communication platform for exactly two users: **Admin** and **Penguin**.

## Features

- Authenticated Admin/Penguin sessions
- Encrypted text messaging persisted locally in IndexedDB
- Two-user WebRTC audio and video calls
- Microphone, camera, screen sharing, device selection, full screen, and end call controls
- Admin-only recording consent flow
- Combined canvas recording with remote/local video and mixed participant audio
- Responsive desktop, tablet, and mobile interface

## Install

```powershell
cd liquidcomm
npm install
npm run dev -- --host 0.0.0.0
```

Start the signaling server in another terminal:

```powershell
cd liquidcomm/signaling-server
npm install
$env:ADMIN_PASSWORD = Read-Host 'Admin password'
$env:PENGUIN_PASSWORD = Read-Host 'Penguin password'
npm start
```

Set these passwords as environment variables in the signaling server host for deployment. Do not commit them or place them in frontend `VITE_` variables.

The server listens on `0.0.0.0:8080`.

## LAN / mobile testing

For remote browser access, use the current LAN host:

- Frontend: `http://10.119.245.246:5173`
- Signaling: `ws://10.119.245.246:8080`

Set `VITE_SIGNALING_URL` in `.env` if needed:

```env
VITE_SIGNALING_URL=ws://10.119.245.246:8080
```

Without HTTPS, mobile browser support for camera and microphone access is not guaranteed. For reliable mobile testing, serve the frontend and signaling service over HTTPS/WSS.

## Security

- Private message payloads are encrypted with Web Crypto AES-GCM before signaling.
- Encryption keys are not sent to the signaling server.
- The signaling server only relays opaque signaling payloads and enforces the two-user/Admin recording policy.
- Authentication passwords are validated by the signaling server and must be provided through its environment; never put real passwords in source control or frontend environment variables.
- Recordings are created locally and downloaded only to the Admin browser.

## Build

```powershell
npm run build
npm run preview
```
