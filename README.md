# SafeGuard AI — PPE Compliance Monitoring System

Full-stack industrial workplace safety platform combining real-time **YOLOv8** Personal Protective Equipment (PPE) detection, **InsightFace (ArcFace)** biometric employee recognition, **ByteTrack** multi-object tracking, a **Node.js + Fastify + Drizzle ORM** backend API backed by **Supabase PostgreSQL (`pgvector`) & Storage**, and a **React + Vite** operations console.

---

## 1. Project Overview

SafeGuard AI monitors RTSP IP cameras and USB webcams to verify whether workers entering designated plant zones wear the required safety gear configured for that zone.

Key capabilities verified in the codebase:
- **Live & Multi-Camera Monitoring**: Real-time MJPEG stream overlay with anatomical PPE matching (`Hardhat`, `High-Vis Vest`, `Mask`) and negative-class detection (`NO-Hardhat`, `NO-Safety Vest`, `NO-Mask`).
- **Biometric Worker Identification**: Employee photo enrollment generates 512-dimensional InsightFace (`buffalo_l`) ArcFace embeddings stored in PostgreSQL (`pgvector`). Live streams match faces in-memory and fall back to `"unknown"` when no biometric match is found.
- **Zone-Based Safety Rules**: Assign mandatory PPE items and risk levels (`Low`, `Moderate`, `High`) per department and plant zone.
- **Violation & Alert Pipeline**: Automatic cooldown deduplication, snapshot upload to Supabase Storage (with automatic local `uploads/` and `snapshots/` fallback when offline/unconfigured), alert acknowledgment/resolution, dashboard metrics, and downloadable **PDF / CSV compliance reports**.
- **Authentication**: Supports Supabase Auth (`signInWithPassword`) in production and an explicit development admin account (`admin@safeguard.com` / `admin123` when `NODE_ENV=development` and non-production).

---

## 2. Architecture & Service Responsibilities

```text
+-----------------------------------+
|      Frontend (React + Vite)      |
|      http://localhost:5173        |
+-----------------+-----------------+
                  |  REST API (/api/*) + MJPEG Live Video (/api/v1/stream/feed)
        +---------v---------+          HTTP + X-API-Key           +-----------------------------------+
        |  Backend API      | <=================================> |  AI Worker (Python + FastAPI)     |
        |  Fastify + TS     |   /face/embeddings, /detections,    |  http://localhost:8000            |
        |  Drizzle ORM      |   /api/v1/face/*, /api/v1/stream/*  |  YOLOv8n PPE + InsightFace + BT   |
        |  :5000            |                                     +-----------------+-----------------+
        +---------+---------+                                                       |
                  |                                                                 | Snapshot Upload
                  v                                                                 v
+---------------------------------------------------------------------------------------------------+
|                           Supabase Cloud (or Local PostgreSQL + Local Disk)                        |
|   - PostgreSQL + pgvector (11 tables, 512-d face_embeddings)                                      |
|   - Supabase Auth (Admin login)                                                                   |
|   - Supabase Storage ("employee-photos", "violation-snapshots")                                   |
+---------------------------------------------------------------------------------------------------+
```

| Service | Tech Stack | Default Port | Primary Responsibilities |
| :--- | :--- | :--- | :--- |
| **Frontend** (`/` root) | React 19, Vite 8, React Router 7, Chart.js | `5173` | Operations dashboard, employee & face registration UI, zones/PPE rules, camera setup, live MJPEG viewer, violation review, PDF/CSV report export |
| **Backend** (`backend/`) | Node.js, TypeScript, Fastify 5, Drizzle ORM, Zod, `pg` | `5000` | Auth (`Supabase Auth` / dev login), REST CRUD APIs, Swagger UI (`/documentation`), DB queries, local file fallback serving (`/api/files/*`), orchestrating AI Worker streams |
| **AI Worker** (`ai-worker/`) | Python 3.12, FastAPI, Uvicorn, Ultralytics YOLOv8, InsightFace, OpenCV, ByteTrack (`lapx`) | `8000` | 512-d ArcFace face embedding generation, in-memory cosine face matching, YOLOv8 PPE detection + anatomical body-region attribution, violation cooldown & backend webhook reporting |

---

## 3. Prerequisites & Required Software

