"""
CAVA — Object Detection Module
Uses YOLOv8n (pretrained on COCO) to detect and filter relevant objects.
Auto-downloads yolov8n.pt on first run (~6MB).
"""

from ultralytics import YOLO
import numpy as np

# COCO class IDs for objects we care about
ALLOWED_CLASSES = {
    # People
    0:  "person",

    # Furniture
    56: "chair",
    57: "couch",

    # Electronics & desk items
    63: "laptop",
    64: "mouse",
    65: "remote",
    66: "keyboard",
    67: "cell phone",
    62: "monitor",   # COCO calls it "tv" but in office context it's always a monitor
    73: "book",
    76: "scissors",

    # Kitchen / everyday
    39: "bottle",
    41: "cup",
    42: "fork",
    43: "knife",
    44: "spoon",
    45: "bowl",

    # Bags / accessories
    24: "backpack",
    25: "umbrella",
}


# ─── Priority tiers ──────────────────────────────────────────────────────────
# Each tier has a confidence multiplier applied to the base threshold.
# Lower multiplier = easier to pass = higher detection priority.

PRIORITY_TIERS: dict[int, tuple[int, float]] = {
    # (priority_rank, conf_multiplier)
    # Tier 1 — Person: always the most important, very easy to pass
    0:  (1, 0.75),   # person

    # Tier 2 — Workspace objects: what the person interacts with
    63: (2, 0.90),   # laptop
    64: (2, 0.90),   # mouse
    66: (2, 0.90),   # keyboard
    67: (2, 0.90),   # cell phone

    # Tier 3 — Context / scene objects: useful but secondary
    56: (3, 1.00),   # chair
    57: (3, 1.00),   # couch
    62: (3, 1.00),   # monitor (COCO class "tv")
    73: (3, 1.00),   # book
    65: (3, 1.00),   # remote
    76: (3, 1.00),   # scissors
    24: (3, 1.00),   # backpack
    25: (3, 1.00),   # umbrella

    # Tier 4 — Background noise: require extra confidence to reduce clutter
    42: (4, 1.25),   # fork
    43: (4, 1.25),   # knife
    44: (4, 1.25),   # spoon

    # Tier 3 overrides for drink objects — important for break detection, keep at base threshold
    39: (3, 1.00),   # bottle
    41: (3, 1.00),   # cup
    45: (3, 1.00),   # bowl
}


class Detector:
    def __init__(self, model_path: str = "yolov8n.pt", confidence: float = 0.35):
        """
        Load YOLOv8n. Downloads automatically on first run.
        Args:
            model_path: path or name of YOLO model weights
            confidence: base confidence threshold (0-1). Each class tier applies
                        a multiplier on top of this — see PRIORITY_TIERS.
        """
        print(f"[Detector] Loading YOLO model: {model_path}")
        self.model = YOLO(model_path)
        self.confidence = confidence
        print("[Detector] Model loaded successfully.")

    # Shrinkage disabled — YOLO's raw predictions ARE the object boundaries.
    # Frame clamping below still prevents boxes going off-screen.
    BBOX_SHRINK: dict[str, tuple[float, float]] = {}

    @staticmethod
    def _shrink_bbox(bbox: list, wf: float, hf: float, fw: int = 9999, fh: int = 9999) -> list:
        """Shrink bbox toward its center by width-factor wf and height-factor hf.
        Clamps result to [0, fw] x [0, fh] to prevent out-of-frame coordinates.
        """
        x1, y1, x2, y2 = bbox
        cx = (x1 + x2) / 2.0
        cy = (y1 + y2) / 2.0
        half_w = (x2 - x1) * wf / 2.0
        half_h = (y2 - y1) * hf / 2.0
        return [
            max(0,  int(cx - half_w)),
            max(0,  int(cy - half_h)),
            min(fw, int(cx + half_w)),
            min(fh, int(cy + half_h)),
        ]

    def detect(self, frame: np.ndarray) -> list[dict]:
        """
        Run priority-aware inference on a single BGR frame.

        Returns detections sorted by priority tier (person first, noise last),
        each with an added 'priority' field (1=highest, 4=lowest).
        Bboxes are post-processed with per-class shrinkage for snug borders.

        Args:
            frame: BGR image as numpy array (from cv2.VideoCapture)

        Returns:
            List of dicts: [{label, confidence, priority, bbox, class_id}]
            Sorted: Tier 1 (person) → Tier 2 (workspace) → Tier 3 (context) → Tier 4 (noise)
        """
        results = self.model(frame, verbose=False, imgsz=320)[0]
        detections = []

        for box in results.boxes:
            class_id = int(box.cls[0])
            if class_id not in ALLOWED_CLASSES:
                continue

            conf = float(box.conf[0])
            if conf < self.confidence:
                continue

            x1, y1, x2, y2 = box.xyxy[0].tolist()
            label = ALLOWED_CLASSES[class_id]

            # Clamp raw YOLO coordinates to frame bounds (YOLO can predict outside frame)
            fh, fw = frame.shape[:2]
            raw_bbox = [max(0, int(x1)), max(0, int(y1)), min(fw, int(x2)), min(fh, int(y2))]

            # Apply per-class bbox shrinkage toward center for snug borders
            wf_s, hf_s = self.BBOX_SHRINK.get(label, (1.0, 1.0))
            tight_bbox = self._shrink_bbox(raw_bbox, wf_s, hf_s, fw, fh) if (wf_s < 1.0 or hf_s < 1.0) else raw_bbox

            # Get priority for sorting (so person is processed first downstream)
            priority_rank = PRIORITY_TIERS.get(class_id, (3, 1.0))[0]

            detections.append({
                "label":      label,
                "confidence": round(conf, 3),
                "priority":   priority_rank,
                "bbox":       tight_bbox,
                "class_id":   class_id,
            })

        # Sort by priority tier — ensures person is always processed first downstream
        detections.sort(key=lambda d: d["priority"])
        return detections



# ---------- Quick test ----------
if __name__ == "__main__":
    import cv2

    detector = Detector()
    cap = cv2.VideoCapture(0)

    if not cap.isOpened():
        print("[ERROR] Cannot open camera. Try VideoCapture(1) or a video file path.")
        exit(1)

    print("[Detector] Camera opened. Press 'q' to quit.")
    while True:
        ret, frame = cap.read()
        if not ret:
            break

        dets = detector.detect(frame)
        print(f"  Detected {len(dets)} objects: {[d['label'] for d in dets]}")

        # Draw boxes for visual verification
        for d in dets:
            x1, y1, x2, y2 = d["bbox"]
            cv2.rectangle(frame, (x1, y1), (x2, y2), (0, 255, 128), 2)
            cv2.putText(frame, f"{d['label']} {d['confidence']:.0%}",
                        (x1, y1 - 8), cv2.FONT_HERSHEY_SIMPLEX, 0.6, (0, 255, 128), 2)

        cv2.imshow("CAVA — Detection Test", frame)
        if cv2.waitKey(1) & 0xFF == ord('q'):
            break

    cap.release()
    cv2.destroyAllWindows()
