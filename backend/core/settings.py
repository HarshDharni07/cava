"""
CAVA — Runtime Settings
In-memory key-value store shared between the API and the pipeline.
All keys are typed; the pipeline reads them on every iteration so
changes made through PATCH /api/settings take effect instantly.
"""

import os
from copy import deepcopy
from typing import Dict, Any


def _bool(name: str, default: str = "false") -> bool:
    return os.getenv(name, default).strip().lower() in {"1", "true", "yes", "on"}


def _float(name: str, default: str = "0.5") -> float:
    try:
        return float(os.getenv(name, default))
    except ValueError:
        return float(default)


def _int(name: str, default: str = "6") -> int:
    try:
        return int(os.getenv(name, default))
    except ValueError:
        return int(default)


# ── Master defaults ────────────────────────────────────────────────────────────
_DEFAULTS: Dict[str, Any] = {

    # ── Detection engine (pipeline reads these every AI frame) ────────────────
    "detection_enabled":      True,
    "enable_person":          True,
    "enable_laptop":          True,
    "enable_phone":           True,
    "enable_book":            True,
    "enable_chair":           True,
    "scene_analysis_enabled": _bool("SCENE_ANALYSIS_ENABLED", "true"),
    "confidence_threshold":   _float("YOLO_CONFIDENCE", "0.5"),

    # ── Performance (pipeline constants → now live-settable) ─────────────────
    "ai_frame_skip":          _int("YOLO_FRAME_SKIP", "6"),    # YOLO every N frames
    "scene_frame_skip":       _int("SCENE_FRAME_SKIP", "60"),  # ResNet every N frames
    "jpeg_quality":           _int("JPEG_QUALITY", "55"),       # 1-95
    "low_latency_mode":       _bool("LOW_LATENCY_MODE", "false"),
    "background_db_writes":   True,   # async 3-second DB write throttle

    # ── Display (stream overlay — pipeline reads these) ───────────────────────
    "show_bboxes":            True,
    "show_confidence":        True,
    "show_track_ids":         True,
    "show_fps_overlay":       True,
    "high_contrast_overlay":  False,

    # ── Advanced pipeline behaviour ───────────────────────────────────────────
    "ghost_person_filter":        True,
    "nms_dedup":                  True,
    "workspace_grace_period":     4.0,   # seconds
    "scene_buffer_smoothing":     True,
    "interaction_buffer_smoothing": True,

    # ── Alerts ────────────────────────────────────────────────────────────────
    "alert_cooldown_minutes":     10,
    "email_notifications":        False,
    "sms_alerts":                 False,
    "desktop_notifications":      True,
    "sound_alerts":               True,

    # ── System ────────────────────────────────────────────────────────────────
    "auto_restart_pipeline":  True,
    "multi_threading":        True,
    "automatic_updates":      False,

    # ── Storage ───────────────────────────────────────────────────────────────
    "auto_delete_old_records":  True,
    "compress_archived_frames": True,
    "keep_alert_history":       True,
    "weekly_csv_export":        False,

    # ── Security ──────────────────────────────────────────────────────────────
    "require_authentication":  False,
    "api_key_protection":      False,
    "audit_logging":           True,
    "encrypt_stored_data":     False,
}

# Live mutable copy
_settings: Dict[str, Any] = deepcopy(_DEFAULTS)


def get_settings() -> Dict[str, Any]:
    return dict(_settings)


def update_settings(patch: Dict[str, Any]) -> Dict[str, Any]:
    """Apply a partial patch. Unknown keys are silently ignored."""
    for key, value in patch.items():
        if key in _settings:
            _settings[key] = value
    return dict(_settings)


def reset_settings() -> Dict[str, Any]:
    """Restore all settings to their compiled-in defaults."""
    global _settings
    _settings = deepcopy(_DEFAULTS)
    return dict(_settings)
