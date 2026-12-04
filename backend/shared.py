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
