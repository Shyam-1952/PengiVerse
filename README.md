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
VITE_SIGNALING_URL=ws://localhost:8080
```

For reliable camera/microphone access, use the HTTPS GitHub Pages URL and the WSS signaling endpoint.

## Optional: Shared Google Drive storage (offline sync)

You can connect **one dedicated Google Drive account** (15 GB free) to the signaling server on Render so encrypted messages and encrypted media sync across devices and deliver even when your partner is offline.

1. In [Google Cloud Console](https://console.cloud.google.com/), create a project and enable the **Google Drive API**.
2. Configure the **OAuth consent screen** (External) and switch it to **In production** (otherwise Google expires refresh tokens every 7 days).
3. Create an **OAuth 2.0 Client ID** of type **Desktop app** (or **Web application** with authorized redirect URI `http://127.0.0.1:53682/callback`).
4. Run the one-time local helper with your dedicated PengiVerse Google account to get the refresh token:

```powershell
cd liquidcomm/signaling-server
$env:GOOGLE_DRIVE_CLIENT_ID = "your-client-id"
$env:GOOGLE_DRIVE_CLIENT_SECRET = "your-client-secret"
node get-drive-token.js
```

5. Add these environment variables in **Render → `pengiverse-signaling` → Environment** (do not commit them):
   - `GOOGLE_DRIVE_CLIENT_ID`
   - `GOOGLE_DRIVE_CLIENT_SECRET`
   - `GOOGLE_DRIVE_REFRESH_TOKEN`
   - `GOOGLE_DRIVE_FOLDER_ID` *(optional — automatically creates a `PengiVerse/` folder if omitted)*
   - `STORAGE_ENCRYPTION_KEY` *(optional — set a strong random passphrase so Drive history stays readable even if login passwords change)*

All messages and media contents are encrypted in the browser with AES-GCM 256-bit before uploading to Google Drive (`drive.file` scope only). Media files are organized automatically inside Google Drive as:

```text
PengiVerse/
  messages.json
  Admin/
    Sent/<original-name>_<dd-mm-yyyy>_<hh-mm-ss>.<ext>
    Received/<original-name>_<dd-mm-yyyy>_<hh-mm-ss>.<ext>
  Penguin/
    Sent/<original-name>_<dd-mm-yyyy>_<hh-mm-ss>.<ext>
    Received/<original-name>_<dd-mm-yyyy>_<hh-mm-ss>.<ext>
```

If the Drive variables are not set, the app automatically falls back to local-first relay mode.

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
