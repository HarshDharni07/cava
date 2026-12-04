"""
CAVA — MJPEG Video Stream Endpoint
Streams the actual camera frames as an MJPEG stream so the browser
can display the live video feed via a simple <img> tag.

Fix: only yields a frame when the pipeline has produced a NEW jpeg
(tracked via revision counter), avoiding redundant same-frame transmissions
when the pipeline is slower than the 45fps poll rate.
"""

import asyncio
from fastapi import APIRouter
from fastapi.responses import StreamingResponse

from shared import get_jpeg_with_revision

router = APIRouter()


async def _frame_generator():
    """Async generator that yields MJPEG frames only when a new one is available."""
    last_revision = -1
    try:
        while True:
            jpeg, revision = get_jpeg_with_revision()
            if jpeg and revision != last_revision:
                last_revision = revision
                yield (
                    b"--frame\r\n"
                    b"Content-Type: image/jpeg\r\n\r\n" + jpeg + b"\r\n"
                )
            # Poll at 45fps but only transmit on change — cheap when no new frame
            await asyncio.sleep(0.022)
    except asyncio.CancelledError:
        print("[Stream] MJPEG stream cleanly stopped via server shutdown.")
        return


@router.get("/stream/video")
async def video_stream():
    """
    MJPEG stream endpoint. Use in the frontend as:
      <img src="http://localhost:8000/stream/video" />
    """
    return StreamingResponse(
        _frame_generator(),
        media_type="multipart/x-mixed-replace; boundary=frame",
    )
