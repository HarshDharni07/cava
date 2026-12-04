"""
CAVA — WebSocket Live Endpoint
Streams real-time detection data to the React frontend (LiveMonitoring.tsx).

Endpoint: ws://localhost:8000/ws/live
Message format: JSON with frame_id, timestamp, scene, detections
"""

from sys import prefix
import asyncio
import json
from fastapi import APIRouter, WebSocket, WebSocketDisconnect

from core.pipeline import get_latest_frame_data

router = APIRouter()

# How often to push a frame update to connected clients (seconds)
PUSH_INTERVAL = 0.033  # ~30 fps to frontend


@router.websocket("/ws/live")
async def websocket_live(websocket: WebSocket):
    """
    WebSocket endpoint that streams the latest frame data to the client.
    The pipeline runs in a background thread; this endpoint just reads the
    shared state and forwards it via WebSocket.
    """
    await websocket.accept()
    client = websocket.client
    print(f"[WebSocket] Client connected: {client}")

    try:
        last_frame_id = -1

        while True:
            data = get_latest_frame_data()

            # Only send if there's new data (avoid spamming duplicate frames)
            if data and data.get("frame_id", -1) != last_frame_id:
                last_frame_id = data["frame_id"]
                await websocket.send_text(json.dumps(data))

            # Also handle incoming messages (e.g. ping from client)
            try:
                msg = await asyncio.wait_for(websocket.receive_text(), timeout=PUSH_INTERVAL)
                if msg == "ping":
                    await websocket.send_text(json.dumps({"pong": True}))
            except asyncio.TimeoutError:
                pass  # Normal — just means no incoming message in this interval

    except WebSocketDisconnect:
        print(f"[WebSocket] Client disconnected: {client}")
    except Exception as e:
        print(f"[WebSocket] Error: {e}")
        await websocket.close()
