"""
CAVA — Alert Engine
Monitors interaction patterns over time and fires alerts when anomalies are detected.
Runs as part of the pipeline loop — called once per frame with real elapsed_secs.

Severity scale (no zone logic):
  critical → technical failure (camera offline, total detection loss)
  high     → sustained behavioural problem (inactivity, screen time overrun)
  medium   → moderate concern (phone overuse, device left unattended)
  low      → informational (session started, first person seen)
"""

from datetime import datetime, timedelta
from typing import Optional


# ── Thresholds (all configurable via __init__) ────────────────────────────────
_DEFAULT_INACTIVITY_MIN       = 30     # Rule 1 – no activity for N minutes
_DEFAULT_SCREEN_TIME_HRS      = 3      # Rule 2 – laptop use for N hours
_DEFAULT_PHONE_PCT            = 0.40   # Rule 3 – phone > N% of session
_DEFAULT_NO_DETECT_MIN        = 5      # Rule 4 – zero detections for N minutes → critical
_DEFAULT_LOW_CONF_MIN         = 3      # Rule 5 – avg confidence < threshold for N minutes
_DEFAULT_LOW_CONF_THRESHOLD   = 0.35   # Rule 5 – confidence below this is "too low"
_DEFAULT_UNATTENDED_MIN       = 5      # Rule 6 – device present, no person for N minutes


