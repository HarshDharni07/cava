"""
CAVA — SORT Object Tracking Module
Wraps the SORT algorithm to assign persistent track IDs to YOLO detections.

SORT (Simple Online and Realtime Tracking) uses a Kalman Filter + Hungarian Algorithm.
It requires only bounding boxes as input — no appearance features needed.

Dependencies: filterpy, scipy (installed via requirements.txt)
"""

import numpy as np
from filterpy.kalman import KalmanFilter
from scipy.optimize import linear_sum_assignment


def iou(bb_test: list, bb_gt: list) -> float:
    """Compute Intersection over Union between two bounding boxes [x1,y1,x2,y2]."""
    xx1 = max(bb_test[0], bb_gt[0])
    yy1 = max(bb_test[1], bb_gt[1])
    xx2 = min(bb_test[2], bb_gt[2])
    yy2 = min(bb_test[3], bb_gt[3])

    w = max(0.0, xx2 - xx1)
    h = max(0.0, yy2 - yy1)
    intersection = w * h

    area_test = (bb_test[2] - bb_test[0]) * (bb_test[3] - bb_test[1])
    area_gt   = (bb_gt[2]   - bb_gt[0])   * (bb_gt[3]   - bb_gt[1])
    union = area_test + area_gt - intersection

    return intersection / union if union > 0 else 0.0


class KalmanBoxTracker:
    """Tracks a single object with a Kalman Filter. State: [x, y, s, r, dx, dy, ds]."""
    count = 0

    def __init__(self, bbox: list):
        self.kf = KalmanFilter(dim_x=7, dim_z=4)
        self.kf.F = np.array([
            [1,0,0,0,1,0,0],
            [0,1,0,0,0,1,0],
            [0,0,1,0,0,0,1],
            [0,0,0,1,0,0,0],
            [0,0,0,0,1,0,0],
            [0,0,0,0,0,1,0],
            [0,0,0,0,0,0,1],
        ], dtype=float)
        self.kf.H = np.array([
            [1,0,0,0,0,0,0],
            [0,1,0,0,0,0,0],
            [0,0,1,0,0,0,0],
            [0,0,0,1,0,0,0],
        ], dtype=float)
        self.kf.R[2:, 2:] *= 10.0
        self.kf.P[4:, 4:] *= 1000.0
        self.kf.P *= 10.0
        self.kf.Q[-1, -1] *= 0.01
        self.kf.Q[4:, 4:] *= 0.01

        x1, y1, x2, y2 = bbox
        cx = (x1 + x2) / 2
        cy = (y1 + y2) / 2
        s  = (x2 - x1) * (y2 - y1)
        r  = (x2 - x1) / float(y2 - y1) if (y2 - y1) > 0 else 1.0
        self.kf.x[:4] = np.array([[cx], [cy], [s], [r]])

        self.time_since_update = 0
        self.id = KalmanBoxTracker.count
        KalmanBoxTracker.count += 1
        self.hit_streak = 0
        self.age = 0

    def update(self, bbox: list):
        self.time_since_update = 0
        self.hit_streak += 1
        x1, y1, x2, y2 = bbox
        cx = (x1 + x2) / 2
        cy = (y1 + y2) / 2
        s  = (x2 - x1) * (y2 - y1)
        r  = (x2 - x1) / float(y2 - y1) if (y2 - y1) > 0 else 1.0
        self.kf.update(np.array([[cx], [cy], [s], [r]]))

    def predict(self) -> list:
        if self.kf.x[6] + self.kf.x[2] <= 0:
            self.kf.x[6] *= 0.0
        self.kf.predict()
        self.age += 1
        if self.time_since_update > 0:
            self.hit_streak = 0
        self.time_since_update += 1
        return self._state_to_bbox()

    def get_state(self) -> list:
        return self._state_to_bbox()

    def _state_to_bbox(self) -> list:
        cx, cy, s, r = self.kf.x[0, 0], self.kf.x[1, 0], self.kf.x[2, 0], self.kf.x[3, 0]
        w = np.sqrt(abs(s * r))
        h = abs(s) / w if w > 0 else 1
        return [int(cx - w/2), int(cy - h/2), int(cx + w/2), int(cy + h/2)]


