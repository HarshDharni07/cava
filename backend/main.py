"""
CAVA — FastAPI Application Entry Point
Starts the pipeline and registers routers.

Run with:
  cd backend
  uvicorn main:app --reload --host 0.0.0.0 --port 8000
"""

import os
import time
from contextlib import asynccontextmanager
from dotenv import load_dotenv

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

load_dotenv(override=True)

_start_time = time.time()   # used by /api/system/uptime

# ---------- Pipeline Setup ----------
from services.db_service import db_service
from db.connection import ensure_database, ensure_schema, seed_demo_data, SessionLocal

# Global pipeline instance (None when running in CLOUD_DEMO_MODE)
pipeline = None
CLOUD_DEMO_MODE = os.getenv("CLOUD_DEMO_MODE", "false").strip().lower() in {"1", "true", "yes"}


import subprocess
import urllib.request


def _source_from_db() -> dict:
    """
    Read the full camera config from the DB camera_config table.
    Returns a dict with source, mode, wifi_ip.
    """
    try:
        db = SessionLocal()
        row = db.execute(__import__('sqlalchemy').text(
            "SELECT source, mode, wifi_ip FROM camera_config ORDER BY id LIMIT 1"
        )).first()
        db.close()
        if row:
            src = str(row[0]).strip('"\'') if row[0] else "0"
            src = str(int(src)) if src.isdigit() else src
            return {"source": src, "mode": row[1] or "laptop", "wifi_ip": row[2]}
    except Exception as e:
        print(f"[CAVA] DB source read failed, falling back to env: {e}")

    src = os.getenv("CAMERA_SOURCE", "0").strip('"\'"')
    return {"source": str(int(src)) if src.isdigit() else src, "mode": "laptop", "wifi_ip": None}


def _check_usb_phone() -> str | None:
    """
    Check if an Android phone is connected via USB with an authorized ADB session
    and DroidCam is reachable on the forwarded port.
    Returns the DroidCam USB stream URL, or None if unavailable.
    """
    try:
        result = subprocess.run(["adb", "devices"], capture_output=True, text=True, timeout=5)
        lines = [l.strip() for l in result.stdout.splitlines() if l.strip() and "List of" not in l]
        authorized = [l for l in lines if "\t" in l and "device" in l and "unauthorized" not in l]
        if not authorized:
            return None

        # Forward DroidCam port
        droidcam_port = os.getenv("DROIDCAM_PORT", "4747")
        fwd = subprocess.run(
            ["adb", "forward", f"tcp:{droidcam_port}", f"tcp:{droidcam_port}"],
            capture_output=True, text=True, timeout=5
        )
        if fwd.returncode != 0:
            return None

        # Verify DroidCam is actually open on the phone
        url = f"http://localhost:{droidcam_port}/video"
        try:
            req = urllib.request.urlopen(url, timeout=2)
            req.close()
            return url
        except Exception:
            # Port forwarded but DroidCam not open on phone yet
            print("[AutoDetect] ADB authorized but DroidCam not responding — phone app not open?")
            return None

    except FileNotFoundError:
        return None  # adb not installed
    except Exception:
        return None


def _check_wifi_camera(ip: str) -> str | None:
    """Ping a saved WiFi DroidCam IP. Returns stream URL if reachable, else None."""
    if not ip:
        return None
    try:
        droidcam_port = os.getenv("DROIDCAM_PORT", "4747")
        url = f"http://{ip}:{droidcam_port}/video"
        req = urllib.request.urlopen(url, timeout=2)
        req.close()
        return url
    except Exception:
        return None


def _auto_detect_source(db_config: dict) -> tuple[str, str]:
    """
    Smart startup source detection. Checks in priority order:
      1. USB phone (ADB + DroidCam open)
      2. WiFi camera (saved IP reachable)
      3. DB saved source (user's last manual choice)
      4. Laptop webcam (index 0) — always works
    Returns (source, reason_log_string).
    """
    saved_source = db_config["source"]
    saved_wifi_ip = db_config.get("wifi_ip")

    print("[AutoDetect] Probing camera sources...")

    # 1. USB phone
    usb_url = _check_usb_phone()
    if usb_url:
        print(f"[AutoDetect] ✓ USB phone detected (DroidCam open) → {usb_url}")
        return usb_url, "usb"

    print("[AutoDetect] ✗ No USB phone / DroidCam not open")

    # 2. WiFi camera (saved IP)
    if saved_wifi_ip:
        wifi_url = _check_wifi_camera(saved_wifi_ip)
        if wifi_url:
            print(f"[AutoDetect] ✓ WiFi camera reachable → {wifi_url}")
            return wifi_url, "wifi"
        print(f"[AutoDetect] ✗ WiFi camera {saved_wifi_ip} not reachable")

    # 3. Use whatever the user last manually saved (could be laptop/usb/wifi source)
    if saved_source and saved_source != "0":
        print(f"[AutoDetect] → Using saved DB source: {saved_source}")
        return saved_source, "saved"

    # 4. Laptop webcam fallback
    print("[AutoDetect] → Falling back to laptop webcam (index 0)")
    return "0", "laptop"


