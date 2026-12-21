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

## Deploy frontend to GitHub Pages

The frontend is published at `https://shyam-1952.github.io/PengiVerse/` by the GitHub Actions workflow. The signaling server must be hosted separately because GitHub Pages cannot run a Node.js/WebSocket server.

`VITE_SIGNALING_URL` is a public build-time endpoint, not a secret. The Pages workflow reads it from the GitHub Actions repository variable named `VITE_SIGNALING_URL` and requires an HTTPS-secured `wss://` URL. Never put passwords in `VITE_` variables.

## Deploy the signaling server to Render

1. Sign in to Render and create a new Blueprint from this GitHub repository. Render detects `render.yaml` and creates the WebSocket service.
2. In the new service's Environment settings, set `ADMIN_PASSWORD` and `PENGUIN_PASSWORD` to strong, unique passwords. These are marked `sync: false` in the Blueprint so they are not stored in Git. Do not send them in chat or commit them.
3. After the service is live, copy its public hostname from Render. Use `wss://` plus that hostname (for example, `wss://pengiverse-signaling.onrender.com`) as the GitHub repository variable `VITE_SIGNALING_URL` under **Settings → Secrets and variables → Actions → Variables**.
4. In the GitHub repository, open **Settings → Pages**, choose **GitHub Actions** as the build and deployment source, then run the **Deploy to GitHub Pages** workflow from the Actions tab (or push a commit to `main`).

The Pages build will fail deliberately until the `VITE_SIGNALING_URL` repository variable is set to a valid `wss://` endpoint. Render's free service may sleep when idle, so the first connection after inactivity can take a little time.

For local development, set `VITE_SIGNALING_URL` in `.env`:

```env
VITE_SIGNALING_URL=ws://10.119.245.246:8080
```

For reliable camera/microphone access, use the HTTPS GitHub Pages URL and the WSS signaling endpoint.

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
