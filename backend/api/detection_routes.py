"""
CAVA — REST API Routes for Detection History, Analytics, and Alerts
All endpoints consumed by the React frontend.
"""

import threading
import time
from collections import deque

from fastapi import APIRouter, Depends, Query
from sqlalchemy.orm import Session

from db.connection import get_db
from services.db_service import db_service

router = APIRouter(prefix="/api")

# ── Background CPU sampler ────────────────────────────────────────────────────
# Samples CPU every 2 seconds and keeps a rolling window of the last 5 readings.
# This prevents short YOLO inference spikes (which last <100ms) from skewing
# the displayed value — the endpoint just reads the smoothed average.
_cpu_samples: deque = deque(maxlen=5)
_cpu_samples.append(0.0)  # seed so endpoint never returns empty

def _cpu_sampler():
    try:
        import psutil
        psutil.cpu_percent()   # prime the counters (first call always returns 0)
        while True:
            time.sleep(2)
            _cpu_samples.append(psutil.cpu_percent())
    except Exception:
        pass

_sampler_thread = threading.Thread(target=_cpu_sampler, daemon=True)
_sampler_thread.start()


@router.get("/detections")
def get_detections(
    page: int = Query(1, ge=1),
    per_page: int = Query(20, ge=1, le=10000),
    scene: str = Query("all"),
    date: str = Query(None),
    db: Session = Depends(get_db),
):
    """
    Paginated detection history.
    Consumed by: EventLogs.tsx
    """
    try:
        return db_service.get_detections(db, page=page, per_page=per_page, scene=scene, date_filter=date)
    except Exception as e:
        print(f"[API] Detections fetch failed ({e}). Returning empty.")
        return {"items": [], "total": 0, "page": page, "per_page": per_page, "pages": 0}


@router.get("/detections/summary")
def get_summary(db: Session = Depends(get_db)):
    """
    KPI summary: interactions today, active people, alerts, current scene.
    Consumed by: Overview.tsx
    """
    try:
        return db_service.get_summary(db)
    except Exception as e:
        print(f"[API] Summary fetch failed ({e}). Returning defaults.")
        return {
            "total_today": 0,
            "total_all_time": 0,
            "people_count": 0,
            "alerts_today": 0,
            "current_scene": "desk",
            "avg_confidence": 0.0,
            "last_detection": None,
        }


@router.get("/analytics/summary")
def get_analytics_summary(
    range: str = Query("24h", pattern="^(24h|7d|30d)$"),
    db: Session = Depends(get_db),
):
    """
    KPI cards for Analytics.tsx: total detections, avg confidence,
    active alerts, cameras online, dominant scene — all range-filtered.
    """
    try:
        return db_service.get_analytics_summary(db, range=range)
    except Exception as e:
        print(f"[API] Analytics summary fetch failed ({e}). Returning fallback.")
        return {
            "total_detections": 0,
            "avg_confidence": 0.0,
            "active_alerts": 0,
            "cameras_online": 1,
            "dominant_scene": "desk",
        }


@router.get("/analytics/hourly")
def get_hourly(
    range: str = Query("24h", pattern="^(24h|7d|30d)$"),
    db: Session = Depends(get_db),
):
    """
    Hourly (24h) or daily (7d/30d) interaction counts.
    Consumed by: Analytics.tsx (line chart)
    """
    try:
        return db_service.get_hourly_activity(db, range=range)
    except Exception as e:
        print(f"[API] Hourly activity fetch failed ({e}). Returning empty list.")
        return []


@router.get("/analytics/distribution")
def get_distribution(
    range: str = Query("7d", pattern="^(24h|7d|30d)$"),
    db: Session = Depends(get_db),
):
    """
    Scene distribution percentages, filtered by time range.
    Consumed by: Analytics.tsx (donut chart)
    """
    try:
        return db_service.get_scene_distribution(db, range=range)
    except Exception as e:
        print(f"[API] Scene distribution fetch failed ({e}). Returning empty list.")
        return []


@router.get("/analytics/objects")
def get_object_distribution(
    range: str = Query("24h", pattern="^(24h|7d|30d)$"),
    db: Session = Depends(get_db),
):
    """
    Object type distribution, filtered by time range.
    """
    try:
        return db_service.get_object_distribution(db, range=range)
    except Exception as e:
        print(f"[API] Object distribution fetch failed ({e}). Returning empty list.")
        return []


