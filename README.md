# PengiVerse

**Tagline:** Just You. Just Me. Just Us.

Private, encrypted communication platform for exactly two users (**Shyam** and **Penguin**), with custom display names, Google Drive sync, PWA installability, and WebRTC audio/video calling.

## Features

- **Account & Auth**: Salted `scrypt` password hashing, HMAC-SHA256 session tokens, custom display names (also usable at login), in-app password change with automatic other-device sign-out, and constant-time verification.
- **Encrypted Messaging**: AES-GCM 256-bit encryption (automatic ECDH/Drive vault or optional **zero-knowledge vault passphrase** kept strictly in your browser). Includes typing indicators, real read receipts, reply-to quotes, emoji reactions, edit/delete own messages, pinned message bar, message search, disappearing messages (`Off / 24h / 7d`), and history pagination.
- **Shared Google Drive Sync & Storage Manager**: Single-copy encrypted storage inside `PengiVerse/<Sender>/Sent/` (halves quota usage vs duplicating), streaming resumable uploads for large files, Drive quota bar, and delete-from-Drive directly inside the **Media Gallery**.
- **Our Space**: Shared notes/to-do list and special-date countdowns synced live between both users.
- **WebRTC Audio/Video Calls**: Screen sharing, camera/mic/speaker device switching, speaking-level glow ring, draggable local PiP preview, automatic tab-switch Picture-in-Picture, network-switch stabilization banner, incoming call ringtone (with mute), in-call chat drawer, fullscreen, and Shyam-only local canvas call recording.
- **PWA, Notifications & Privacy**: Installable web app manifest + service worker, browser alerts, optional closed-tab Web Push (`VAPID_*` keys on Render), custom accent colors & wallpapers, quick lock / idle auto-lock with optional PIN, and dark/light themes.

## Local Development

```bash
npm install
npm run dev -- --host 0.0.0.0
```

Start the signaling server in another terminal:

```bash
cd signaling-server
npm install
SHYAM_PASSWORD="your-shyam-password" PENGUIN_PASSWORD="your-penguin-password" npm start
```

Set `VITE_SIGNALING_URL=ws://localhost:8080` in `.env` for local development.

## Deployment

- **Frontend (GitHub Pages)**: Deployed automatically via `.github/workflows/deploy-pages.yml` using the repository variable `VITE_SIGNALING_URL` (`wss://...`).
- **Signaling Server (Render)**: Defined in `render.yaml`. Required environment variables:
  - `SHYAM_PASSWORD`
  - `PENGUIN_PASSWORD`
- **Optional Google Drive Environment Variables (Render)**:
  - `GOOGLE_DRIVE_CLIENT_ID`
  - `GOOGLE_DRIVE_CLIENT_SECRET`
  - `GOOGLE_DRIVE_REFRESH_TOKEN`
  - `STORAGE_ENCRYPTION_KEY` *(recommended fixed random passphrase)*
  - `GOOGLE_DRIVE_FOLDER_ID` *(optional — auto-creates `PengiVerse/`)*
- **Optional Closed-Tab Web Push Environment Variables (Render)**:
  - `VAPID_PUBLIC_KEY`
  - `VAPID_PRIVATE_KEY`
  - `VAPID_SUBJECT` *(e.g. `mailto:you@example.com`)*
- **Optional CORS, Upload & TURN Tuning (Render)**:
  - `ALLOWED_ORIGINS` *(comma-separated extra origins; `https://shyam-1952.github.io` and `localhost`/`127.0.0.1` are allowed by default)*
  - `MAX_MEDIA_UPLOAD_BYTES` *(defaults to `104857600` = 100 MB)*
  - `MAX_WATCH_UPLOAD_BYTES` *(defaults to `2147483648` = 2 GB)*
  - `TURN_URL`, `TURN_USERNAME`, `TURN_CREDENTIAL` *(optional static TURN relay — no frontend rebuild required)*
  - `METERED_TURN_DOMAIN`, `METERED_TURN_API_KEY` *(optional Metered Open Relay 20 GB/mo free — auto-fetches UDP/TCP/TLS 443 credentials)*
  - `CLOUDFLARE_TURN_KEY_ID`, `CLOUDFLARE_TURN_API_TOKEN` *(optional Cloudflare Realtime TURN 1 TB/mo free — auto-generates ephemeral credentials)*

## Keep Render Free Tier Awake (24/7 Scheduled Messages & Instant Login)

Render Free sleeps after ~15 minutes of inactivity. Pick either free option:
- **UptimeRobot / cron-job.org (recommended, zero jitter):** ping `https://<your-render-url>/healthz` every **10 minutes**.
- **GitHub Actions cron:** create `.github/workflows/keep-alive.yml` in the GitHub web UI:

```yaml
name: Keep Render Awake
on:
  schedule:
    - cron: '*/10 * * * *'
  workflow_dispatch:
jobs:
  ping:
    runs-on: ubuntu-latest
    steps:
      - run: curl -fsS --max-time 60 "https://<your-render-url>/healthz" || true
```

## Google Drive Token Setup

Run `node signaling-server/get-drive-token.js` once locally with `GOOGLE_DRIVE_CLIENT_ID` and `GOOGLE_DRIVE_CLIENT_SECRET` to obtain `GOOGLE_DRIVE_REFRESH_TOKEN` (`drive.file` scope only). Keep the OAuth consent screen **In production** to avoid 7-day token expiry (verification is not required for personal use).

## Free Gmail OTP Login Setup (Dedicated Google Account Supported)

Works on Render's free tier because it sends via the **Gmail API over HTTPS (port 443)** instead of blocked SMTP ports.

1. In Google Cloud Console (using your dedicated PengiVerse `@gmail.com` account), create or select a project and enable **Gmail API**.
2. Set OAuth consent screen to **In production** (avoids 7-day refresh token expiry) and create an OAuth Client ID with redirect URI `http://127.0.0.1:53683/callback` (Desktop app also works).
3. Run `node signaling-server/get-gmail-token.js` once locally:
   ```bash
   GMAIL_CLIENT_ID="your-id" GMAIL_CLIENT_SECRET="your-secret" node signaling-server/get-gmail-token.js
   ```
   Sign in with the dedicated `@gmail.com` account and copy `GMAIL_REFRESH_TOKEN`.
4. Add these environment variables on Render:
   - `GMAIL_CLIENT_ID` *(separate from Drive; optional if reusing `GOOGLE_DRIVE_CLIENT_ID`)*
   - `GMAIL_CLIENT_SECRET` *(separate from Drive; optional if reusing `GOOGLE_DRIVE_CLIENT_SECRET`)*
   - `GMAIL_REFRESH_TOKEN` *(printed by the script)*
   - `GMAIL_FROM` *(optional, e.g. `PengiVerse <you@gmail.com>`)*
   - `SHYAM_EMAIL` / `PENGUIN_EMAIL` *(optional defaults — users can also set/change their login email in Account Settings)*

## Build

```bash
npm run build
npm run preview
```

Privacy Policy: `/PengiVerse/privacy.html`
