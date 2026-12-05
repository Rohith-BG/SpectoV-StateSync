# StateSync Web

A personal notepad web application that saves and restores your live working session not only saved notes. Signing in from another browser profile, tab, or device reopens the exact note, unsaved draft, cursor or selection range, scroll offset, workflow stage, and pending rename draft.

# Live Demo

Link : https://statesync-web-q2xy.onrender.com

## Features

- **Account-tied session continuity**: Restores the open note, cursor/selection position, scroll position, workflow stage (`drafting`, `reviewing`, `ready`), and unfinished rename drafts on login.
- **HTTP-first synchronization**: Flushes changes via `PUT /api/session` after a 400ms debounce, on a 5-second safety interval while dirty, and with `fetch(..., { keepalive: true })` on tab close (`pagehide` / `visibilitychange`).
- **Offline queue & PWA shell**: Persists snapshots and an ordered outbound queue in IndexedDB (`idb`), caches the app shell with `vite-plugin-pwa`, and includes a **Go offline (Demo)** toggle to queue edits locally and replay them sequentially on reconnect.
- **Patch-based conflict resolution**: Applies `diff-match-patch` merges on stale revisions and returns HTTP `409` on overlapping sentence edits with **Keep mine**, **Keep theirs**, and **Keep both** choices.
- **Reviewer guest access**: Automatically seeds a guest account (`reviewer@statesync.dev` / `reviewer123`) on backend startup.

## Tech Stack

- **Frontend (`frontend/`)**: Vite, React, TypeScript, `idb`, `diff-match-patch`, `vite-plugin-pwa`
- **Backend (`backend/`)**: Node.js, Express, Mongoose, MongoDB, `bcryptjs`, `jsonwebtoken`, `diff-match-patch`

## Project Structure

```text
.
├── backend/          # Express API, auth, patch merger, Mongoose stores, and tests
└── frontend/         # Vite + React notepad UI, IndexedDB store, and sync engine
```

## Prerequisites

- Node.js 20+ and npm
- MongoDB (local instance at `mongodb://127.0.0.1:27017/statesync` or a MongoDB Atlas URI)

## Environment Variables

Configure `backend/.env` using `backend/.env.example`:

| Variable | Description | Default |
|---|---|---|
| `MONGODB_URI` | MongoDB connection string | `mongodb://127.0.0.1:27017/statesync` |
| `JWT_SECRET` | Secret key used to sign JWT tokens | Development fallback (set in `.env`) |
| `PORT` | Backend HTTP server port | `4000` |

## Getting Started

1. **Start the backend**

   ```bash
   cd backend
   cp .env.example .env
   npm install
   npm run dev
   ```

   The API starts on `http://localhost:4000` and seeds the guest reviewer account if it does not already exist.

2. **Start the frontend**

   ```bash
   cd frontend
   npm install
   npm run dev
   ```

   Open `http://localhost:5173`. Vite proxies `/api/*` requests to `http://localhost:4000`.

## Demo Walkthrough

1. **Sign in**: Open `http://localhost:5173`, click **Log in**, and either register a new account or click **Use guest credentials** (`reviewer@statesync.dev` / `reviewer123`).
2. **Edit & leave session state**: Write or edit a note, set the workflow stage to **Reviewing**, scroll down and leave the cursor mid-sentence, and click **Rename** to type a draft title without clicking **Apply**.
3. **Resume across sessions**: Close the tab and log in from a second browser profile or incognito window with the same credentials. The workspace opens at the same note, stage, cursor, scroll offset, and open rename draft with the **Continued from where you left off** banner.
4. **Offline & conflicts**:
   - Click **Go offline (Demo)**, make edits, and click **Go online (Demo)** to watch the queued saves replay in order.
   - If two sessions edit the same sentences from the same base revision, the next save returns `409` and prompts **Keep mine**, **Keep theirs**, or **Keep both**.

## API Endpoints

| Method | Endpoint | Auth | Description |
|---|---|---|---|
| `GET` | `/api/health` | Public | Health check |
| `POST` | `/api/auth/register` | Public | Create user account and return JWT |
| `POST` | `/api/auth/login` | Public | Authenticate user and return JWT |
| `GET` | `/api/bootstrap` | Bearer | Load user notes and last saved session |
| `POST` | `/api/notes` | Bearer | Create a new note |
| `PUT` | `/api/session` | Bearer | Apply note patch, save session, or resolve conflict |

## Scripts

```bash
# Backend tests
cd backend && npm test

# Frontend tests & production build
cd frontend && npm test
cd frontend && npm run build
```
