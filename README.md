# CAVA — Context-Aware Vision AI
### Intelligent Real-Time Workspace Monitoring, Object Tracking & Behavioral Analytics

[![FastAPI](https://img.shields.io/badge/Backend-FastAPI_0.115+-009688.svg?style=flat&logo=fastapi)](https://fastapi.tiangolo.com)
[![YOLOv8](https://img.shields.io/badge/Vision-YOLOv8n-00FFFF.svg?style=flat&logo=yolo)](https://ultralytics.com)
[![PyTorch](https://img.shields.io/badge/Classifier-ResNet18_Places365-EE4C2C.svg?style=flat&logo=pytorch)](https://pytorch.org)
[![React](https://img.shields.io/badge/Frontend-React_18_TypeScript-61DAFB.svg?style=flat&logo=react)](https://react.dev)
[![PostgreSQL](https://img.shields.io/badge/Database-PostgreSQL_16-4169E1.svg?style=flat&logo=postgresql)](https://www.postgresql.org)
[![TailwindCSS](https://img.shields.io/badge/Styling-Tailwind_CSS_v4-38B2AC.svg?style=flat&logo=tailwind-css)](https://tailwindcss.com)

---

## 📖 Abstract & Overview

**CAVA (Context-Aware Vision AI)** is an end-to-end, real-time computer vision and behavioral intelligence platform designed for modern workspaces, research labs, and academic environments. Combining lightweight deep learning models with stateful temporal tracking and spatial heuristics, CAVA moves beyond simple object counting to understand **human context, physical interactions, ergonomic habits, and environmental anomalies**.

### Core Objectives
1. **Multi-Model Vision Fusion:** Synchronous execution of **YOLOv8n** for fast object localization and **ResNet-18 (Places365)** for environmental context classification.
2. **Persistent Identity & Interaction Inference:** Uses the **SORT algorithm** (Kalman Filters + Hungarian Assignment) coupled with geometric body-part spatial reasoning (hands-on-device heuristics) to identify activities such as *Laptop Work*, *Phone Usage*, *Reading*, and *Breaks*.
3. **Zone-Aware Behavioral Rules:** Dynamic contextual evaluation across customizable zones (`desk`, `overhead`, `break_room`, `canteen`) with automated multi-tier anomaly detection (inactivity, screen time overruns, unattended devices).
4. **Low-Latency Streaming Architecture:** Decoupled background processing pipeline serving both low-latency **MJPEG video streams** and **WebSocket JSON telemetry** to a React dashboard.

---

## 🏛️ System Architecture

```
┌────────────────────────────────────────────────────────────────────────────────┐
│                           VIDEO INGESTION LAYER                                │
│   [ Laptop Webcam (DirectShow/V4L2) ]  [ DroidCam Wi-Fi ]  [ DroidCam USB/ADB ]│
└──────────────────────────────────────┬─────────────────────────────────────────┘
                                       │ cv2.VideoCapture (Buffered)
                                       ▼
┌────────────────────────────────────────────────────────────────────────────────┐
│                       CORE VISION PIPELINE (Background Thread)                 │
│                                                                                │
│  ┌───────────────────────┐   ┌───────────────────────┐   ┌──────────────────┐  │
│  │ YOLOv8 Object Detector│   │ SORT Tracking Engine  │   │ Spatial Reasoner │  │
│  │  - 19 COCO Classes    │──▶│  - Kalman Filter      │──▶│  - Hands-on IOU  │  │
│  │  - Priority Tiers     │   │  - Hungarian Assign   │   │  - Zone Physics  │  │
│  └───────────────────────┘   └───────────────────────┘   └────────┬─────────┘  │
│              │                                                    │            │
│              ▼                                                    ▼            │
│  ┌───────────────────────┐                               ┌──────────────────┐  │
│  │ ResNet18 (Places365)  │                               │  Alert Engine    │  │
│  │  - 365 Scene Classes  │                               │  - 7 Rules       │  │
│  │  - Heuristic Mapper   │                               │  - Cooldowns     │  │
│  └───────────────────────┘                               └──────────────────┘  │
└──────────────────────┬────────────────────────────────────────────┬────────────┘
                       │                                            │
        Shared Memory Mutex Locks                            Batched DB Writes (3s)
                       │                                            │
                       ▼                                            ▼
┌──────────────────────────────────────────────┐    ┌────────────────────────────┐
│          FASTAPI NETWORKING LAYER            │    │     POSTGRESQL DATABASE    │
│  - /stream/video       (MJPEG HTTP Stream)   │    │  - cameras & camera_zones  │
│  - /ws/live            (WebSocket 30 FPS)    │◀──▶│  - detections & tracks     │
│  - /api/*              (REST Endpoints)      │    │  - scenes & alerts         │
│  - /api/charts/*       (Seaborn PNGs)        │    │  - camera_config           │
└──────────────────────┬───────────────────────┘    └────────────────────────────┘
                       │ HTTP / WS
                       ▼
┌────────────────────────────────────────────────────────────────────────────────┐
│                        REACT (VITE) WEB DASHBOARD                              │
│  [ Live Monitor ] [ Overview ] [ Detections ] [ Scene Analytics ] [ Settings ] │
└────────────────────────────────────────────────────────────────────────────────┘
```

---

## 🔄 End-to-End System Data Flow

```mermaid
sequenceDiagram
    autonumber
    participant Cam as Video Capture (Webcam/DroidCam)
    participant Pipe as Core Pipeline Thread
    participant AI as AI Engine (YOLO + SORT + ResNet)
    participant Shared as Shared Memory (shared.py)
    participant DB as PostgreSQL (cava)
    participant API as FastAPI Server
    participant WS as WebSocket Clients (/ws/live)
    participant Web as React Frontend

    Cam->>Pipe: Raw Frame BGR (640x480 / 1280x720)
    Pipe->>Pipe: Check Stop Token & Reconnect Watchdog

    par Vision Processing
        Pipe->>AI: AI Frame (Every N Frames)
        AI->>AI: YOLOv8n Detection (Priority Tiers)
        AI->>AI: SORT Kalman Tracker (ID assignment)
        AI->>AI: Geometric Interaction Check (Hands-on-Desk)
        AI->>AI: ResNet-18 Places365 (Top-5 Scene Classification)
        AI->>AI: Alert Engine (Threshold & Anomaly Evaluation)
        AI-->>Pipe: Processed FrameData Object
    and Frame Compression
        Pipe->>Pipe: Resize & Encode JPEG
        Pipe->>Shared: Store JPEG & Increment Revision
    end

    opt Throttled Persistence (Every 3 seconds or on Alert)
        Pipe->>DB: Save Detections, Scene Snapshots & Alerts
    end

    Pipe->>Shared: Set _latest_frame_data

    par Real-Time Streaming
        API->>Shared: Read _latest_jpeg on Revision Change
        API->>Web: Yield Chunk to /stream/video (MJPEG)
    and Live Telemetry
        API->>Shared: Poll get_latest_frame_data()
        API->>WS: Push JSON Frame Payload (~30 FPS)
        WS->>Web: Render Dynamic BBoxes & Scene Badges
    end
```

---

## 📂 Project Directory & File Structure

```text
cava/
├── package.json                         # Monorepo root workspace definition (npm workspaces)
├── package-lock.json                    # Locked npm dependency tree
├── run.bat                              # 1-Click Windows launcher (CRLF format)
├── run.sh                               # 1-Click Linux / Ubuntu launcher
├── .gitignore                           # Git exclusions (envs, venvs, node_modules, caches)
├── README.md                            # System documentation
│
├── scripts/
│   └── run-backend.js                   # Cross-platform Python runner (handles spaces & OS venv)
│
├── backend/                             # Python FastAPI Backend
│   ├── Dockerfile                       # Hugging Face Spaces container config (port 7860)
│   ├── .dockerignore                    # Docker build exclusions
│   ├── .env.example                     # Backend environment template
│   ├── main.py                          # FastAPI entry point, lifespan, DB bootstrap & system routes
│   ├── shared.py                        # Thread-safe in-memory JPEG revision buffer
│   ├── requirements.txt                 # Python dependencies
│   ├── yolov8n.pt                       # Pretrained YOLOv8 nano model weights (~6 MB)
│   │
│   ├── api/                             # FastAPI Routing Submodules
│   │   ├── camera_mode.py               # Camera hot-swap controller & ADB USB status endpoints
│   │   ├── chart_routes.py              # Server-side Matplotlib/Seaborn dark-theme chart generators
│   │   ├── detection_routes.py          # REST endpoints for Detections, Alerts, Cameras & Analytics
│   │   ├── live.py                      # WebSocket (/ws/live) streaming telemetry router
│   │   ├── settings.py                  # Runtime configuration API (GET / PATCH / RESET / EXPORT)
│   │   └── stream.py                    # Multipart MJPEG live video feed generator (/stream/video)
│   │
│   ├── core/                            # Vision & Behavioral Intelligence Engines
│   │   ├── alert_engine.py              # Stateful 7-rule behavioral anomaly detection engine
│   │   ├── detection.py                 # YOLOv8 object detector with class priority tiers
│   │   ├── interaction.py               # Geometric human-object spatial reasoning across zones
│   │   ├── pipeline.py                  # Master background capture, AI loop & auto-reconnect
│   │   ├── settings.py                  # In-memory settings store with live hot-reloading
│   │   └── tracking.py                  # SORT tracker (Kalman Filter + Hungarian Algorithm)
│   │
│   ├── database/
│   │   └── init.sql                     # PostgreSQL schema & performance indexes
│   │
│   ├── db/
│   │   ├── connection.py                # Engine setup, auto-DB creation & schema migrations
│   │   └── models.py                    # SQLAlchemy ORM models
│   │
│   ├── engine/
│   │   ├── scene_model.py               # ResNet-18 model with MIT Places365 weights
│   │   └── scene_mapper.py              # Maps 365 Places365 categories into 6 environments
│   │
│   ├── models/
│   │   └── categories_places365.txt     # MIT Places365 class labels
│   │
│   └── services/
│       └── db_service.py                # CRUD transactions, NumPy serialization & analytics queries
│
└── frontend/                            # React + Vite TypeScript Dashboard
    ├── package.json                     # Frontend npm manifest
    ├── vite.config.ts                   # Vite bundler configuration
    ├── postcss.config.mjs               # PostCSS styling configuration
    ├── vercel.json                      # Vercel SPA routing rewrites
    ├── index.html                       # HTML application container
    ├── .env.example                     # Frontend environment template
    │
    ├── public/
    │   └── _redirects                   # Netlify SPA routing fallback
    │
    └── src/
        ├── main.tsx                     # React DOM entry point
        ├── config/api.ts                # Centralized API & WebSocket base URL resolver
        ├── app/
        │   ├── App.tsx                  # App shell, navigation sidebar & route layout
        │   ├── context/ThemeContext.tsx # Dark / Light theme provider
        │   └── components/              # 11 modular dashboard views & UI components
        ├── assets/                      # Raven animated video logo & media
        └── styles/                      # Tailwind CSS v4 stylesheets
```

---

## 💻 Local Quick Start

### Prerequisites
- **Node.js:** v18+
- **Python:** v3.10 – v3.13
- **PostgreSQL:** v14+ (running locally on port `5432`)

### 1-Click Launch
- **Windows:** Double-click `run.bat` or run `.\run.bat`
- **Linux / Ubuntu:** `chmod +x run.sh && ./run.sh`

### Manual Setup
1. **Install root & frontend dependencies:**
   ```bash
   npm install
   ```
2. **Create Python virtual environment & install backend packages:**
   ```bash
   cd backend
   # Windows:
   python -m venv venv_win
   .\venv_win\Scripts\activate
   # Linux:
   python3 -m venv venv
   source venv/bin/activate

   pip install -r requirements.txt
   ```
3. **Configure environment files:**
   - Copy `backend/.env.example` to `backend/.env` and set your `DB_PASSWORD`.
   - Copy `frontend/.env.example` to `frontend/.env`.
4. **Run both servers concurrently:**
   ```bash
   npm run all
   ```
   - **Frontend:** `http://localhost:5173`
   - **Backend API:** `http://localhost:8000`
   - **API Docs:** `http://localhost:8000/docs`

*(CAVA automatically creates the `cava` PostgreSQL database via `ensure_database()` on startup if it does not exist yet.)*

---

## 🌐 Cloud Deployment (Free Stack)

CAVA is pre-configured for deployment using **Vercel / Netlify** (Frontend) + **Hugging Face Spaces** (Backend Docker, 16 GB RAM free) + **Neon.tech** (PostgreSQL):

1. **Database (Neon.tech):**
   - Create a free project on [neon.tech](https://neon.tech) and copy the `DATABASE_URL` connection string.
2. **Backend (Hugging Face Spaces — Docker):**
   - Create a new Space with **Docker (Blank)** SDK (port `7860` is configured in `backend/Dockerfile`).
   - Upload `backend/` contents to the Space.
   - Add Secrets in Space Settings:
     - `DATABASE_URL` = your Neon PostgreSQL connection string
     - `CORS_ORIGINS` = `https://your-frontend-url.vercel.app`
3. **Frontend (Vercel or Netlify):**
   - Import this GitHub repository and set **Root / Base Directory** to `frontend`.
   - Set environment variables:
     - `VITE_API_BASE_URL` = `https://<your-hf-space>.hf.space`
     - `VITE_WS_BASE_URL` = `wss://<your-hf-space>.hf.space`
   - Deploy (`vercel.json` and `public/_redirects` handle SPA routing automatically).

---

## 🔒 Security Note
- All real credentials in `.env` are excluded from Git via `.gitignore`.
- Only `.env.example` templates with placeholder values are committed.