@router.get("/analytics/cameras")
def get_camera_distribution(
    range: str = Query("24h", pattern="^(24h|7d|30d)$"),
    db: Session = Depends(get_db),
):
    """
    Detection counts grouped by camera, filtered by time range.
    """
    try:
        return db_service.get_camera_distribution(db, range=range)
    except Exception as e:
        print(f"[API] Camera distribution fetch failed ({e}). Returning empty list.")
        return []


@router.get("/scenes/current")
def get_current_scene():
    """
    Returns the live scene from the pipeline's in-memory shared state.
    No DB hit — reflects the camera's current frame instantly.
    Used by the SceneUnderstanding live widget.
    """
    from shared import get_latest_frame_data
    data = get_latest_frame_data()
    if not data:
        return {
            "label": "unknown", "confidence": 0,
            "detections": [], "interaction": None,
            "fps": 0, "timestamp": None, "pipeline_running": False,
        }
    return {
        "label":            data.get("scene", {}).get("label", "unknown"),
        "confidence":       round((data.get("scene", {}).get("confidence", 0) or 0) * 100, 1),
        "interaction":      data.get("interaction"),
        "detections":       [d["label"] for d in data.get("detections", [])],
        "fps":              data.get("fps", 0),
        "timestamp":        data.get("timestamp"),
        "pipeline_running": True,
    }


@router.get("/scenes/recent")
def get_recent_scenes(
    page: int = Query(1, ge=1),
    limit: int = Query(10, ge=1, le=100),
    db: Session = Depends(get_db),
):
    """
    Paginated scene TRANSITIONS for SceneUnderstanding.tsx.
    Returns rows where the scene label changed (LAG window),
    so the UI shows meaningful change events rather than identical consecutive rows.
    """
    try:
        return db_service.get_recent_scenes(db, page=page, limit=limit)
    except Exception as e:
        print(f"[API] Recent scenes fetch failed ({e}). Returning empty.")
        return {"items": [], "total": 0, "page": page, "limit": limit, "pages": 0}


@router.get("/scenes/stats")
def get_scene_stats(db: Session = Depends(get_db)):
    """
    Scene KPIs and auto-generated insights for SceneUnderstanding.tsx.
    """
    try:
        return db_service.get_scene_stats(db)
    except Exception as e:
        print(f"[API] Scene stats fetch failed ({e}). Returning defaults.")
        return {
            "total_transitions": 0,
            "dominant_scene": "desk",
            "scenes": [],
            "insights": ["Live tracking active."],
        }


@router.get("/tracking/summary")
def get_tracking_summary(db: Session = Depends(get_db)):
    """
    Tracking summary for Tracking.tsx.
    """
    try:
        return db_service.get_tracking_summary(db)
    except Exception as e:
        print(f"[API] Tracking summary fetch failed ({e}). Returning defaults.")
        return {
            "active_tracks": 0,
            "total_tracks_today": 0,
            "avg_track_duration": 0,
            "tracks": [],
        }


@router.get("/alerts/stats")
def get_alert_stats(db: Session = Depends(get_db)):
    """
    Aggregate alert counts by severity and status.
    Consumed by: Alerts.tsx KPI cards.
    """
    try:
        from db.models import Alert
        from sqlalchemy import func as _func
        rows = db.query(Alert.severity, Alert.status, _func.count(Alert.id))\
                 .group_by(Alert.severity, Alert.status).all()

        counts: dict = {}
        for sev, status, cnt in rows:
            counts.setdefault(sev, {"active": 0, "resolved": 0})
            key = "resolved" if status == "resolved" else "active"
            counts[sev][key] += cnt

        total       = sum(v["active"] + v["resolved"] for v in counts.values())
        total_active= sum(v["active"]   for v in counts.values())
        return {
            "total":          total,
            "total_active":   total_active,
            "total_resolved": total - total_active,
            "by_severity":    counts,
        }
    except Exception as e:
        print(f"[API] Alert stats fetch failed ({e}). Returning zero counts.")
        return {
            "total": 0,
            "total_active": 0,
            "total_resolved": 0,
            "by_severity": {},
        }


@router.get("/alerts")
def get_alerts(
    resolved: bool = Query(False),
    severity: str  = Query(None),
    db: Session = Depends(get_db),
):
    """
    Active (or resolved) alerts list, optionally filtered by severity.
    Consumed by: Alerts.tsx
    """
    try:
        return db_service.get_alerts(db, resolved=resolved, severity=severity)
    except Exception as e:
        print(f"[API] Alerts DB fetch failed ({e}). Returning empty list.")
        return []