def _get_default_camera_id() -> str | None:
    """
    Look up the UUID of the first camera row (seeded by seed_demo_data on boot).
    Returns the UUID as a string, or None if no camera exists yet.
    Fix #11/#12: passes a real camera_id to the Pipeline so detections and
    scenes are no longer saved with NULL camera_id.
    """
    try:
        db = SessionLocal()
        row = db.execute(__import__('sqlalchemy').text(
            "SELECT id FROM cameras ORDER BY created_at LIMIT 1"
        )).first()
        db.close()
        if row and row[0]:
            return str(row[0])
    except Exception as e:
        print(f"[CAVA] Camera ID lookup failed: {e}")
    return None

@asynccontextmanager
async def lifespan(app: FastAPI):
    global pipeline

    try:
        ensure_database()
        ensure_schema()
        seed_demo_data()
    except Exception as e:
        print(f"[CAVA] PostgreSQL connection failed ({e}). Continuing in standalone mode...")

    if CLOUD_DEMO_MODE:
        print("[CAVA] CLOUD_DEMO_MODE=true — skipping ML/camera pipeline (serving API + DB).")
    else:
        from core.pipeline import Pipeline
        from engine.scene_model import SceneModel

        # Smart auto-detect: check USB phone → WiFi cam → saved DB source → laptop
        db_config = _source_from_db()
        source, detected_via = _auto_detect_source(db_config)
        camera_id = _get_default_camera_id()
        confidence = float(os.getenv("YOLO_CONFIDENCE", "0.5"))

        print(f"[CAVA] Starting pipeline. Source={source} (via {detected_via}), Confidence={confidence}, CameraID={camera_id}")

        scene_model = SceneModel()

        pipeline = Pipeline(
            source=source,
            confidence=confidence,
            scene_model=scene_model,
            db_service=db_service,
            camera_id=camera_id,
        )
        pipeline.start()

    yield

    if pipeline:
        print("[CAVA] Shutting down pipeline...")
        pipeline.stop()

# ---------- App ----------
app = FastAPI(
    title="CAVA API",
    description="Context-Aware Vision AI — Real-time detection and scene understanding",
    version="0.1.0",
    lifespan=lifespan,
)

cors_origins_raw = os.getenv("CORS_ORIGINS", "http://localhost:5173,http://127.0.0.1:5173,http://localhost:3000")
allowed_origins = [origin.strip() for origin in cors_origins_raw.split(",") if origin.strip()]

app.add_middleware(
    CORSMiddleware,
    allow_origins=allowed_origins,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

@app.get("/health")
async def health():
    return {
        "status": "ok",
        "service": "CAVA API",
        "pipeline_running": pipeline.running if pipeline else False,
        "cloud_demo_mode": CLOUD_DEMO_MODE,
    }

# ---------- Routers ----------
from api import live, detection_routes, stream, settings, camera_mode
app.include_router(live.router)
app.include_router(detection_routes.router)
app.include_router(stream.router)
app.include_router(settings.router)
app.include_router(camera_mode.router)

# ---------- System Control Endpoints ----------
@app.get("/api/system/status")
def get_system_status():
    return {
        "running": pipeline.running if pipeline else False,
        "cloud_demo_mode": CLOUD_DEMO_MODE,
    }

@app.post("/api/system/start")
def start_system():
    """
    Bug fix: always re-read the camera source before starting.
    Safely guarded against None pipeline.
    """
    if pipeline:
        if not pipeline.running:
            config = _source_from_db()
            pipeline.source = config.get("source", "0") if config else "0"
            pipeline.start()
        return {"running": True, "source": str(pipeline.source)}
    return {"running": False, "source": "0"}

@app.post("/api/system/stop")
def stop_system():
    if pipeline and pipeline.running:
        pipeline.stop()
    return {"running": False}
