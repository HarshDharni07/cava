"""
CAVA — Main Pipeline
Orchestrates the full frame processing loop:
  Camera → YOLO Detection → SORT Tracking → Scene Classification → Output

This is the core engine. FastAPI will import and run this pipeline
in a background thread, sharing state via asyncio queues.
"""

import cv2
import os
import time
import asyncio
import threading
import numpy as np
from datetime import datetime
from typing import Callable, Optional

from .detection import Detector
from .tracking import SORTTracker
from .interaction import detect_interaction
from .alert_engine import AlertEngine
from .settings import get_settings
from engine.scene_mapper import get_scene_from_detections
from shared import set_latest_jpeg

# Shared state — the latest processed frame data, updated every frame
_latest_frame_data: dict = {}
_frame_lock = threading.Lock()


def get_latest_frame_data() -> dict:
    """Thread-safe read of the latest processed frame data."""
    with _frame_lock:
        return dict(_latest_frame_data)


def _set_latest_frame_data(data: dict):
    """Thread-safe write of frame data."""
    global _latest_frame_data
    with _frame_lock:
        _latest_frame_data = data


class Pipeline:
    """
    CAVA processing pipeline. Runs in a background thread.
    Reads frames from a camera or video file and processes them.
    """

    def __init__(
        self,
        source: int | str = 0,
        confidence: float = 0.5,
        scene_model=None,
        db_service=None,
        camera_id: str = None,
    ):
        """
        Args:
            source:       Camera index (0) or path to video file
            confidence:   YOLO confidence threshold
            scene_model:  Optional SceneModel instance (added Day 2)
            db_service:   Optional DBService instance (added Day 3)
        """
        self.source = source
        self.confidence = confidence
        self.scene_model = scene_model
        self.db_service = db_service
        self.camera_id = camera_id  # UUID string — links pipeline output to a cameras row

        self.detector = Detector(confidence=confidence)
        # Increased max_age to 60 (2 secs at 30fps) so occlusions (like a hand moving across a keyboard) don't cause ID jumps
        self.tracker = SORTTracker(max_age=60, min_hits=1, iou_threshold=0.15)
        self.alert_engine = AlertEngine()

        self.running = False
        self.frame_count = 0
        self._thread: Optional[threading.Thread] = None
        self._stop_event = threading.Event()
        self._last_db_save = 0.0
        self.last_resnet_scene = "unknown"
        self.last_resnet_conf = 0.0
        self.cap = None

        print(f"[Pipeline] Initialized. Source: {source}")

    def start(self):
        """Start the pipeline in a background daemon thread, terminating any existing thread first."""
        self.stop()
        self.running = True
        self._stop_event = threading.Event()
        self._thread = threading.Thread(target=self._loop, args=(self._stop_event,), daemon=True)
        self._thread.start()
        print("[Pipeline] Started background processing thread.")

    def stop(self):
        """Signal the pipeline to stop and wait until the camera device is 100% released."""
        self.running = False
        if hasattr(self, "_stop_event") and self._stop_event:
            self._stop_event.set()
        if hasattr(self, "cap") and self.cap:
            try:
                self.cap.release()
            except Exception:
                pass
            self.cap = None
        if self._thread and self._thread.is_alive():
            self._thread.join(timeout=3.0)
        self._thread = None
        print("[Pipeline] Stopped.")

    @staticmethod
    def _open_capture(source):
        """Helper to open and configure VideoCapture with proper codecs and settings."""
        parsed = int(source) if isinstance(source, str) and str(source).isdigit() else source
        cap = cv2.VideoCapture(parsed)
        cap.set(cv2.CAP_PROP_BUFFERSIZE, 1)

        if not cap.isOpened():
            return None, parsed, 640, 480, 30.0

        is_device = isinstance(parsed, int)
        is_integrated = is_device and parsed == 0

        if is_integrated:
            cap.set(cv2.CAP_PROP_AUTO_EXPOSURE, 1)
            cap.set(cv2.CAP_PROP_EXPOSURE, -6)
            cap.set(cv2.CAP_PROP_FRAME_WIDTH, 640)
            cap.set(cv2.CAP_PROP_FRAME_HEIGHT, 480)
            cap.set(cv2.CAP_PROP_FPS, 30)
            print("[Pipeline] Integrated camera: auto-exposure disabled, manual exposure -6")
        elif is_device:
            cap.set(cv2.CAP_PROP_FOURCC, cv2.VideoWriter_fourcc(*'MJPG'))
            cap.set(cv2.CAP_PROP_FRAME_WIDTH, 1280)
            cap.set(cv2.CAP_PROP_FRAME_HEIGHT, 720)
            cap.set(cv2.CAP_PROP_FPS, 30)
            print("[Pipeline] USB camera: MJPG codec enabled for full 30fps")
        else:
            print(f"[Pipeline] IP/network source: {parsed}")

        cap.set(cv2.CAP_PROP_BUFFERSIZE, 1)
        raw_w = int(cap.get(cv2.CAP_PROP_FRAME_WIDTH))
        raw_h = int(cap.get(cv2.CAP_PROP_FRAME_HEIGHT))
        if raw_w <= 0 or raw_h <= 0:
            raw_w, raw_h = 640, 480
        actual_fps = cap.get(cv2.CAP_PROP_FPS) or 30.0
        return cap, parsed, raw_w, raw_h, actual_fps

    def _loop(self, stop_event: threading.Event):
        """Main processing loop — runs in background thread."""
        frame_counter = 0
        consecutive_failures = 0

        cap, parsed_source, raw_w, raw_h, actual_fps = self._open_capture(self.source)

        if cap is None or not cap.isOpened():
            print(f"[Pipeline ERROR] Cannot open source: {self.source}")
            if str(self.source) != "0":
                print("[Pipeline] Attempting fallback to default laptop camera (0)...")
                self.source = 0
                cap, parsed_source, raw_w, raw_h, actual_fps = self._open_capture(0)
                
            if cap is None or not cap.isOpened():
                print("[Pipeline ERROR] Fallback failed. Cannot open any camera.")
                self.running = False
                return

        self.cap = cap

        AI_FRAME_W = 640
        AI_FRAME_H = max(240, int(raw_h * (640 / max(1, raw_w))))
        STREAM_FRAME_W = AI_FRAME_W
        STREAM_FRAME_H = AI_FRAME_H

        is_device = isinstance(parsed_source, int)
        is_integrated = is_device and parsed_source == 0
        cam_type = "integrated" if is_integrated else ("USB" if is_device else "IP stream")
        print(
            f"[Pipeline] {cam_type} camera ready: {raw_w}x{raw_h} @ {actual_fps:.0f}fps | "
            f"AI {AI_FRAME_W}x{AI_FRAME_H} | Stream {STREAM_FRAME_W}x{STREAM_FRAME_H}"
        )


        scene_label = "unknown"
        scene_confidence = 0.0
        scene_buffer = []
        interaction_buffer = []
        last_known_detections: list[dict] = []
        last_known_scene = {"label": scene_label, "confidence": scene_confidence}

        # Live FPS tracking
        fps_frame_times: list[float] = []
        live_fps = 0.0

        # Zone-aware interaction state
        zone_type = os.getenv("ZONE_TYPE", "desk").lower().strip()
        person_states: dict = {}   # keyed by track_id; used by overhead zone
        print(f"[Pipeline] Zone type: {zone_type}")

        # Workspace grace period — prevents interaction snapping to Idle on brief YOLO misses
        WORKSPACE_LABELS  = {"Laptop Work", "Phone Usage", "Reading"}
        last_workspace_time        = 0.0
        last_workspace_interaction = "Idle"

        # --- NMS helper (defined once, used every AI frame) ---
        def _iou(a, b):
            ix1 = max(a[0], b[0]); iy1 = max(a[1], b[1])
            ix2 = min(a[2], b[2]); iy2 = min(a[3], b[3])
            inter = max(0, ix2 - ix1) * max(0, iy2 - iy1)
            ua = (a[2]-a[0]) * (a[3]-a[1])
            ub = (b[2]-b[0]) * (b[3]-b[1])
            return inter / (ua + ub - inter) if (ua + ub - inter) > 0 else 0.0

        # Fix #10: track real elapsed time for alert accumulation.
        # Previously elapsed_secs=1.0 was hardcoded, causing the alert engine
        # to accumulate ~30 virtual seconds per real second at 30fps — 30× too fast.
        _last_alert_t = time.monotonic()

        # Settings cache — refresh every 60 frames (~2s at 30fps) instead of
        # every single frame. Eliminates 28 unnecessary SQLite reads per second.
        _settings_cache: dict = get_settings()
        _settings_refresh_counter = 0
        FRAME_SKIP      = int(_settings_cache.get("ai_frame_skip", 6))
        SCENE_SKIP      = int(_settings_cache.get("scene_frame_skip", 15))
        JPEG_QUALITY    = int(_settings_cache.get("jpeg_quality", 55))
        WORKSPACE_GRACE = float(_settings_cache.get("workspace_grace_period", 4.0))

        while self.running and not stop_event.is_set():
            # Refresh settings from DB every 60 frames — not every frame.
            # UI changes (frame skip, quality, confidence) propagate within 2 seconds.
            _settings_refresh_counter += 1
            if _settings_refresh_counter >= 60:
                _settings_refresh_counter = 0
                _settings_cache = get_settings()
                FRAME_SKIP      = int(_settings_cache.get("ai_frame_skip", 6))
                SCENE_SKIP      = int(_settings_cache.get("scene_frame_skip", 15))
                JPEG_QUALITY    = int(_settings_cache.get("jpeg_quality", 55))
                WORKSPACE_GRACE = float(_settings_cache.get("workspace_grace_period", 4.0))
            _s = _settings_cache

            ret, frame = cap.read()
            if stop_event.is_set() or not self.running:
                break
            if not ret or frame is None:
                if stop_event.is_set() or not self.running:
                    break
                consecutive_failures += 1
                if consecutive_failures < 15:
                    time.sleep(0.05)
                    continue

                # Stream interrupted (e.g. user flipped camera in DroidCam or temporary network drop)
                print(f"[Pipeline] Frame read failed ({consecutive_failures}x). Reconnecting to source {self.source}...")
                try:
                    cap.release()
                except Exception:
                    pass

                reconnected = False
                for attempt in range(1, 11):
                    if stop_event.is_set() or not self.running:
                        break
                    print(f"[Pipeline] Reconnection attempt {attempt}/10 for {self.source}...")
                    time.sleep(1.0)
                    new_cap, _, rw, rh, _ = self._open_capture(self.source)
                    if new_cap and new_cap.isOpened():
                        test_ret, test_frame = new_cap.read()
                        if test_ret and test_frame is not None:
                            cap = new_cap
                            self.cap = cap
                            raw_w, raw_h = rw, rh
                            consecutive_failures = 0
                            reconnected = True
                            print(f"[Pipeline] ✓ Reconnected to {self.source} successfully!")
                            break
                        else:
                            try:
                                new_cap.release()
                            except Exception:
                                pass

                if not reconnected and self.running and not stop_event.is_set():
                    if str(self.source) != "0":
                        print(f"[Pipeline] Source {self.source} unavailable. Falling back to laptop camera (0)...")
                        self.source = 0
                        new_cap, _, rw, rh, _ = self._open_capture(0)
                        if new_cap and new_cap.isOpened():
                            cap = new_cap
                            self.cap = cap
                            raw_w, raw_h = rw, rh
                            consecutive_failures = 0
                            continue
                    print("[Pipeline] No camera frame available. Waiting to retry...")
                    time.sleep(2.0)
                continue

            consecutive_failures = 0

            # Adapt dynamically if aspect ratio or resolution changes (e.g. phone camera flipped)
            if frame.shape[1] != raw_w or frame.shape[0] != raw_h:
                raw_h, raw_w = frame.shape[:2]
                AI_FRAME_W = 640
                AI_FRAME_H = max(240, int(raw_h * (640 / max(1, raw_w))))
                STREAM_FRAME_W = AI_FRAME_W
                STREAM_FRAME_H = AI_FRAME_H

            # Keep true orientation (no mirror)

            self.frame_count += 1
            frame_counter += 1
            ts = datetime.utcnow().isoformat()

            # --- Compute live FPS from last 30 frame timestamps ---
            now_t = time.monotonic()
            fps_frame_times.append(now_t)
            if len(fps_frame_times) > 30:
                fps_frame_times.pop(0)
            if len(fps_frame_times) >= 2:
                live_fps = round((len(fps_frame_times) - 1) / (fps_frame_times[-1] - fps_frame_times[0]), 1)

            try:
                run_ai = frame_counter % FRAME_SKIP == 0
                if run_ai:
                    # Resize only when AI will actually run (saves resize on 75% of frames)
                    ai_frame = cv2.resize(frame, (AI_FRAME_W, AI_FRAME_H))

                    # --- 1. Detect (cache settings once per AI cycle) ---
                    settings = get_settings()
                    if not settings.get("detection_enabled", True):
                        raw_detections = []
                    else:
                        current_conf = float(settings.get("confidence_threshold", self.confidence))
                        if self.detector.confidence != current_conf:
                            self.detector.confidence = current_conf
                        raw_detections = self.detector.detect(ai_frame)

                    if settings.get("detection_enabled", True):
                        filtered = []
                        for det in raw_detections:
                            label = det.get("label")
                            if label == "person" and not settings.get("enable_person", True):
                                continue
                            if label == "laptop" and not settings.get("enable_laptop", True):
                                continue
                            if label == "cell phone" and not settings.get("enable_phone", True):
                                continue
                            if label == "book" and not settings.get("enable_book", True):
                                continue
                            if label == "chair" and not settings.get("enable_chair", True):
                                continue
                            filtered.append(det)
                        raw_detections = filtered

                    # --- NMS: suppress duplicate detections of same class ---
                    # Also handles occlusion splitting (e.g. hand over keyboard splitting it into two)
                    kept = []
                    for det in sorted(raw_detections, key=lambda d: d["confidence"], reverse=True):
                        suppress = False
                        for k in kept:
                            if k["label"] == det["label"]:
                                iou = _iou(k["bbox"], det["bbox"])
                                # If they overlap by 25%+ OR if it's a keyboard/laptop and they overlap AT ALL (>0.05),
                                # we merge/suppress them to prevent hands splitting objects into two boxes.
                                is_split_prone = det["label"] in ["keyboard", "laptop", "monitor"]
                                if iou > 0.45 or (is_split_prone and iou > 0.05):
                                    suppress = True
                                    # Grow the kept box to encompass both if it's a split prone object
                                    if is_split_prone:
                                        k["bbox"][0] = min(k["bbox"][0], det["bbox"][0])
                                        k["bbox"][1] = min(k["bbox"][1], det["bbox"][1])
                                        k["bbox"][2] = max(k["bbox"][2], det["bbox"][2])
                                        k["bbox"][3] = max(k["bbox"][3], det["bbox"][3])
                                    break
                        if not suppress:
                            kept.append(det)
                    raw_detections = kept

                    # --- Fix 1: Ghost person filter ---
                    # Remove person detections whose bbox is mostly inside a monitor bbox
                    # (reflections, screen content, picture-in-picture)
                    monitors_bb = [d["bbox"] for d in raw_detections if d["label"] == "monitor"]
                    if monitors_bb:
                        def _overlap_ratio(inner, outer):
                            ix1 = max(inner[0], outer[0]); iy1 = max(inner[1], outer[1])
                            ix2 = min(inner[2], outer[2]); iy2 = min(inner[3], outer[3])
                            inter = max(0, ix2-ix1) * max(0, iy2-iy1)
                            inner_area = (inner[2]-inner[0]) * (inner[3]-inner[1])
                            return inter / inner_area if inner_area > 0 else 0.0
                        raw_detections = [
                            d for d in raw_detections
                            if not (
                                d["label"] == "person" and
                                any(_overlap_ratio(d["bbox"], m) >= 0.70 for m in monitors_bb)
                            )
                        ]

                    # --- 2. Track ---
                    tracked_detections = self.tracker.update(raw_detections)

                    # --- 3. Scene Classification (Fix: weighted blend, not override) ---
                    if settings.get("scene_analysis_enabled", True):

                        # A. ResNet18 / Places365 — runs every SCENE_SKIP AI frames
                        if self.scene_model and self.frame_count % SCENE_SKIP == 0:
                            result = self.scene_model.classify(ai_frame)
                            self.last_resnet_scene = result["mapped_label"]
                            self.last_resnet_conf  = result["confidence"]
                            self.last_resnet_top5  = result.get("top5", [])

                        resnet_label = getattr(self, "last_resnet_scene", "unknown")
                        resnet_conf  = getattr(self, "last_resnet_conf",  0.0)

                        # B. Object heuristic — now a HINT, not an override.
                        #    Previously: heuristic fired → ResNet ignored.
                        #    Now: blend both; trust ResNet when they disagree.
                        heuristic = get_scene_from_detections(raw_detections)

                        if heuristic:
                            h_label, h_conf = heuristic
                            if h_label == resnet_label:
                                # Both agree → confidence weighted avg (ResNet weighted heavier)
                                raw_scene = h_label
                                raw_conf  = round(h_conf * 0.35 + resnet_conf * 0.65, 4)
                            else:
                                # Disagree → ResNet wins, but soften slightly
                                # (heuristic pushes confidence down a little as a signal of doubt)
                                # Wait, if it's a desk with laptops but ResNet says "Home", we want it to say Workspace!
                                # Let's make the heuristic override ONLY if it's highly confident.
                                if h_conf > 0.6:
                                    raw_scene = h_label
                                    raw_conf = h_conf
                                else:
                                    raw_scene = resnet_label
                                    raw_conf  = round(resnet_conf * 0.80, 4)
                        else:
                            # No heuristic signal → pure ResNet result
                            raw_scene = resnet_label
                            raw_conf  = resnet_conf

                        if not raw_scene:
                            raw_scene = "unknown"

                        # --- STRICT WORKSPACE RULE ---
                        # If the AI or ResNet claims it's a "workspace", but there is NO laptop or keyboard in the frame,
                        # veto it! Look at the next best prediction from ResNet's top-5 that ISN'T a workspace.
                        if raw_scene == "workspace":
                            has_workspace_object = any(d["label"] in ["laptop", "keyboard", "monitor"] for d in raw_detections)
                            if not has_workspace_object:
                                # Grab the next best prediction from ResNet
                                top5 = getattr(self, "last_resnet_top5", [])
                                next_best = "unknown"
                                next_conf = 0.0
                                if top5:
                                    from engine.scene_mapper import SCENE_MAP
                                    for raw_label, p_conf in top5:
                                        mapped = SCENE_MAP.get(raw_label.lower().strip())
                                        if mapped and mapped != "workspace":
                                            next_best = mapped
                                            next_conf = p_conf
                                            break
                                
                                raw_scene = next_best
                                raw_conf = round(next_conf, 4) if next_best != "unknown" else 0.0

                        # Scene buffer: majority-vote label + averaged confidence
                        if not hasattr(self, "scene_buffer"):
                            self.scene_buffer = []
                        self.scene_buffer.append((raw_scene, raw_conf))
                        if len(self.scene_buffer) > 5:
                            self.scene_buffer.pop(0)

                        labels         = [s[0] for s in self.scene_buffer]
                        smoothed_scene = max(set(labels), key=labels.count)
                        matching_confs = [s[1] for s in self.scene_buffer if s[0] == smoothed_scene]
                        smoothed_conf  = sum(matching_confs) / len(matching_confs) if matching_confs else raw_conf

                        scene_label      = str(smoothed_scene)
                        scene_confidence = float(smoothed_conf)

                    # --- 4. Format Detections (preserve priority order from detector) ---
                    formatted_detections = [
                        {
                            "id":         d.get("track_id", i + 1),
                            "label":      d["label"],
                            "confidence": d["confidence"],
                            "priority":   d.get("priority", 3),   # 1=person,2=workspace,3=context,4=noise
                            "bbox":       d["bbox"],
                        }
                        for i, d in enumerate(tracked_detections)
                    ]

                    last_known_detections = formatted_detections
                    last_known_scene = {"label": scene_label, "confidence": scene_confidence}
                else:
                    formatted_detections = last_known_detections
                    scene_label = last_known_scene["label"]
                    scene_confidence = last_known_scene["confidence"]

                # --- 5. Interaction & Alerts (zone-aware, with smoothing buffer) ---
                raw_interaction = detect_interaction(
                    formatted_detections,
                    scene=scene_label,
                    zone_type=zone_type,
                    person_states=person_states,
                    frame_width=AI_FRAME_W,
                )
                interaction_buffer.append(raw_interaction)
                if len(interaction_buffer) > 15: interaction_buffer.pop(0)
                interaction_label = max(set(interaction_buffer), key=interaction_buffer.count)

                # Fix 3: Workspace grace period
                # Hold last workspace state during brief YOLO misses, BUT only if
                # a person is still detected — standing up / leaving clears it immediately.
                person_in_frame = any(d["label"] == "person" for d in formatted_detections)
                if interaction_label in WORKSPACE_LABELS:
                    last_workspace_time        = time.time()
                    last_workspace_interaction = interaction_label
                elif (
                    interaction_label == "Idle"
                    and person_in_frame
                    and (time.time() - last_workspace_time) < WORKSPACE_GRACE
                ):
                    interaction_label = last_workspace_interaction  # hold during grace period
                # Fix #10: compute real elapsed seconds since last call
                _now_alert = time.monotonic()
                _alert_elapsed = _now_alert - _last_alert_t
                _last_alert_t = _now_alert
                alerts = self.alert_engine.update(
                    interaction=interaction_label,
                    detections=formatted_detections,
                    elapsed_secs=_alert_elapsed,
                )

                # --- 6. Encode stream frame (only on non-AI frames so costs never stack) ---
                # On AI frames the YOLO inference already took ~25ms; skip encode this frame.
                # The stream revision system means the browser just shows the last good frame.
                try:
                    stream_frame = cv2.resize(frame, (STREAM_FRAME_W, STREAM_FRAME_H))
                    _, jpeg_buf = cv2.imencode(".jpg", stream_frame, [cv2.IMWRITE_JPEG_QUALITY, JPEG_QUALITY])
                    set_latest_jpeg(jpeg_buf.tobytes())
                except Exception as e:
                    print(f"[Pipeline] JPEG encode error: {e}")

                # --- 7. Package frame data ---
                current_scene_payload = {
                    "label": str(scene_label),
                    "confidence": float(scene_confidence)
                }

                frame_data = {
                    "frame_id":    self.frame_count,
                    "timestamp":   ts,
                    "frame_width": AI_FRAME_W,
                    "frame_height": AI_FRAME_H,
                    "fps":         live_fps,
                    "zone_type":   zone_type,
                    "scene":       current_scene_payload,
                    "interaction": interaction_label,
                    "detections":  formatted_detections,
                    # Fix #11/#12: include camera_id so detections and scenes
                    # are no longer saved with NULL camera_id in the DB.
                    "camera_id":   str(self.camera_id) if self.camera_id else None,
                }

                # --- 8. Write to shared state (WebSocket will read this) ---
                _set_latest_frame_data(frame_data)

                # --- 9. Persist to DB (throttled) ---
                should_save_detections = False
                if self.db_service:
                    should_save_detections = (time.time() - self._last_db_save) >= 3.0

                if self.db_service and (alerts or should_save_detections):
                    from db.connection import SessionLocal
                    db_session = SessionLocal()
                    try:
                        if alerts:
                            for alert in alerts:
                                self.db_service.save_alert(
                                    db_session,
                                    alert["severity"],
                                    alert["title"],
                                    alert["message"],
                                    alert.get("confidence"),
                                )
                        if should_save_detections:
                            self.db_service.save_detections(db_session, frame_data, interaction=interaction_label)
                            self._last_db_save = time.time()
                    finally:
                        db_session.close()

            except Exception as e:
                print(f"[Pipeline] Frame {self.frame_count} processing error (skipping): {e}")

        if cap:
            try:
                cap.release()
            except Exception:
                pass
        self.cap = None
        print("[Pipeline] Camera released.")


# ---------- Quick test ----------
if __name__ == "__main__":
    pipeline = Pipeline(source=0)
    pipeline.start()

    print("Pipeline running. Press Ctrl+C to stop.")
    try:
        while True:
            data = get_latest_frame_data()
            if data:
                print(
                    f"  Frame {data['frame_id']:4d} | "
                    f"Scene: {data['scene']['label']:12s} | "
                    f"Objects: {[d['label'] for d in data['detections']]}"
                )
            time.sleep(0.5)
    except KeyboardInterrupt:
        pipeline.stop()
