"""
CAVA — Interaction Detection (Zone-Aware)

Determines what a person is doing based on camera zone type.

Zone types:
  desk       — Close-up desk camera: proximity to laptop/keyboard/mouse (original logic)
  overhead   — Security ceiling camera: stationary presence + chair proximity + track age
  break_room — Break area camera: person present = on break, drinks add specificity
  canteen    — Cafeteria camera: person near food/utensils = at lunch

The public entry point is detect_interaction(). All zone handlers are private.
"""

import math
from collections import deque


# ─── Shared geometry helpers ──────────────────────────────────────────────────

def compute_iou(box_a: list, box_b: list) -> float:
    """Compute IoU between two bboxes [x1,y1,x2,y2]."""
    xa1 = max(box_a[0], box_b[0]); ya1 = max(box_a[1], box_b[1])
    xa2 = min(box_a[2], box_b[2]); ya2 = min(box_a[3], box_b[3])
    intersection = max(0, xa2 - xa1) * max(0, ya2 - ya1)
    area_a = (box_a[2] - box_a[0]) * (box_a[3] - box_a[1])
    area_b = (box_b[2] - box_b[0]) * (box_b[3] - box_b[1])
    union = area_a + area_b - intersection
    return intersection / union if union > 0 else 0.0


def is_nearby(person_box: list, object_box: list, proximity_ratio: float = 0.15) -> bool:
    """
    Check if an object is near a person's expanded bounding box.
    proximity_ratio reduced to 0.15 (was 0.3) — tighter zone to prevent
    false positives when person is simply close to an object but not using it.
    """
    px1, py1, px2, py2 = person_box
    w = px2 - px1
    h = py2 - py1
    expanded = [
        px1 - w * proximity_ratio,
        py1 - h * proximity_ratio,
        px2 + w * proximity_ratio,
        py2 + h * proximity_ratio,
    ]
    return compute_iou(expanded, object_box) > 0.05


def is_hands_on(person_box: list, object_box: list) -> bool:
    """
    Check if person's hands region (lower 40% of their body bbox) overlaps
    with an object's bounding box.

    Physics: when seated at a desk and typing/using a laptop, the hands are
    at the bottom portion of the person's bbox (desk level). When the person
    lifts their arms or stands up, the lower body no longer overlaps the object.

    This is the primary check for workspace interaction (laptop/keyboard/mouse).
    It is deliberately strict — person must be physically over the object.
    """
    px1, py1, px2, py2 = person_box
    h = py2 - py1
    # Lower 40% of body = approximate hand/desk level
    hands_region = [px1, py1 + h * 0.60, px2, py2]
    return compute_iou(hands_region, object_box) > 0.01


def _centroid(bbox: list) -> tuple:
    return ((bbox[0] + bbox[2]) / 2.0, (bbox[1] + bbox[3]) / 2.0)


def _centroid_stddev(centroids: deque) -> float:
    """
    RMS displacement of centroid positions from their mean.
    Returns 0 if fewer than 2 points.
    """
    if len(centroids) < 2:
        return 0.0
    xs = [c[0] for c in centroids]
    ys = [c[1] for c in centroids]
    mx = sum(xs) / len(xs)
    my = sum(ys) / len(ys)
    variance = sum((x - mx) ** 2 + (y - my) ** 2 for x, y in zip(xs, ys)) / len(xs)
    return math.sqrt(variance)


# ─── Zone: desk ───────────────────────────────────────────────────────────────

def _desk_interaction(detections: list[dict], scene: str = "other") -> str:
    """
    Close-up desk camera — original CAVA proximity logic.
    Focuses on laptop, keyboard, mouse, phone proximity.
    """
    people  = [d for d in detections if d["label"] == "person"]
    laptops = [d for d in detections if d["label"] in ["laptop", "mouse", "keyboard", "monitor"]]
    phones  = [d for d in detections if d["label"] == "cell phone"]
    books   = [d for d in detections if d["label"] == "book"]
    chairs  = [d for d in detections if d["label"] in ["chair", "couch"]]
    drinks  = [d for d in detections if d["label"] in ["cup", "bottle"]]

    if not people:
        return "Unattended"

    for person in people:
        pb = person["bbox"]
        # Workspace interaction: use hands-region check (lower 40% of body)
        # This prevents false "Laptop Work" when person lifts arms or stands up
        if any(is_hands_on(pb, l["bbox"]) for l in laptops):
            return "Laptop Work"
        # Drinks and phone use nearby check (hand can be at any height)
        if any(is_nearby(pb, d["bbox"]) for d in drinks):
            return "Break (Drinking)"
        if any(is_nearby(pb, p["bbox"]) for p in phones):
            return "Phone Usage"
        if any(is_nearby(pb, b["bbox"]) for b in books):
            return "Reading"
        if any(is_nearby(pb, c["bbox"]) for c in chairs):
            return "Seated Idle"

    return "Idle"