class AlertEngine:
    """
    Stateful alert engine. Called once per frame with the current interaction
    label and detection list. All 7 rules are purely behavioural — no zone IDs.

    Severity map
    ────────────
    critical  Rule 4 — Camera Offline / Total Detection Loss (5 min nothing)
    high      Rule 1 — Unusual Inactivity (30 min)
              Rule 2 — Extended Screen Time (3 h)
              Rule 5 — Persistent Low Confidence (camera dirty/blocked)
    medium    Rule 3 — High Phone Usage (>40 % session)
              Rule 6 — Device Left Unattended (laptop present, no person 5 min)
    low       Rule 7 — Session Started (first person seen — informational)
    """

    def __init__(
        self,
        inactivity_threshold_min: int   = _DEFAULT_INACTIVITY_MIN,
        screen_time_threshold_hours: int = _DEFAULT_SCREEN_TIME_HRS,
        phone_usage_threshold_pct: float = _DEFAULT_PHONE_PCT,
        no_detection_threshold_min: int  = _DEFAULT_NO_DETECT_MIN,
        low_conf_threshold_min: int      = _DEFAULT_LOW_CONF_MIN,
        low_conf_threshold: float        = _DEFAULT_LOW_CONF_THRESHOLD,
        unattended_threshold_min: int    = _DEFAULT_UNATTENDED_MIN,
    ):
        self.inactivity_threshold    = timedelta(minutes=inactivity_threshold_min)
        self.screen_time_threshold   = timedelta(hours=screen_time_threshold_hours)
        self.phone_usage_threshold   = phone_usage_threshold_pct
        self.no_detection_threshold  = timedelta(minutes=no_detection_threshold_min)
        self.low_conf_min            = timedelta(minutes=low_conf_threshold_min)
        self.low_conf_threshold      = low_conf_threshold
        self.unattended_threshold    = timedelta(minutes=unattended_threshold_min)

        # ── Session state ──────────────────────────────────────────────────
        self.session_start:       datetime = datetime.utcnow()
        self.last_activity_time:  datetime = datetime.utcnow()
        self.current_interaction: str      = "Idle"
        self.interaction_start:   datetime = datetime.utcnow()

        # ── Duration accumulators (seconds) ────────────────────────────────
        self.laptop_total_secs: float = 0.0
        self.phone_total_secs:  float = 0.0
        self.total_secs:        float = 0.0

        # ── Rule 4: Camera offline tracking ───────────────────────────────
        # Updated every frame regardless of AI skip
        self.last_detection_time: datetime = datetime.utcnow()
        # Whether the pipeline has EVER seen at least one detection
        self._ever_detected: bool = False

        # ── Rule 5: Low-confidence tracking ───────────────────────────────
        self._low_conf_start: Optional[datetime] = None   # when low-conf streak began

        # ── Rule 6: Unattended device tracking ────────────────────────────
        self._no_person_since: Optional[datetime] = None  # when person last seen

        # ── Rule 7: Session started ────────────────────────────────────────
        self._session_alert_fired: bool = False

        # ── Cooldown registry ──────────────────────────────────────────────
        self._fired_alerts: dict[str, datetime] = {}
        self._cooldown = timedelta(minutes=10)

    # ── Main update ───────────────────────────────────────────────────────────

    def update(
        self,
        interaction: str,
        detections: list[dict],
        elapsed_secs: float = 1.0,
        db_service=None,
        db=None,
    ) -> list[dict]:
        """
        Called once per pipeline frame. Returns a (possibly empty) list of
        alert dicts fired this frame.

        Args:
            interaction:  Current interaction label (e.g. 'Laptop Work')
            detections:   Detection list from YOLO+SORT this frame
            elapsed_secs: Real seconds since last call (fixed #10)
            db_service:   Optional — if provided, alerts are persisted to DB
            db:           SQLAlchemy session
        """
        now          = datetime.utcnow()
        new_alerts: list[dict] = []

        has_detections  = len(detections) > 0
        has_person      = any(d.get("label") == "person" for d in detections)
        has_workspace   = any(
            d.get("label") in {"laptop", "keyboard", "mouse", "monitor", "cell phone"}
            for d in detections
        )

        # ── Accumulate time ────────────────────────────────────────────────
        self.total_secs += elapsed_secs
        if interaction == "Laptop Work":
            self.laptop_total_secs += elapsed_secs
        elif interaction == "Phone Usage":
            self.phone_total_secs += elapsed_secs

        if interaction != "Unattended":
            self.last_activity_time = now

        # ── Update detection presence state ───────────────────────────────
        if has_detections:
            self.last_detection_time = now
            if not self._ever_detected:
                self._ever_detected = True

        # ── Update person presence state (Rule 6 & 7) ─────────────────────
        if has_person:
            self._no_person_since = None
        elif self._no_person_since is None and self._ever_detected:
            # Person just left (or wasn't there after first detection)
            self._no_person_since = now

        # ── Update confidence tracking (Rule 5) ───────────────────────────
        if has_detections:
            avg_conf = sum(d.get("confidence", 1.0) for d in detections) / len(detections)
            if avg_conf < self.low_conf_threshold:
                if self._low_conf_start is None:
                    self._low_conf_start = now
            else:
                self._low_conf_start = None   # confidence recovered
        else:
            self._low_conf_start = None       # no detections → not a low-conf issue

        # ═══════════════════════════════════════════════════════════════════
        # Rule 1 — Unusual Inactivity                              [HIGH]
        # ═══════════════════════════════════════════════════════════════════
        idle_duration = now - self.last_activity_time
        if idle_duration >= self.inactivity_threshold:
            a = self._maybe_fire(
                key="inactivity",
                severity="high",
                title="Unusual Inactivity Detected",
                message=(
                    f"No user activity detected for "
                    f"{int(idle_duration.total_seconds() // 60)} minutes "
                    f"(threshold: {int(self.inactivity_threshold.total_seconds() // 60)} min)."
                ),
                confidence=0.94,
                db_service=db_service, db=db,
            )
            if a: new_alerts.append(a)

        # ═══════════════════════════════════════════════════════════════════
        # Rule 2 — Extended Screen Time                            [HIGH]
        # ═══════════════════════════════════════════════════════════════════
        if timedelta(seconds=self.laptop_total_secs) >= self.screen_time_threshold:
            a = self._maybe_fire(
                key="screen_time",
                severity="high",
                title="Extended Screen Time Alert",
                message=(
                    f"Cumulative laptop use has exceeded "
                    f"{int(self.laptop_total_secs // 3600)}h "
                    f"{int((self.laptop_total_secs % 3600) // 60)}m. "
                    f"Consider a screen break."
                ),
                confidence=0.98,
                db_service=db_service, db=db,
            )
            if a: new_alerts.append(a)

        # ═══════════════════════════════════════════════════════════════════
        # Rule 3 — High Phone Usage                                [MEDIUM]
        # ═══════════════════════════════════════════════════════════════════
        if self.total_secs > 300:   # only after 5 min of data
            phone_pct = self.phone_total_secs / self.total_secs
            if phone_pct >= self.phone_usage_threshold:
                a = self._maybe_fire(
                    key="phone_usage",
                    severity="medium",
                    title="High Phone Usage",
                    message=(
                        f"Phone usage accounts for {phone_pct:.0%} of session time "
                        f"(threshold: {self.phone_usage_threshold:.0%}). "
                        f"This may indicate distraction."
                    ),
                    confidence=0.87,
                    db_service=db_service, db=db,
                )
                if a: new_alerts.append(a)

        # ═══════════════════════════════════════════════════════════════════
        # Rule 4 — Camera Offline / Total Detection Loss           [CRITICAL]
        # Only fires after the pipeline has processed at least one detection,
        # so it doesn't fire on cold-start before the camera warms up.
        # ═══════════════════════════════════════════════════════════════════
        if self._ever_detected:
            no_det_duration = now - self.last_detection_time
            if no_det_duration >= self.no_detection_threshold:
                a = self._maybe_fire(
                    key="camera_offline",
                    severity="critical",
                    title="Camera Feed Lost",
                    message=(
                        f"No objects have been detected for "
                        f"{int(no_det_duration.total_seconds() // 60)} minutes. "
                        f"The camera may be offline, blocked, or the pipeline may have stalled."
                    ),
                    confidence=0.99,
                    db_service=db_service, db=db,
                )
                if a: new_alerts.append(a)

        # ═══════════════════════════════════════════════════════════════════
        # Rule 5 — Persistent Low Confidence                       [HIGH]
        # Average detection confidence has been below threshold for several
        # consecutive minutes → camera may be dirty, mis-pointed, or obstructed.
        # ═══════════════════════════════════════════════════════════════════
        if self._low_conf_start is not None:
            low_conf_duration = now - self._low_conf_start
            if low_conf_duration >= self.low_conf_min:
                avg_c = sum(d.get("confidence", 0) for d in detections) / max(len(detections), 1)
                a = self._maybe_fire(
                    key="low_confidence",
                    severity="high",
                    title="Persistent Low Detection Confidence",
                    message=(
                        f"Average detection confidence has been below "
                        f"{int(self.low_conf_threshold * 100)}% for the past "
                        f"{int(low_conf_duration.total_seconds() // 60)} min "
                        f"(current avg: {int(avg_c * 100)}%). "
                        f"Check camera position and lens."
                    ),
                    confidence=0.91,
                    db_service=db_service, db=db,
                )
                if a: new_alerts.append(a)

        # ═══════════════════════════════════════════════════════════════════
        # Rule 6 — Device Left Unattended                          [MEDIUM]
        # Workspace object (laptop/keyboard) is visible but no person has
        # been detected for several minutes.
        # ═══════════════════════════════════════════════════════════════════
        if (
            has_workspace
            and not has_person
            and self._no_person_since is not None
        ):
            absent_duration = now - self._no_person_since
            if absent_duration >= self.unattended_threshold:
                a = self._maybe_fire(
                    key="unattended_device",
                    severity="medium",
                    title="Device Left Unattended",
                    message=(
                        f"A workspace device (laptop/keyboard) has been visible with no person "
                        f"present for {int(absent_duration.total_seconds() // 60)} min. "
                        f"Screen may be unlocked and unattended."
                    ),
                    confidence=0.89,
                    db_service=db_service, db=db,
                )
                if a: new_alerts.append(a)

        # ═══════════════════════════════════════════════════════════════════
        # Rule 7 — Session Started                                 [LOW]
        # Fires once when the first person is detected after the pipeline
        # starts. Informational — marks the start of a monitoring session.
        # ═══════════════════════════════════════════════════════════════════
        if has_person and not self._session_alert_fired:
            self._session_alert_fired = True
            a = self._maybe_fire(
                key="session_start",
                severity="low",
                title="Monitoring Session Started",
                message=(
                    f"First person detected. CAVA is now actively monitoring. "
                    f"Session started at {now.strftime('%H:%M:%S')} UTC."
                ),
                confidence=0.99,
                db_service=db_service, db=db,
            )
            if a: new_alerts.append(a)

        return new_alerts

    # ── Internal helpers ──────────────────────────────────────────────────────

    def _maybe_fire(
        self,
        key: str,
        severity: str,
        title: str,
        message: str,
        confidence: float,
        db_service=None,
        db=None,
    ) -> Optional[dict]:
        """
        Fire an alert only if the cooldown for this key has expired.
        Persists to DB if db_service + db are provided.
        """
        now        = datetime.utcnow()
        last_fired = self._fired_alerts.get(key)

        if last_fired and (now - last_fired) < self._cooldown:
            return None   # still cooling down

        self._fired_alerts[key] = now
        alert_dict = {
            "severity":   severity,
            "title":      title,
            "message":    message,
            "confidence": confidence,
            "time":       now.isoformat(),
        }

        if db_service and db:
            db_service.save_alert(db, severity, title, message, confidence)

        print(f"[AlertEngine] [{severity.upper()}] {title}")
        return alert_dict