class SORTTracker:
    """
    SORT: Simple Online and Realtime Tracking.
    Assigns persistent track IDs to bounding boxes across frames.
    """
    def __init__(self, max_age: int = 10, min_hits: int = 1, iou_threshold: float = 0.25):
        """
        Args:
            max_age:       Frames to keep a track alive without a matching detection
            min_hits:      Minimum consecutive hits before a track is confirmed
            iou_threshold: Minimum IoU to associate a detection with a track
        """
        self.max_age = max_age
        self.min_hits = min_hits
        self.iou_threshold = iou_threshold
        self.trackers: list[KalmanBoxTracker] = []
        self.frame_count = 0

    def update(self, detections: list[dict]) -> list[dict]:
        """
        Update the tracker with new detections and return tracked detections.

        Args:
            detections: list of dicts from detection.py [{label, confidence, bbox, class_id}]

        Returns:
            Same list with 'track_id' added to each dict. Only confirmed tracks are returned.
        """
        self.frame_count += 1

        # Step 1: Predict new locations for all existing tracks
        predicted_boxes = []
        to_del = []
        for i, trk in enumerate(self.trackers):
            pos = trk.predict()
            if any(np.isnan(pos)):
                to_del.append(i)
            else:
                predicted_boxes.append(pos)
        for i in reversed(to_del):
            self.trackers.pop(i)

        # Step 2: Match detections to existing tracks using IoU
        detection_boxes = [d["bbox"] for d in detections]
        matched_indices, unmatched_dets, unmatched_trks = self._associate(
            detection_boxes, predicted_boxes
        )

        # Step 3: Update matched trackers
        for det_idx, trk_idx in matched_indices:
            self.trackers[trk_idx].update(detection_boxes[det_idx])

        # Step 4: Create new trackers for unmatched detections
        for det_idx in unmatched_dets:
            self.trackers.append(KalmanBoxTracker(detection_boxes[det_idx]))

        # Step 5: Build output BEFORE removing dead tracks (indices still valid here)
        results = []
        for det_idx, trk_idx in matched_indices:
            if trk_idx < len(self.trackers):
                trk = self.trackers[trk_idx]
                if trk.hit_streak >= self.min_hits or self.frame_count <= self.min_hits:
                    det = dict(detections[det_idx])
                    det["track_id"] = trk.id + 1  # 1-indexed for UI
                    results.append(det)

        # Step 6: Remove dead tracks
        self.trackers = [t for t in self.trackers if t.time_since_update <= self.max_age]

        return results

    def _associate(self, det_boxes, trk_boxes):
        """Hungarian algorithm matching of detections to tracks."""
        if not trk_boxes or not det_boxes:
            return [], list(range(len(det_boxes))), list(range(len(trk_boxes)))

        iou_matrix = np.zeros((len(det_boxes), len(trk_boxes)))
        for d, det in enumerate(det_boxes):
            for t, trk in enumerate(trk_boxes):
                iou_matrix[d, t] = iou(det, trk)

        det_idxs, trk_idxs = linear_sum_assignment(-iou_matrix)
        matched, unmatched_dets, unmatched_trks = [], [], []

        for d in range(len(det_boxes)):
            if d not in det_idxs:
                unmatched_dets.append(d)

        for t in range(len(trk_boxes)):
            if t not in trk_idxs:
                unmatched_trks.append(t)

        for d, t in zip(det_idxs, trk_idxs):
            if iou_matrix[d, t] >= self.iou_threshold:
                matched.append((d, t))
            else:
                unmatched_dets.append(d)
                unmatched_trks.append(t)

        return matched, unmatched_dets, unmatched_trks


# ---------- Quick test ----------
if __name__ == "__main__":
    tracker = SORTTracker()
    fake_detections = [
        {"label": "person", "confidence": 0.97, "bbox": [100, 80, 280, 360], "class_id": 0},
        {"label": "laptop", "confidence": 0.94, "bbox": [200, 200, 340, 300], "class_id": 63},
    ]
    for frame in range(5):
        tracked = tracker.update(fake_detections)
        print(f"Frame {frame + 1}: {[(d['label'], d.get('track_id')) for d in tracked]}")
