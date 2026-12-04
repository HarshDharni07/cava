"""
CAVA — Settings API
GET  /api/settings         → read all runtime settings
PATCH /api/settings        → patch one or more keys
POST  /api/settings/reset  → restore factory defaults
"""

from typing import Optional
from fastapi import APIRouter
from pydantic import BaseModel, Field

from core.settings import get_settings, update_settings, reset_settings

router = APIRouter(prefix="/api")


class SettingsUpdate(BaseModel):
    # Detection
    detection_enabled:       Optional[bool]  = None
    enable_person:           Optional[bool]  = None
    enable_laptop:           Optional[bool]  = None
    enable_phone:            Optional[bool]  = None
    enable_book:             Optional[bool]  = None
    enable_chair:            Optional[bool]  = None
    scene_analysis_enabled:  Optional[bool]  = None
    confidence_threshold:    Optional[float] = Field(None, ge=0.1, le=0.95)

    # Performance
    ai_frame_skip:           Optional[int]   = Field(None, ge=1, le=30)
    scene_frame_skip:        Optional[int]   = Field(None, ge=10, le=300)
    jpeg_quality:            Optional[int]   = Field(None, ge=10, le=95)
    low_latency_mode:        Optional[bool]  = None
    background_db_writes:    Optional[bool]  = None

    # Display
    show_bboxes:             Optional[bool]  = None
    show_confidence:         Optional[bool]  = None
    show_track_ids:          Optional[bool]  = None
    show_fps_overlay:        Optional[bool]  = None
    high_contrast_overlay:   Optional[bool]  = None

    # Advanced
    ghost_person_filter:             Optional[bool]  = None
    nms_dedup:                       Optional[bool]  = None
    workspace_grace_period:          Optional[float] = Field(None, ge=0.0, le=30.0)
    scene_buffer_smoothing:          Optional[bool]  = None
    interaction_buffer_smoothing:    Optional[bool]  = None

    # Alerts
    alert_cooldown_minutes:   Optional[int]  = Field(None, ge=1, le=60)
    email_notifications:      Optional[bool] = None
    sms_alerts:               Optional[bool] = None
    desktop_notifications:    Optional[bool] = None
    sound_alerts:             Optional[bool] = None

    # System
    auto_restart_pipeline:    Optional[bool] = None
    multi_threading:          Optional[bool] = None
    automatic_updates:        Optional[bool] = None

    # Storage
    auto_delete_old_records:  Optional[bool] = None
    compress_archived_frames: Optional[bool] = None
    keep_alert_history:       Optional[bool] = None
    weekly_csv_export:        Optional[bool] = None

    # Security
    require_authentication:   Optional[bool] = None
    api_key_protection:       Optional[bool] = None
    audit_logging:            Optional[bool] = None
    encrypt_stored_data:      Optional[bool] = None


@router.get("/settings")
def read_settings():
    """Return all current runtime settings."""
    return get_settings()


@router.patch("/settings")
def patch_settings(payload: SettingsUpdate):
    """Apply a partial settings update. Takes effect in the pipeline immediately."""
    data = payload.model_dump(exclude_none=True)
    return update_settings(data)


@router.post("/settings/reset")
def reset_to_defaults():
    """Restore all settings to their compiled-in defaults."""
    return reset_settings()


@router.get("/settings/export-data")
def export_raw_data(days: int = 30):
    """Export raw system data (detections, scenes, alerts) from the database."""
    from sqlalchemy import text
    from db.connection import engine
    
    try:
        with engine.connect() as conn:
            detections = conn.execute(text(f"SELECT id, camera_id, object_type as label, confidence, frame_time FROM detections WHERE frame_time >= NOW() - INTERVAL '{days} days' ORDER BY frame_time DESC LIMIT 2000")).mappings().all()
            scenes = conn.execute(text(f"SELECT id, camera_id, label, confidence, detected_at as timestamp FROM scenes WHERE detected_at >= NOW() - INTERVAL '{days} days' ORDER BY detected_at DESC LIMIT 2000")).mappings().all()
            alerts = conn.execute(text(f"SELECT id, type, message, detected_at as timestamp, status FROM alerts WHERE detected_at >= NOW() - INTERVAL '{days} days' ORDER BY detected_at DESC LIMIT 500")).mappings().all()
            
        return {
            "detections": [dict(r) for r in detections],
            "scenes": [dict(r) for r in scenes],
            "alerts": [dict(r) for r in alerts]
        }
    except Exception as e:
        print(f"[Settings] Raw data export DB error: {e}")
        return {
            "detections": [],
            "scenes": [],
            "alerts": []
        }