# ─── Zone: overhead ───────────────────────────────────────────────────────────

def _overhead_interaction(
    detections: list[dict],
    person_states: dict,
    frame_width: int = 640,
) -> str:
    """
    Security ceiling camera — no reliance on detecting small workspace objects.
    Uses three complementary signals:
      1. Stationary presence: centroid stddev < 8% of frame width over 10+ frames
      2. Track age:           person continuously tracked > 180 AI frames (~36s at FRAME_SKIP=6)
      3. Chair proximity:     person overlaps a chair detection from overhead

    person_states is a dict keyed by track_id:
      { "centroids": deque(maxlen=60), "age": int }
    It is mutated in-place by this function each call.
    """
    # Only use live (non-coasted) person detections for primary signals
    people = [d for d in detections if d["label"] == "person" and not d.get("coasted", False)]
    chairs = [d for d in detections if d["label"] in ["chair", "couch"]]

    if not people:
        return "Area Clear"

    stability_threshold = frame_width * 0.08   # 8% of frame width in pixels
    results = []

    for person in people:
        tid = person.get("id", 0)

        # Initialise state for new tracks
        if tid not in person_states:
            person_states[tid] = {
                "centroids": deque(maxlen=60),
                "age": 0,
            }

        state = person_states[tid]
        state["age"] += 1

        cx, cy = _centroid(person["bbox"])
        state["centroids"].append((cx, cy))

        centroids   = state["centroids"]
        age         = state["age"]
        stddev      = _centroid_stddev(centroids)

        is_stationary  = stddev < stability_threshold and len(centroids) >= 10
        long_presence  = age > 180        # ~36 s at FRAME_SKIP=6, 30fps
        near_chair     = any(is_nearby(person["bbox"], c["bbox"], proximity_ratio=0.5) for c in chairs)

        if is_stationary and long_presence:
            results.append("At Workstation")
        elif is_stationary and near_chair:
            results.append("Seated")
        elif is_stationary:
            results.append("Stationary")
        elif age < 45:
            results.append("Passing Through")   # ~9 s — probably just walking by
        else:
            results.append("Moving")

    # Prune stale states for tracks no longer in frame
    active_ids = {d.get("id") for d in detections if d["label"] == "person"}
    for tid in list(person_states.keys()):
        if tid not in active_ids:
            del person_states[tid]

    return max(set(results), key=results.count) if results else "Area Clear"


# ─── Zone: break_room ─────────────────────────────────────────────────────────

def _break_room_interaction(detections: list[dict]) -> str:
    """
    Break room / water cooler area.
    Any person present = on break; drink proximity adds specificity.
    """
    people = [d for d in detections if d["label"] == "person" and not d.get("coasted", False)]
    drinks = [d for d in detections if d["label"] in ["cup", "bottle"]]

    if not people:
        return "Break Room Clear"

    for person in people:
        if any(is_nearby(person["bbox"], d["bbox"]) for d in drinks):
            return "Break (Drinking)"

    return "On Break"


# ─── Zone: canteen ────────────────────────────────────────────────────────────

def _canteen_interaction(detections: list[dict]) -> str:
    """
    Cafeteria / canteen camera.
    Person near food utensils = at lunch; person near chair = seated in canteen.
    """
    people = [d for d in detections if d["label"] == "person" and not d.get("coasted", False)]
    food   = [d for d in detections if d["label"] in ["bowl", "fork", "spoon", "knife", "cup", "bottle"]]
    chairs = [d for d in detections if d["label"] in ["chair", "couch"]]

    if not people:
        return "Canteen Empty"

    for person in people:
        if any(is_nearby(person["bbox"], f["bbox"]) for f in food):
            return "At Lunch"
        if any(is_nearby(person["bbox"], c["bbox"]) for c in chairs):
            return "Seated in Canteen"

    return "In Canteen"


# ─── Public entry point ───────────────────────────────────────────────────────

def detect_interaction(
    detections: list[dict],
    scene: str = "other",
    zone_type: str = "desk",
    person_states: dict = None,
    frame_width: int = 640,
) -> str:
    """
    Zone-aware interaction detection.

    Args:
        detections:    Formatted detection dicts from the pipeline.
        scene:         Scene label from the ResNet classifier.
        zone_type:     "desk" | "overhead" | "break_room" | "canteen"
        person_states: Mutable dict for per-track centroid/age state (overhead only).
        frame_width:   AI frame width in pixels (used for stationary threshold).

    Returns:
        Human-readable interaction label string.
    """
    if zone_type == "overhead":
        return _overhead_interaction(detections, person_states or {}, frame_width)
    elif zone_type == "break_room":
        return _break_room_interaction(detections)
    elif zone_type == "canteen":
        return _canteen_interaction(detections)
    else:
        # "desk" is the default — preserves all original CAVA v1 behavior
        return _desk_interaction(detections, scene)
