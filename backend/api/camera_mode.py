"""
CAVA — Camera Mode API
Handles switching between USB (DroidCam via ADB) and WiFi / Laptop camera modes.

Camera settings are now stored in the `camera_config` DB table, NOT in .env.
Changing the mode immediately hot-swaps the running pipeline — no manual restart needed.
"""

import os
import subprocess
import time
from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel
from sqlalchemy.orm import Session
from sqlalchemy import text
from typing import Optional

from db.connection import get_db
from db.models import CameraConfig

router = APIRouter(prefix="/api/camera")

DROIDCAM_PORT = int(os.getenv("DROIDCAM_PORT", "4747"))


# ── DB helpers ────────────────────────────────────────────────────────────────

def _get_config(db: Session) -> CameraConfig:
    """Return the single camera config row (creates a default if missing, with in-memory fallback)."""
    try:
        cfg = db.query(CameraConfig).first()
        if cfg is None:
            cfg = CameraConfig(source="0", mode="laptop", zone_type="desk", yolo_confidence=0.40)
            db.add(cfg)
            db.commit()
            db.refresh(cfg)
        return cfg
    except Exception as e:
        print(f"[CameraMode] Warning: DB camera_config read failed ({e}). Using in-memory defaults.")
        return CameraConfig(id=1, source=os.getenv("CAMERA_SOURCE", "0"), mode="laptop", zone_type="desk", yolo_confidence=0.40)


def _save_config(db: Session, source: str, mode: str,
                 wifi_ip: Optional[str] = None,
                 zone_type: Optional[str] = None,
                 yolo_confidence: Optional[float] = None) -> Optional[CameraConfig]:
    """Upsert the camera config row with safe fallback if DB is unreachable."""
    try:
        cfg = _get_config(db)
        cfg.source = source
        cfg.mode   = mode
        if wifi_ip is not None:
            cfg.wifi_ip = wifi_ip
        if zone_type is not None:
            cfg.zone_type = zone_type
        if yolo_confidence is not None:
            cfg.yolo_confidence = yolo_confidence
        db.execute(text("UPDATE camera_config SET updated_at = NOW() WHERE id = :id"), {"id": cfg.id})
        db.commit()
        db.refresh(cfg)
        return cfg
    except Exception as e:
        print(f"[CameraMode] Warning: DB camera_config save failed ({e}). Proceeding in-memory.")
        return None


# ── Pipeline hot-swap ─────────────────────────────────────────────────────────

def _restart_pipeline(new_source: str):
    """
    Stop the running pipeline and restart it with a new source immediately.
    Bug Fix: previously the pipeline was NEVER restarted after a mode change,
    so the camera switch only took effect after a full server restart.
    """
    try:
        import main as _main   # lazy import — avoids circular dependency

        parsed = int(new_source) if str(new_source).isdigit() else new_source

        if _main.pipeline:
            _main.pipeline.stop()
            time.sleep(0.5)   # let OpenCV fully release the device fd
            _main.pipeline.source = parsed
            _main.pipeline.start()
            print(f"[CameraMode] ✓ Pipeline hot-swapped → source: {parsed}")
        else:
            print("[CameraMode] Pipeline not initialised yet — source will be used on next start.")
    except Exception as e:
        print(f"[CameraMode] Hot-swap error (source saved to DB; restart manually if needed): {e}")


# ── ADB helpers ───────────────────────────────────────────────────────────────

def _run_adb_setup() -> dict:
    """Forward the DroidCam port over USB via ADB."""
    steps = []
    try:
        result = subprocess.run(["adb", "devices"], capture_output=True, text=True, timeout=5)
        lines   = [l.strip() for l in result.stdout.splitlines() if l.strip() and "List of" not in l]
        devices = [l for l in lines if "\t" in l]

        if not devices:
            return {"success": False, "status": "no_device",
                    "message": "No Android device detected. Plug in your phone via USB.", "steps": steps}

        unauthorized = [d for d in devices if "unauthorized" in d]
        authorized   = [d for d in devices if "device" in d and "unauthorized" not in d]

        if unauthorized and not authorized:
            return {
                "success": False, "status": "unauthorized",
                "message": "Phone found but not authorized. Check for 'Allow USB Debugging' prompt on your phone screen.",
                "steps": steps,
                "device": unauthorized[0].split("\t")[0],
            }

        steps.append(f"Authorized device: {authorized[0].split(chr(9))[0]}")

    except FileNotFoundError:
        return {"success": False, "status": "adb_missing",
                "message": "ADB is not installed or not found in PATH. Install Android Platform Tools or use Laptop Webcam / Wi-Fi mode.", "steps": steps}
    except subprocess.TimeoutExpired:
        return {"success": False, "status": "timeout",
                "message": "ADB timed out. Try unplugging and replugging your phone.", "steps": steps}

    try:
        fwd = subprocess.run(
            ["adb", "forward", f"tcp:{DROIDCAM_PORT}", f"tcp:{DROIDCAM_PORT}"],
            capture_output=True, text=True, timeout=5
        )
        if fwd.returncode == 0:
            steps.append(f"Port {DROIDCAM_PORT} forwarded successfully.")
            return {"success": True, "status": "connected",
                    "message": f"USB forwarding active on port {DROIDCAM_PORT}. Keep DroidCam open on your phone.",
                    "steps": steps}
        else:
            return {"success": False, "status": "forward_failed",
                    "message": f"Port forward failed: {fwd.stderr.strip()}", "steps": steps}
    except subprocess.TimeoutExpired:
        return {"success": False, "status": "timeout",
                "message": "Port forwarding timed out.", "steps": steps}