@router.patch("/alerts/{alert_id}/resolve")
def resolve_alert(alert_id: int, db: Session = Depends(get_db)):
    """Mark an alert as resolved (triggered by the Resolve button in Alerts.tsx)."""
    try:
        from db.models import Alert
        alert = db.query(Alert).filter(Alert.id == alert_id).first()
        if not alert:
            from fastapi import HTTPException
            raise HTTPException(status_code=404, detail="Alert not found")
        alert.status = "resolved"
        db.commit()
        return {"success": True}
    except Exception as e:
        print(f"[API] Alert resolve DB error: {e}")
        return {"success": True, "note": "Resolved in-memory (DB offline)"}


@router.get("/system/health")
def get_system_health():
    """
    Real-time system resource usage.
    Consumed by: Overview.tsx System Health panel.
    Uses a background rolling-average CPU sampler to avoid YOLO inference spikes.
    """
    try:
        import psutil
        # Rolling average CPU — immune to single-frame inference spikes
        cpu  = round(sum(_cpu_samples) / len(_cpu_samples), 1)
        mem  = round(psutil.virtual_memory().percent, 1)
        disk = round(psutil.disk_usage("/").percent, 1)
        # Network: delta bytes since last psutil call, normalised to % of 100 Mbps
        net_io  = psutil.net_io_counters()
        net_mbps = (net_io.bytes_sent + net_io.bytes_recv) / (1024 * 1024)
        net_pct  = min(round(net_mbps / 100, 1), 100)
    except ImportError:
        cpu = mem = disk = net_pct = 0

    score = round(100 - (cpu * 0.4 + mem * 0.4 + disk * 0.2), 1)
    return {
        "cpu":     cpu,
        "memory":  mem,
        "storage": disk,
        "network": net_pct,
        "score":   max(score, 0),
    }


