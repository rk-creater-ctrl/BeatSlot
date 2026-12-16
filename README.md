# BeatSlot Studio — Offline Video Template Extractor & Slot Replacer

Upload any edited video (Reels, Shorts, photo montages), automatically trace its **scene cuts, audio beats/BPM, camera animations (zoom, pan, rotation, shake), transitions (flash, fade, crossfade, slide, whip-pan, glitch), and color grading**, and drop in your own photos or videos to export a matching MP4 — **100% offline CV with zero external AI API keys required**.

## Architecture (Full Vercel Native + Zero-Config Local)
- **Frontend (`frontend/`)**: React + Vite studio UI with real-time HTML5 Canvas + Web Audio preview, slot-replacer cards, and direct `@vercel/blob/client` uploads (bypasses Vercel's 4.5 MB function payload limit for large videos).
- **Blob Upload Service (`blob-service/`)**: Node.js Vercel Function issuing client upload tokens via `@vercel/blob/client` `handleUpload`.
- **Video Engine (`backend/`)**: Python + FastAPI + OpenCV + NumPy + FFmpeg packaged via `backend/Dockerfile.vercel` for Vercel Container Functions (Fluid Compute, 300s default execution timeout) with NDJSON progress streaming.
- **Unified Persistence (`backend/app/storage.py`)**: Automatically uses **Vercel Blob** when `BLOB_READ_WRITE_TOKEN` or `BLOB_STORE_ID` is present, and local disk (`backend/data/projects`) when running locally.

---

## Deploy 100% on Vercel (Recommended)

This project uses **Vercel Services** (in Beta on all plans) defined in `vercel.json` to run the Vite frontend, `@vercel/blob` upload handler, and Python/FFmpeg container backend together on one Vercel deployment:

1. Push this repository to GitHub (or deploy via `vercel deploy`).
2. Create / import the project in **Vercel**.
3. Connect a **Vercel Blob** store in your project's **Storage** tab (either Public or Private — BeatSlot auto-detects the store access mode, or set `VTM_BLOB_ACCESS=public` / `private`).
4. Deploy! Vercel automatically builds `frontend/`, `blob-upload`, and `backend/` (`Dockerfile.vercel`), and routes `/api/blob/*`, `/api/*`, and `/*` together.

*(Optional: you can also deploy the single container to Render using root `Dockerfile` / `render.yaml`.)*

---

## Run Locally

### One-command launcher
Windows PowerShell:
```powershell
.\start-local.ps1
```
macOS / Linux:
```bash
chmod +x start-local.sh && ./start-local.sh
```
Open `http://127.0.0.1:8000`.

### Development mode (hot reload)
Terminal 1 (Backend):
```powershell
$env:PYTHONPATH="backend"
backend\.venv\Scripts\python.exe -m uvicorn app.main:app --reload --port 8000
```
Terminal 2 (Frontend):
```powershell
cd frontend
npm run dev
```
Open `http://localhost:5173`.

## Running Tests
```powershell
$env:PYTHONPATH="backend"
backend\.venv\Scripts\python.exe -m pytest backend\tests\test_pipeline.py -v
```
