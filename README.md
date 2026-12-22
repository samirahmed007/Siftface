# Shiftface — Face Swap Studio

Private image and video face swaps that run **entirely on your device**. A
Next.js 16 (App Router) application that uses MediaPipe Face Landmarker (WASM,
in-browser) for detection/tracking, a custom canvas blending engine for the
swap itself, and PostgreSQL for cross-session job progress.

```
Source face ─┐
             ├─► detect (MediaPipe WASM) ─► pair faces ─► blend ─► PNG / H.264 MP4
Target ──────┘         ▲                        │
                       └── progress ── /api/jobs ── PostgreSQL
```

## Features

- **Image mode** — upload a source portrait and a target photo, auto-pair all
  detected faces (up to 64 per image), preview, compare slider, download PNG.
- **Video mode** — decode H.264 MP4 in the browser, per-frame face detection
  *and* temporal tracking, frame-by-frame progress with pause/resume/cancel,
  re-encode the swapped video (WebCodecs) with audio preserved and verified.
- **Advanced settings** — quality, identity, expression, blend, lighting,
  detail, stability and occlusion sliders; manual "Find face" region picker;
  per-frame pairing overrides; mask view.
- **Projects** — sessions persist to IndexedDB and restore automatically;
  job state (`Analyzing / Processing / Completed / Cancelled / Failed /
  Paused / Verifying`) is mirrored to PostgreSQL through the jobs API.
- **Sample library** — one-click source faces, target scenes and two-second
  animated video samples with a test tone.

## Tech stack

| Layer      | Choice |
|------------|--------|
| Framework  | Next.js 16.4.6 (App Router, Turbopack) + React 19 |
| Language   | TypeScript 5.9 (strict) |
| Styling    | Tailwind CSS 4 |
| Database   | PostgreSQL + Drizzle ORM (`swap_jobs` table) |
| ML (client)| `@mediapipe/tasks-vision` Face Landmarker (WASM) |
| Video I/O  | `mediabunny` (demux/mux) + WebCodecs |
| Storage    | `idb-keyval` (IndexedDB) |
| Lint/Test  | ESLint 9 (eslint-config-next), Playwright E2E |

## Prerequisites

- Node.js ≥ 20 (verified on Node 22)
- PostgreSQL ≥ 14 (any server; connection string is configurable)

## Setup

```bash
# 1. install dependencies
npm install

# 2. configure the database (defaults shown)
cp .env.example .env
# DATABASE_URL=postgresql://postgres:postgres@127.0.0.1:5432/app_db

# 3. create the database and apply the schema
createdb app_db                       # or: psql -c 'CREATE DATABASE app_db;'
npx drizzle-kit push

# 4. run
npm run dev        # development → http://localhost:3000
# or
npm run build && npm start   # production
```

## Scripts

| Command | Purpose |
|---------|---------|
| `npm run dev` | Start dev server |
| `npm run build` | Production build |
| `npm start` | Serve the production build |
| `npm run lint` | ESLint |
| `npm run typecheck` | `tsc --noEmit` |
| `node e2e/verify.cjs` | Full browser E2E (server must be running) |

## Assets in `public/`

| Path | Source |
|------|--------|
| `wasm/vision_wasm_*.js/.wasm` | Copied from `node_modules/@mediapipe/tasks-vision/wasm` (loader + binary must come from the same build) |
| `face.task` | MediaPipe `face_landmarker.task` float16 v1 — sha256 `64184e229b263107bc2b804c6625db1341ff2bb731874b0bcc2fe6544e0bc9ff`, the canonical model referenced by `engine.ts` |
| `face0-5.jpg`, `scene0-5.jpg` | Sample portraits/scenes for the one-click sample rows |
| `clip0-5.mp4` | Two-second animated sample clips (720p30 H.264 + 440 Hz test tone) |
| `mesh.jpg` | Decorative artwork for the empty preview stage |

> The face-swap engine runs fully client-side — no image or video ever leaves
> the browser. The server only serves assets and records job progress.

## Verification (2026-12-22)

Performed on a clean checkout of this repository:

- `npm run typecheck` — ✅ clean
- `npm run build` — ✅ Next.js production build succeeds
- `npm run lint` — vendored `public/**` assets ignored; remaining findings are
  pre-existing React Compiler-rule notes in `page.tsx`/`preview.tsx`
  (`set-state-in-effect`, `purity`) plus `<img>` warnings — no build impact
- API — ✅ `/api/health` → `{"ok":true}`; `/api/jobs` POST/GET/DELETE with
  400-validation on malformed ids
- Browser E2E (Playwright + Chromium) — ✅ 8/8 steps, **zero console errors**:
  1. app mounts, all12 sample thumbnails load
  2. source upload → MediaPipe WASM + model detect (`1 face detected`)
  3. target upload → `3 faces detected`
  4. **image swap** → result PNG + Download
  5. job rows persisted to PostgreSQL (verified through `/api/jobs`)
  6. **video mode** → sample clip analyzed (`60` frames)
  7. **video swap** → re-encoded H.264 result + Download
  8. result blobs captured and pixel-diffed:
     - image: changes confined to the three face regions (4.2% of pixels,
       background untouched)
     - video: face region rewritten (4.4% pixels changed) + stream re-encoded