Install the following tools on a fresh **Windows 10/11** laptop before setting up the project:

1. **Git & Git LFS** (required to pull the `ai-worker/models/ppe_yolov8n.pt` weights):
   - Download from [https://git-scm.com/download/win](https://git-scm.com/download/win) (includes Git LFS) or install Git LFS separately from [https://git-lfs.com](https://git-lfs.com).
2. **Node.js 20 LTS or newer** (verified on Node.js `v24.16.0` and npm):
   - Download from [https://nodejs.org/](https://nodejs.org/).
3. **Python 3.10 – 3.12 (64-bit)** (verified on Python `3.12.10`):
   - Download from [https://www.python.org/downloads/windows/](https://www.python.org/downloads/windows/) and check **"Add python.exe to PATH"**.
   - *Compatibility note*: `ai-worker/requirements.txt` pins `numpy>=1.26.0,<2.0.0` for `insightface` / `onnxruntime` compatibility. Python `3.12` is strongly recommended; avoid Python `3.13+` unless prebuilt wheels exist for `insightface`.
4. **Supabase Account** (free tier works) OR a **local PostgreSQL 15+ server with the `pgvector` extension** installed.
5. *(Optional)* **Microsoft C++ Build Tools** if `pip` needs to build `insightface` from source on your Python version: [Visual Studio Build Tools ("Desktop development with C++")](https://visualstudio.microsoft.com/visual-cpp-build-tools/).
6. *(Optional)* **NVIDIA CUDA Toolkit + `onnxruntime-gpu`** if setting `USE_GPU=true` in `ai-worker/.env`.

---

## 4. Repository Folder Structure

```text
ppe/
├── .env.example                 # Frontend environment template
├── .gitattributes               # Git LFS tracking for ai-worker/models/ppe_yolov8n.pt
├── .gitignore                   # Excludes .env secrets, node_modules, venvs, local uploads, snapshots, buffalo_l
├── package.json                 # Frontend scripts & dependencies (React + Vite + oxlint)
├── start-dev.ps1                # Windows PowerShell launcher for all 3 services
├── README.md                    # Complete setup & deployment documentation
├── src/                         # React frontend source (pages, components, routes, services/api.js)
├── backend/
│   ├── .env.example             # Backend API & Database environment template
│   ├── drizzle.config.ts        # Drizzle Kit config (reads compiled dist/db/schema/index.js)
│   ├── drizzle/migrations/      # Generated SQL migration files (0000_wild_rick_jones.sql)
│   ├── supabase/setup.sql       # Complete idempotent Supabase PostgreSQL + Storage SQL script
│   ├── package.json             # Backend scripts (dev, build, start, db:*, typecheck, test)
│   ├── src/
│   │   ├── app.ts               # Fastify app, CORS, Swagger (/documentation), /health, /api/files fallback
│   │   ├── server.ts            # HTTP server entrypoint
│   │   ├── config/env.ts        # Zod-validated environment config
│   │   ├── db/                  # Drizzle PostgreSQL pool, relations, and 11 table schemas
│   │   ├── integrations/        # AI Worker HTTP client & Supabase client/storage service
│   │   ├── middleware/          # Auth (JWT / dev token / X-API-Key), error handler, request ID
│   │   ├── modules/             # auth, departments, zones, ppe, employees, face, cameras, sessions, detections, violations, notifications, dashboard, reports
│   │   └── scripts/             # align-db-schema.ts (constraints + indexes), seed.ts (defaults + --demo)
│   └── tests/                   # Backend integration tests (node:test via tsx)
└── ai-worker/
    ├── .env.example             # AI Worker environment template
    ├── config.py                # Pydantic settings (ports, thresholds, PPE_MODEL_PATH, BACKEND_URL)
    ├── main.py                  # FastAPI entrypoint (/health, /docs) & lifespan startup
    ├── requirements.txt         # Python dependencies
    ├── models/
    │   └── ppe_yolov8n.pt       # Fine-tuned 10-class YOLOv8n PPE detection model (Git LFS)
    ├── core/                    # ppe_detector.py, face_recognizer.py, employee_registry.py, tracker.py, rule_engine.py, rtsp_stream.py
    ├── routes/                  # face_routes.py (/api/v1/face/*), stream_routes.py (/api/v1/stream/*)
    ├── services/                # backend_client.py, stream_manager.py, supabase_uploader.py
    └── tests/test_core.py       # Offline unit tests (rule engine, tracker, missing-model guard)
```

---

## 5. How to Clone the Project

Open **PowerShell** and run:

```powershell
# Enable Git LFS so binary YOLO weights (ppe_yolov8n.pt) are downloaded instead of pointer stubs
git lfs install

# Clone the repository (replace <REPO_URL> with your GitHub repository URL)
git clone <REPO_URL>
Set-Location ppe

# Ensure Git LFS objects are fully pulled
git lfs pull

# Verify ai-worker\models\ppe_yolov8n.pt is ~6.25 MB (not ~130 bytes)
Get-Item .\ai-worker\models\ppe_yolov8n.pt | Select-Object Name, Length
```

---

## 6. Install Frontend Dependencies

From the repository root (`ppe`):

```powershell
npm.cmd install
```

*(Note: In PowerShell, using `npm.cmd` avoids script execution-policy issues with `npm.ps1`. If you prefer plain `npm install`, see Section 15 Troubleshooting.)*

---

## 7. Install Backend Dependencies

```powershell
Set-Location .\backend
npm.cmd install
Set-Location ..
```

---

## 8. Install Python Dependencies (AI Worker)

Create an isolated virtual environment inside `ai-worker\.venv-win` and install all packages:

```powershell
Set-Location .\ai-worker

# Create Windows virtual environment (Python 3.12 recommended)
python -m venv .venv-win

# Upgrade pip and install dependencies
.\.venv-win\Scripts\python.exe -m pip install --upgrade pip
.\.venv-win\Scripts\pip.exe install -r requirements.txt

Set-Location ..
```

---

## 9. Configure Environment Variables

Create your local `.env` files from the `.env.example` templates (all `.env` files are excluded from Git):

```powershell
Copy-Item .env.example .env
Copy-Item backend\.env.example backend\.env
Copy-Item ai-worker\.env.example ai-worker\.env
```

Every variable is documented inside the `.env.example` files. Summary of what must match across services:

### Frontend (`.env`)
| Variable | Required | Default / Example | Purpose |
| :--- | :--- | :--- | :--- |
| `VITE_API_URL` | Optional (dev default) | `http://localhost:5000/api` | Fastify Backend API URL |
| `VITE_AI_WORKER_URL` | Optional (dev default) | `http://localhost:8000` | AI Worker URL for MJPEG live feeds |

### Backend (`backend/.env`)
| Variable | Required | Default / Example | Where to Obtain |
| :--- | :--- | :--- | :--- |
| `NODE_ENV`, `PORT`, `HOST`, `LOG_LEVEL` | Optional | `development`, `5000`, `0.0.0.0`, `info` | Runtime settings |
| `DATABASE_URL` | **Mandatory** for DB | `postgresql://postgres:...@...:5432/postgres` | **Supabase -> Project Settings -> Database -> Connection string (URI)** (Session pooler for IPv4 networks), or local Postgres URI |
| `DB_POOL_MAX`, `DB_IDLE_TIMEOUT_MS` | Optional | `10`, `30000` | `pg` pool sizing |
| `SUPABASE_URL` | Mandatory for Cloud Auth/Storage | `https://<ref>.supabase.co` | **Supabase -> Project Settings -> API -> Project URL** |
| `SUPABASE_ANON_KEY` | Mandatory for Supabase Auth | `<anon-key>` | **Supabase -> Project Settings -> API -> `anon` `public`** |
| `SUPABASE_SERVICE_ROLE_KEY` | Mandatory for Storage & JWT verification | `<service-role-key>` | **Supabase -> Project Settings -> API -> `service_role` `secret`** |
| `SUPABASE_STORAGE_BUCKET`, `SUPABASE_EMPLOYEE_BUCKET`, `SUPABASE_VIOLATIONS_BUCKET` | Optional | `employee-photos`, `employee-photos`, `violation-snapshots` | Supabase Storage bucket names |
| `CORS_ORIGIN` | Optional | `http://localhost:5173` | Frontend browser origin |
| `JWT_SECRET` | Mandatory in prod | Random 32+ char string | Self-generated random secret |
| `AI_SERVICE_URL` | Optional | `http://localhost:8000` | AI Worker base URL |
| `AI_SERVICE_API_KEY` | Mandatory shared key if enabled | `<shared-secret>` | Must match `AI_SERVICE_API_KEY` in `ai-worker/.env` |

### AI Worker (`ai-worker/.env`)
| Variable | Required | Default / Example | Where to Obtain |
| :--- | :--- | :--- | :--- |
| `AI_WORKER_PORT`, `AI_WORKER_HOST` | Optional | `8000`, `0.0.0.0` | FastAPI listen address |
| `AI_SERVICE_API_KEY` | Mandatory shared key if enabled | `<shared-secret>` | Must **exactly match** `backend/.env` |
| `PPE_MODEL_PATH` | **Mandatory** | `models/ppe_yolov8n.pt` | Fine-tuned YOLOv8 weights inside `ai-worker/` |
| `PPE_CONFIDENCE_THRESHOLD` | Optional | `0.50` | Minimum YOLO confidence (`0.0`–`1.0`) |
| `FACE_MODEL_NAME` | Optional | `buffalo_l` | InsightFace ArcFace model pack name |
| `FACE_DETECTION_CONFIDENCE`, `FACE_MATCH_THRESHOLD` | Optional | `0.60`, `0.58` | Face detection & cosine similarity thresholds |
| `USE_GPU` | Optional | `false` | `true` only with CUDA + `onnxruntime-gpu` |
| `BACKEND_URL` | Optional | `http://localhost:5000/api` | Must match backend `PORT` |
| `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `SUPABASE_VIOLATIONS_BUCKET` | Optional | Empty / `violation-snapshots` | Supabase API settings (if blank, snapshots save locally in `ai-worker/snapshots/`) |
| `VIOLATION_COOLDOWN_SECONDS` | Optional | `15.0` | Duplicate violation alert cooldown |

> **Important**: If your database password contains special characters (`@`, `#`, `$`, `%`, `/`, `:`), URL-encode them inside `DATABASE_URL` (e.g., `@` -> `%40`). And ensure `DATABASE_URL` begins with `postgresql://` or `postgres://`, **not** `https://`.

---

## 10. Create & Configure Supabase

1. Log in to [https://supabase.com](https://supabase.com) and click **New project**. Wait for provisioning to complete.
2. **Database Connection String (`DATABASE_URL`)**:
   - Open **Project Settings -> Database -> Connection string -> URI**.
   - On most Windows home/office networks (IPv4-only), select the **Session pooler** URI (`aws-0-<region>.pooler.supabase.com:5432`) instead of the direct IPv6-only host.
   - Replace `[YOUR-PASSWORD]` with your database password and paste into `backend/.env` as `DATABASE_URL=...`.
3. **API Keys (`SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`)**:
   - Open **Project Settings -> API**.
   - Copy **Project URL** -> `SUPABASE_URL` (both `backend/.env` and optionally `ai-worker/.env`).
   - Copy **`anon` `public`** -> `SUPABASE_ANON_KEY` in `backend/.env`.
   - Copy **`service_role` `secret`** -> `SUPABASE_SERVICE_ROLE_KEY` (never expose this in root `.env`!).
4. **Storage Buckets**:
   - Running `backend/supabase/setup.sql` (Section 11) creates **`employee-photos`** and **`violation-snapshots`** automatically with public read access, OR create both as **Public buckets** manually under **Supabase Dashboard -> Storage**.
5. **Authentication User (for Production)**:
   - Under **Authentication -> Users -> Add user**, create an admin email & password for signing in via `/login` when running in `NODE_ENV=production`. (In `NODE_ENV=development`, `admin@safeguard.com` / `admin123` also works out of the box.)

---

## 11. Run Database Migrations & Seed Data

### Option A — One-Click Supabase SQL Editor (Recommended for a brand-new Supabase project)
1. Open **Supabase Dashboard -> SQL Editor -> New query**.
2. Paste the entire contents of `backend/supabase/setup.sql` and click **Run**.
   This idempotently enables `pgcrypto` + `vector` (`pgvector`), creates all 11 tables, foreign keys, `CHECK` constraints, repository indexes, baseline PPE items & departments, and the two Supabase Storage buckets.
3. Then run the Node seed command locally to add default plant zones (and optional demo cameras/workers):

```powershell
Set-Location .\backend
npm.cmd run db:seed
# Optional: also insert 1 demo webcam record and 2 fictional demo employees
# npm.cmd run db:seed:demo
Set-Location ..
```

### Option B — Drizzle ORM CLI (Supabase or Local PostgreSQL 15+ with `pgvector`)
Ensure `backend/.env` has a valid `DATABASE_URL` and `pgvector` is available on the PostgreSQL server:

```powershell
Set-Location .\backend

# Apply generated Drizzle SQL migrations (enables vector extension + creates all 11 tables)
npm.cmd run db:migrate

# Or push Drizzle TypeScript schema directly:
# npm.cmd run db:push

# Apply CHECK constraints and performance indexes
npm.cmd run db:align

# Seed mandatory baseline PPE items, departments, and default zones
npm.cmd run db:seed

# Optional: seed demo webcam + fictional employees
# npm.cmd run db:seed:demo

Set-Location ..
```

*(Note: After running `setup.sql` via Option A, you do not need `db:push` unless you modify schema files in `backend/src/db/schema/`.)*

---

## 12. Obtain & Configure AI Models

### 1. YOLOv8 PPE Detection Model (`ai-worker/models/ppe_yolov8n.pt`)
- **Required file**: `ai-worker/models/ppe_yolov8n.pt` (~6.25 MB), configured via `PPE_MODEL_PATH=models/ppe_yolov8n.pt` in `ai-worker/.env`.
- **Source**: Stored in this Git repository via **Git LFS** (`.gitattributes`). Running `git lfs pull` after cloning places it at `ai-worker/models/ppe_yolov8n.pt`.
- **Verified model classes (10 classes)**:
  `Hardhat`, `Mask`, `NO-Hardhat`, `NO-Mask`, `NO-Safety Vest`, `Person`, `Safety Cone`, `Safety Vest`, `machinery`, `vehicle`.
- **Missing-model behavior**: `PPEDetector` (`ai-worker/core/ppe_detector.py`) raises an explicit `FileNotFoundError` if `PPE_MODEL_PATH` is missing rather than silently falling back to generic COCO weights (generic `yolov8n.pt` lacks PPE classes).

### 2. InsightFace ArcFace Model Pack (`buffalo_l`)
- **Required pack**: `buffalo_l` (~341 MB across 5 ONNX files: `1k3d68.onnx`, `2d106det.onnx`, `det_10g.onnx`, `genderage.onnx`, `w600k_r50.onnx`). Not committed to Git because `.gitignore` excludes `ai-worker/models/buffalo_l/`.
- **How to obtain**:
  - **Automatic (default)**: On the first startup or first face enrollment/stream request when internet access is available, InsightFace automatically downloads `buffalo_l` into `%USERPROFILE%\.insightface\models\buffalo_l`.
  - **Manual / Offline install**: Download `buffalo_l.zip` from the official InsightFace release (`https://github.com/deepinsight/insightface/releases/download/v0.7/buffalo_l.zip`) and extract the 5 `.onnx` files directly into `ai-worker\models\buffalo_l\` (so `ai-worker\models\buffalo_l\w600k_r50.onnx` exists). `ai-worker/core/face_recognizer.py` automatically detects `ai-worker\models\buffalo_l\` first before falling back to `~/.insightface`.

---

## 13. Start All Three Services

### Option A — Quick Launch Script (Separate Terminal Windows)
From the repository root (`ppe`):

```powershell
powershell -ExecutionPolicy Bypass -File .\start-dev.ps1
```

This checks `.env` files, Node dependencies, and `ppe_yolov8n.pt`, then opens 3 dedicated PowerShell windows for Backend (`5000`), AI Worker (`8000`), and Frontend (`5173`).

### Option B — Manual 3-Terminal Startup (Preserves Individual Commands)

**Terminal 1 — Backend API (`http://localhost:5000`)**
```powershell
Set-Location .\backend
npm.cmd run dev
```

**Terminal 2 — Python AI Worker (`http://localhost:8000`)**
```powershell
Set-Location .\ai-worker
.\.venv-win\Scripts\python.exe -m uvicorn main:app --host 0.0.0.0 --port 8000 --reload --reload-exclude .venv-win --reload-exclude models
```

**Terminal 3 — Frontend UI (`http://localhost:5173`)**
```powershell
# Run from repository root (ppe\)
npm.cmd run dev
```

Open [http://localhost:5173](http://localhost:5173) in your browser.
In development mode (`NODE_ENV=development`), you can sign in with `admin@safeguard.com` / `admin123` (or with a Supabase Auth user you created in Section 10).

---

## 14. Verify Services & Test Suites

### Verify Running Services (PowerShell)
```powershell
# 1. Backend API health
Invoke-RestMethod http://localhost:5000/health

# 2. Backend -> PostgreSQL / Supabase DB connectivity (expects configured DATABASE_URL)
Invoke-RestMethod http://localhost:5000/health/database

# 3. AI Worker health
Invoke-RestMethod http://localhost:8000/health

# 4. Frontend Vite server (expects HTTP 200)
(Invoke-WebRequest http://localhost:5173 -UseBasicParsing).StatusCode
```

Interactive API Docs:
- Backend Swagger UI: [http://localhost:5000/documentation](http://localhost:5000/documentation)
- AI Worker FastAPI Docs: [http://localhost:8000/docs](http://localhost:8000/docs)

### Run Verification Suites
```powershell
# Frontend lint + production bundle
npm.cmd run lint
npm.cmd run build

# Backend typecheck + compile + API unit/integration tests
Set-Location .\backend
npm.cmd run typecheck
npm.cmd run build
npm.cmd test
Set-Location ..

# AI Worker unit tests
Set-Location .\ai-worker
.\.venv-win\Scripts\python.exe -m unittest discover -s tests -v
Set-Location ..
```

---

## 15. Common Errors & Troubleshooting

| Error / Symptom | Cause | Fix |
| :--- | :--- | :--- |
| `npm.ps1 cannot be loaded because running scripts is disabled` | Windows PowerShell default script execution policy | Run `npm.cmd` instead of `npm`, or allow local scripts once for your user: `Set-ExecutionPolicy -Scope CurrentUser RemoteSigned` |
| `FileNotFoundError: YOLO PPE model weights not found at '...ppe_yolov8n.pt'` | Git LFS pointer not pulled or wrong `PPE_MODEL_PATH` | Run `git lfs install; git lfs pull` and verify `ai-worker\models\ppe_yolov8n.pt` is ~6.25 MB, not a 130-byte text pointer |
| `Invalid environment variables configuration: DATABASE_URL must start with postgresql://` | Supabase HTTPS Project URL pasted into `DATABASE_URL` | Copy the PostgreSQL URI from **Supabase -> Project Settings -> Database -> Connection string (URI)** |
| `ENETUNREACH` / timeout connecting to `db.<ref>.supabase.co:5432` | Supabase direct DB host resolves to IPv6 on an IPv4-only network | Switch `DATABASE_URL` to Supabase's **Session pooler** URI (`*.pooler.supabase.com:5432`) |
| `ERROR: type "vector" does not exist` | `pgvector` extension not enabled before creating `face_embeddings` | Run `CREATE EXTENSION IF NOT EXISTS "vector";` (or use `backend/supabase/setup.sql` / updated `0000_wild_rick_jones.sql`) |
| `401 Unauthorized` between Backend and AI Worker | `AI_SERVICE_API_KEY` mismatch | Make `AI_SERVICE_API_KEY` identical in `backend\.env` and `ai-worker\.env` |
| `pip install insightface` fails on Windows | Missing C++ compiler or incompatible Python version (> 3.12) | Use **Python 3.12** and install **Visual Studio C++ Build Tools** ("Desktop development with C++") if compiling wheels |
| `buffalo_l` slow or fails on offline laptop | Auto-download from GitHub blocked / offline | Manually download `buffalo_l.zip` (`github.com/deepinsight/insightface/releases/tag/v0.7`) and extract `.onnx` files into `ai-worker\models\buffalo_l\` |
| `EADDRINUSE` on port `5000`, `8000`, or `5173` | Previous server still running | Find & stop it in PowerShell: `Get-NetTCPConnection -LocalPort 5000 \| Select-Object OwningProcess`, then `Stop-Process -Id <PID> -Force` |
