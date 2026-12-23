<div align="center">

# Shiftface

**A private, on-device face-swapping studio for images and video**

[![Next.js](https://img.shields.io/badge/Next.js-16.4.6-000000?logo=next.js&logoColor=white)](https://nextjs.org/)
[![React](https://img.shields.io/badge/React-19-61DAFB?logo=react&logoColor=black)](https://react.dev/)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.9-3178C6?logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![PostgreSQL](https://img.shields.io/badge/PostgreSQL-17-4169E1?logo=postgresql&logoColor=white)](https://www.postgresql.org/)
[![MediaPipe](https://img.shields.io/badge/MediaPipe-Face%20Landmarker-EE8C3D)](https://ai.google.dev/edge/mediapipe/solutions/vision/face_landmarker)

Upload a portrait and a target photo or video — Shiftface detects every face,
pairs them, blends the identities and exports the result. All inference and
rendering happen **entirely in your browser**; the server only serves static
assets and records job progress.

</div>

---

## Highlights

- **Image mode** — auto-detect and pair up to 64 faces per image, preview the
  result with an A/B compare slider, export as PNG.
- **Video mode** — decode H.264 MP4 with `mediabunny` + WebCodecs, track faces
  across frames with temporal smoothing, pause / resume / cancel, and re-encode
  the swapped video with audio preserved and verified.
- **Studio-grade controls** — sliders for quality, identity, expression,
  blend, lighting, detail, stability and occlusion; manual region picker;
  per-frame pairing overrides; mask view.
- **Session persistence** — projects autosave to IndexedDB; job state is
  mirrored to PostgreSQL so progress survives a refresh or reconnect.
- **Sample library** — one-click portraits, scenes and two-second animated
  clips (with test tone) so the app is usable immediately.
- **Privacy by design** — no image, video or embedding ever leaves the device.

## Architecture

```mermaid
flowchart LR
    subgraph Browser["Browser (all inference)"]
        UI["Next.js UI<br/>page.tsx · preview.tsx"]
        MP["MediaPipe Face Landmarker<br/>WASM + face.task"]
        ENG["Blending engine<br/>engine.ts"]
        VID["Video pipeline<br/>mediabunny · WebCodecs"]
        IDB[(IndexedDB<br/>projects · tracks · frames)]
        UI --> MP --> ENG
        UI --> VID --> ENG
        UI <--> IDB
    end

    subgraph Server["Next.js server"]
        API["/api/health<br/>/api/jobs"]
        DB[("PostgreSQL<br/>swap_jobs")]
        API <--> DB
    end

    UI -- "job progress (state · frame · total)" --> API
    UI -- "static assets: wasm · model · samples" --- UI
```

| Layer | Responsibility |
|---|---|
| `src/app/page.tsx` | Studio shell — uploads, pairing, settings, job control |
| `src/app/preview.tsx` | Stage, compare slider, timeline transport, export |
| `src/app/engine.ts` | Face detection, landmark math, identity blending |
| `src/app/video.ts` | Frame analysis, tracking, checkpointing, re-encode |
| `src/app/api/*` | Health probe and job-progress CRUD |
| `src/db/*` | Drizzle schema and PostgreSQL pool |

## Getting started

### Prerequisites

- **Node.js ≥ 20** (verified on Node 22)
- **PostgreSQL ≥ 14**

### Installation

```bash
git clone https://github.com/samirahmed007/Siftface.git
cd Siftface
npm install
```

### Configuration

```bash
cp .env.example .env
```

| Variable | Default | Description |
|---|---|---|
| `DATABASE_URL` | `postgresql://postgres:postgres@127.0.0.1:5432/app_db` | PostgreSQL connection string used by the jobs API |

### Database

```bash
createdb app_db            # or: psql -c 'CREATE DATABASE app_db;'
npx drizzle-kit push       # creates the swap_jobs table
```

### Run

```bash
npm run dev                # development → http://localhost:3000
```

```bash
npm run build              # production build
npm start                  # serve the production build
```

## Scripts

| Command | Description |
|---|---|
| `npm run dev` | Start the development server |
| `npm run build` | Create an optimized production build |
| `npm start` | Serve the production build |
| `npm run lint` | Run ESLint over the project |
| `npm run typecheck` | Type-check with `tsc --noEmit` |
| `node e2e/verify.cjs` | Run the end-to-end browser suite (server must be running) |

## API

| Method | Route | Description |
|---|---|---|
| `GET` | `/api/health` | Liveness probe — `{"ok":true}` when the database responds |
| `POST` | `/api/jobs` | Create or update a job (`id`, `state`, `frame`, `total`) |
| `GET` | `/api/jobs?id=` | Fetch a job by UUID (`400` on malformed ids) |
| `DELETE` | `/api/jobs?id=` | Remove a job (`204`) |

Valid job states: `Analyzing · Processing · Completed · Cancelled · Failed · Paused · Verifying`

## Project structure

```
Siftface/
├── public/
│   ├── wasm/                  # MediaPipe runtime (loader + WASM, matched build)
│   ├── face.task              # MediaPipe face-landmarker model
│   ├── face0-5.jpg            # Sample source portraits
│   ├── scene0-5.jpg           # Sample target scenes
│   ├── clip0-5.mp4            # Sample video clips (2 s, 720p30, test tone)
│   └── mesh.jpg               # Empty-stage artwork
├── src/
│   ├── app/
│   │   ├── page.tsx           # Studio shell
│   │   ├── preview.tsx        # Stage / timeline / export
│   │   ├── engine.ts          # Detection + blending engine
│   │   ├── video.ts           # Frame analysis + re-encode pipeline
│   │   └── api/               # health + jobs routes
│   └── db/                    # Drizzle schema and pool
├── e2e/verify.cjs             # Playwright end-to-end suite
├── drizzle.config.json
└── .env.example
```

## Testing & verification

The repository ships with a full end-to-end suite that exercises the real
stack against a running server:

```bash
node e2e/verify.cjs
```

It drives headless Chromium (`playwright` + `@sparticuz/chromium`) through
eight checks — page mount with all sample assets loading, MediaPipe face
detection on upload, an image swap to PNG, job rows persisted to PostgreSQL,
60-frame video analysis, an H.264 video re-encode, result-blob capture and
pixel-diff proof that only face regions changed — asserting **zero page errors
and zero console errors**.

Last verification (2026-12-22): **8/8 passed**, `typecheck` clean, production
build clean.

## Asset provenance

| Path | Source |
|---|---|
| `public/wasm/*` | Copied from `@mediapipe/tasks-vision` — loader and binary from the same build |
| `public/face.task` | MediaPipe `face_landmarker.task` float16 v1 · sha256 `64184e…bc9ff` |
| `public/face*.jpg`, `scene*.jpg` | Generated sample photography |
| `public/clip*.mp4` | Encoded from the sample scenes (H.264 + 440 Hz tone) |
| `public/mesh.jpg` | Generated stage artwork |