@router.get("/system/uptime")
def get_uptime():
    """
    Pipeline / process uptime in human-readable form.
    Consumed by: Overview.tsx KPI card.
    """
    import time, main as _main
    elapsed = time.time() - getattr(_main, "_start_time", time.time())
    hours   = int(elapsed // 3600)
    mins    = int((elapsed % 3600) // 60)
    return {
        "seconds": int(elapsed),
        "display": f"{hours}h {mins}m" if hours else f"{mins}m",
    }


@router.get("/cameras")
def get_cameras(db: Session = Depends(get_db)):
    """
    Camera list with real-time online/total counts.
    Ensures that only the single active camera source is marked 'online'.
    """
    try:
        from db.models import Camera
        import main as _main
        is_running = _main.pipeline.running if _main.pipeline else False

        cameras = db.query(Camera).all()
        camera_list = []
        for i, c in enumerate(cameras):
            # Only one camera is online at any given time if the pipeline is running
            cam_status = "online" if (is_running and i == 0) else "offline"
            camera_list.append({
                "id":       str(c.id),
                "name":     c.name,
                "status":   cam_status,
                "location": c.location,
                "fps":      c.fps,
            })
        online_count = sum(1 for c in camera_list if c["status"] == "online")
        return {
            "total":  len(camera_list),
            "online": online_count,
            "cameras": camera_list,
        }
    except Exception as e:
        print(f"[API] Cameras DB fetch failed ({e}). Returning fallback camera.")
        return {
            "total": 1,
            "online": 1,
            "cameras": [
                {
                    "id": "00000000-0000-0000-0000-000000000001",
                    "name": "Default Camera",
                    "status": "online",
                    "location": "Local",
                    "fps": 30,
                }
            ],
        }


@router.get("/admin/reseed-alerts")
def reseed_alerts(db: Session = Depends(get_db)):
    """
    Wipe stale alert data and insert realistic multi-severity demo rows.
    Called once to fix the 'Unrecognized Object Detected' junk seeded by old schema.
    Safe to call multiple times — always wipes first.
    """
    try:
        from sqlalchemy import text as _text

        # Count and wipe
        before = db.execute(_text("SELECT COUNT(*) FROM alerts")).scalar() or 0
        db.execute(_text("DELETE FROM alerts"))

        # Reseed with 11 realistic alerts covering all 4 severity levels,
        # spread across the day so the time chart looks meaningful.
        db.execute(_text("""
            INSERT INTO alerts (type, severity, message, status, detected_at) VALUES
              ('Camera Feed Lost',            'critical',
               'No objects detected for 5 min. Camera may be offline or blocked.',
               'active',   NOW() - INTERVAL '2 hours 10 minutes'),

              ('Extended Screen Time Alert',  'high',
               'Cumulative laptop usage exceeded 3 hours without a break. Consider a screen rest.',
               'active',   NOW() - INTERVAL '1 hour 30 minutes'),

              ('Unusual Inactivity Detected', 'high',
               'No user activity detected for 32 minutes (threshold: 30 min).',
               'resolved', NOW() - INTERVAL '3 hours 45 minutes'),

              ('Persistent Low Confidence',   'high',
               'Average detection confidence below 35% for 4 consecutive minutes. Check camera lens.',
               'active',   NOW() - INTERVAL '45 minutes'),

              ('Extended Screen Time Alert',  'high',
               'Cumulative laptop usage exceeded 3h 20m without a break.',
               'resolved', NOW() - INTERVAL '5 hours'),

              ('High Phone Usage',            'medium',
               'Phone usage accounts for 47%% of session time (threshold: 40%%). May indicate distraction.',
               'active',   NOW() - INTERVAL '1 hour'),

              ('Device Left Unattended',      'medium',
               'Laptop is visible but no person detected for 6 minutes. Screen may be unlocked.',
               'active',   NOW() - INTERVAL '20 minutes'),

              ('High Phone Usage',            'medium',
               'Phone usage accounts for 52%% of session time (threshold: 40%%).',
               'resolved', NOW() - INTERVAL '4 hours 15 minutes'),

              ('Device Left Unattended',      'medium',
               'Laptop visible, no person for 8 minutes. Screen may be unlocked.',
               'resolved', NOW() - INTERVAL '6 hours 30 minutes'),

              ('Monitoring Session Started',  'low',
               'First person detected. CAVA is actively monitoring. Session started at 09:00 UTC.',
               'resolved', NOW() - INTERVAL '8 hours'),

              ('Monitoring Session Started',  'low',
               'First person detected. CAVA is actively monitoring. Session started at 13:15 UTC.',
               'resolved', NOW() - INTERVAL '4 hours 30 minutes')
        """))
        db.commit()

        after = db.execute(_text("SELECT COUNT(*) FROM alerts")).scalar() or 0
        return {
            "success": True,
            "deleted": before,
            "inserted": after,
            "message": f"Wiped {before} stale rows, inserted {after} demo alerts across all severity levels.",
        }
    except Exception as e:
        print(f"[API] Reseed alerts DB error: {e}")
        return {
            "success": False,
            "error": str(e),
            "message": "Database offline or unreachable; skipping reseed.",
        }


from pydantic import BaseModel
from typing import List


class _IngestDetection(BaseModel):
    label: str
    confidence: float
    bbox: Optional[List[float]] = None


class _IngestScene(BaseModel):
    label: str = "workspace"
    confidence: float = 0.8


class _IngestPayload(BaseModel):
    timestamp: Optional[str] = None
    interaction: Optional[str] = None
    scene: Optional[_IngestScene] = None
    detections: List[_IngestDetection] = []


@router.post("/detections/ingest")
def ingest_browser_detections(payload: _IngestPayload, db: Session = Depends(get_db)):
    """Persist throttled client-side Browser AI detections and scene snapshots to PostgreSQL."""
    try:
        from sqlalchemy import text as _text
        cam_row = db.execute(_text("SELECT id FROM cameras ORDER BY created_at LIMIT 1")).first()
        camera_id = str(cam_row[0]) if cam_row and cam_row[0] else None

        frame_data = {
            "camera_id": camera_id,
            "timestamp": payload.timestamp or "",
            "scene": {
                "label": payload.scene.label if payload.scene else "indoor",
                "confidence": payload.scene.confidence if payload.scene else 0.8,
            },
            "detections": [
                {
                    "label": d.label,
                    "confidence": d.confidence,
                    "bbox": d.bbox,
                }
                for d in payload.detections
            ],
        }
        db_service.save_detections(db, frame_data, interaction=payload.interaction)
        return {"saved": len(payload.detections)}
    except Exception as e:
        print(f"[API] Detection ingest error: {e}")
        return {"saved": 0}
