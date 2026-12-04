"""
CAVA — Shared State
A neutral module with no upstream imports, used to share data between
the pipeline thread and the API layer without circular imports.
"""

import threading

# Latest JPEG frame (bytes) — written by pipeline, read by stream endpoint
_latest_jpeg: bytes = b""
_jpeg_lock = threading.Lock()
_jpeg_revision: int = 0   # incremented every time a NEW frame is stored


def set_latest_jpeg(jpeg_bytes: bytes):
    global _latest_jpeg, _jpeg_revision
    with _jpeg_lock:
        _latest_jpeg = jpeg_bytes
        _jpeg_revision += 1


def get_latest_jpeg() -> bytes:
    with _jpeg_lock:
        return _latest_jpeg


def get_jpeg_with_revision() -> tuple[bytes, int]:
    """Return (jpeg_bytes, revision). Callers can skip sending if revision unchanged."""
    with _jpeg_lock:
        return _latest_jpeg, _jpeg_revision


# Latest processed frame telemetry (JSON-serializable dict)
_latest_frame_data: dict = {}
_frame_lock = threading.Lock()


def get_latest_frame_data() -> dict:
    """Thread-safe read of the latest processed frame data."""
    with _frame_lock:
        return dict(_latest_frame_data)


def set_latest_frame_data(data: dict):
    """Thread-safe write of frame data."""
    global _latest_frame_data
    with _frame_lock:
        _latest_frame_data = data