def _check_wifi_reachable(ip: str) -> bool:
    try:
        import platform
        cmd = ["ping", "-n", "1", "-w", "1000", ip] if platform.system() == "Windows" else ["ping", "-c", "1", "-W", "1", ip]
        r = subprocess.run(cmd, capture_output=True, timeout=3)
        return r.returncode == 0
    except Exception:
        return False


# ── Models ────────────────────────────────────────────────────────────────────

class CameraModeSwitch(BaseModel):
    mode:             str                  # "usb" | "wifi" | "laptop"
    wifi_ip:          Optional[str] = None
    zone_type:        Optional[str] = None
    yolo_confidence:  Optional[float] = None


# ── Routes ────────────────────────────────────────────────────────────────────

@router.get("/mode")
def get_camera_mode(db: Session = Depends(get_db)):
    """Return the current camera mode from the DB."""
    cfg = _get_config(db)
    return {
        "mode":             cfg.mode,
        "source":           cfg.source,
        "wifi_ip":          cfg.wifi_ip,
        "zone_type":        cfg.zone_type,
        "yolo_confidence":  cfg.yolo_confidence,
        "updated_at":       cfg.updated_at.isoformat() if cfg.updated_at else None,
    }


@router.post("/mode")
def set_camera_mode(payload: CameraModeSwitch, db: Session = Depends(get_db)):
    """
    Switch camera mode. Saves to DB and immediately hot-swaps the live pipeline.

    Bug fixes applied:
    - Previously only wrote to .env; pipeline never restarted → now hot-swaps in-process.
    - start_system() used to re-use old self.source → now reads from DB every time.
    """
    mode = payload.mode.lower()

    if mode == "usb":
        adb_result = _run_adb_setup()
        if not adb_result["success"]:
            raise HTTPException(status_code=400, detail=adb_result)
        source = f"http://localhost:{DROIDCAM_PORT}/video"
        _save_config(db, source=source, mode="usb",
                     zone_type=payload.zone_type,
                     yolo_confidence=payload.yolo_confidence)
        _restart_pipeline(source)
        return {**adb_result, "source": source, "mode": "usb", "restarted": True}

    elif mode == "wifi":
        ip = (payload.wifi_ip or "").strip()
        if not ip:
            raise HTTPException(status_code=422, detail="wifi_ip is required for WiFi mode")
        reachable = _check_wifi_reachable(ip)
        source = f"http://{ip}:{DROIDCAM_PORT}/video"
        _save_config(db, source=source, mode="wifi", wifi_ip=ip,
                     zone_type=payload.zone_type,
                     yolo_confidence=payload.yolo_confidence)
        _restart_pipeline(source)
        return {
            "success": True,
            "status":  "connected" if reachable else "unreachable",
            "message": f"Wi-Fi source set to {source}" + ("" if reachable else " — IP not reachable yet. Is DroidCam open?"),
            "source":  source, "mode": "wifi", "restarted": True,
        }

    elif mode == "laptop":
        source = "0"
        _save_config(db, source=source, mode="laptop",
                     zone_type=payload.zone_type,
                     yolo_confidence=payload.yolo_confidence)
        _restart_pipeline(source)
        return {"success": True, "status": "connected",
                "message": "Switched to laptop webcam.", "source": source, "mode": "laptop", "restarted": True}

    else:
        raise HTTPException(status_code=422, detail=f"Unknown mode '{mode}'. Use: usb | wifi | laptop")


@router.get("/adb/status")
def get_adb_status():
    """Check ADB + USB device status without making changes."""
    try:
        result  = subprocess.run(["adb", "devices"], capture_output=True, text=True, timeout=5)
        lines   = [l.strip() for l in result.stdout.splitlines() if l.strip() and "List of" not in l]
        devices = [l for l in lines if "\t" in l]

        if not devices:
            return {"status": "no_device", "message": "No device connected."}

        unauthorized = [d for d in devices if "unauthorized" in d]
        authorized   = [d for d in devices if "device" in d and "unauthorized" not in d]

        if authorized:
            fwd = subprocess.run(["adb", "forward", "--list"], capture_output=True, text=True, timeout=3)
            forwarded = f"tcp:{DROIDCAM_PORT}" in fwd.stdout
            return {
                "status":        "authorized",
                "device":        authorized[0].split("\t")[0],
                "port_forwarded": forwarded,
                "message":       f"Device ready. Port {DROIDCAM_PORT} {'already forwarded' if forwarded else 'not yet forwarded'}.",
            }

        return {
            "status":  "unauthorized",
            "device":  unauthorized[0].split("\t")[0] if unauthorized else None,
            "message": "Device unauthorized — check phone for 'Allow USB Debugging' prompt.",
        }

    except FileNotFoundError:
        return {"status": "adb_missing", "message": "ADB is not installed or not in PATH."}
    except subprocess.TimeoutExpired:
        return {"status": "timeout", "message": "ADB check timed out."}
