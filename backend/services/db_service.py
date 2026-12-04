"""
CAVA — Database Service
Handles all DB read/write logic. Imported by the pipeline and API routes.
"""

import os
from builtins import range as builtins_range
from datetime import datetime
from typing import Optional


# Display timezone for chart grouping queries (e.g. hourly activity).
# Reads DISPLAY_TIMEZONE from .env; defaults to Asia/Kolkata (IST).
# Evaluated fresh on every query so hot-reloads and late load_dotenv() calls
# are always respected.
def _tz() -> str:
    return os.getenv('DISPLAY_TIMEZONE', 'Asia/Kolkata')


from sqlalchemy.orm import Session
from sqlalchemy import func, desc, text

from db.models import Detection, Alert, Scene


class DBService:
    """Encapsulates all database operations for CAVA."""

    # ------------------------------------------------------------------ #
    # Write operations (called from pipeline)
    # ------------------------------------------------------------------ #

    def save_detections(self, db: Session, frame_data: dict, interaction: str = None):
        """
        Persist detections and scene snapshot from a single frame to the database.

        Key fixes applied here:
        - bbox is converted from numpy array → plain Python list before JSONB insert
          (numpy arrays are not JSON-serializable by SQLAlchemy → silent rollback)
        - Scene and detections use separate commits so a bad detection bbox never
          rolls back the scene row
        - Timestamps are made UTC-aware so PostgreSQL TIMESTAMPTZ stores correctly
        """
        from datetime import timezone as _tz
        scene_payload = frame_data.get("scene", {}) or {}
        scene_label      = scene_payload.get("label")
        scene_confidence = scene_payload.get("confidence")
        camera_id        = frame_data.get("camera_id")

        # Build a UTC-aware timestamp (avoids ambiguity with PostgreSQL session TZ)
        raw_ts = frame_data.get("timestamp", "")
        try:
            ts = datetime.fromisoformat(raw_ts)
        except (ValueError, TypeError):
            ts = datetime.utcnow()
        if ts.tzinfo is None:
            ts = ts.replace(tzinfo=_tz.utc)

        # ── Scene snapshot (committed on its own so it's never blocked by detection errors) ──
        if scene_label:
            try:
                db.add(Scene(
                    camera_id=camera_id,
                    label=str(scene_label),
                    environment=scene_payload.get("environment"),
                    confidence=float(scene_confidence) if scene_confidence is not None else None,
                    detected_at=ts,
                ))
                db.commit()
            except Exception as e:
                db.rollback()
                print(f"[DB] Scene save error: {e}")

        # ── Detections (each committed individually to skip bad rows) ──
        for det in frame_data.get("detections", []):
            try:
                raw_bbox = det.get("bbox")
                # Convert numpy array / any iterable to a plain Python list of floats
                if raw_bbox is not None:
                    bbox = [float(v) for v in raw_bbox]
                else:
                    bbox = None

                db.add(Detection(
                    camera_id=camera_id,
                    track_id=None,
                    object_type=str(det.get("label", "unknown")),
                    confidence=float(det.get("confidence", 0)),
                    bbox=bbox,
                    interaction=interaction,
                    frame_time=ts,
                ))
                db.commit()
            except Exception as e:
                db.rollback()
                print(f"[DB] Detection save error ({det.get('label')}): {e}")


    def save_alert(self, db: Session, severity: str, title: str, message: str, confidence: Optional[float] = None):
        """Persist a new alert to the database."""
        alert = Alert(
            type=title,
            severity=severity,
            message=message,
            status="active",
        )
        db.add(alert)
        db.commit()
        db.refresh(alert)
        return alert

    # ------------------------------------------------------------------ #
    # Read operations (called by API routes)
    # ------------------------------------------------------------------ #

    def get_detections(self, db: Session, page: int = 1, per_page: int = 20, scene: Optional[str] = None, date_filter: Optional[str] = None) -> dict:
        """Paginated detection history for Detections.tsx."""
        query = db.query(Detection).order_by(desc(Detection.frame_time))

        # Filter by object type — the 'scene' param name is kept for API compat,
        # but it filters on object_type (the YOLO class label, e.g. 'person').
        if scene and scene.lower() not in ("all", "all types", ""):
            query = query.filter(Detection.object_type == scene.lower())

        if date_filter:
            try:
                target_date = datetime.strptime(date_filter, "%Y-%m-%d").date()
                query = query.filter(func.date(Detection.frame_time) == target_date)
            except ValueError:
                pass

        total = query.count()
        items = query.offset((page - 1) * per_page).limit(per_page).all()

        return {
            "total": total,
            "page": page,
            "per_page": per_page,
            "items": [self._detection_to_dict(d) for d in items],
        }

    def get_summary(self, db: Session) -> dict:
        """KPI summary for Overview.tsx and Detections.tsx."""
        today_start = datetime.utcnow().replace(hour=0, minute=0, second=0, microsecond=0)

        total_today = db.query(func.count(Detection.id))\
            .filter(Detection.frame_time >= today_start).scalar() or 0

        total_all_time = db.query(func.count(Detection.id)).scalar() or 0

        people_count = db.query(func.count(func.distinct(Detection.track_id)))\
            .filter(Detection.object_type == "person", Detection.frame_time >= today_start).scalar() or 0

        alerts_today = db.query(func.count(Alert.id))\
            .filter(Alert.detected_at >= today_start).scalar() or 0

        latest_scene = db.query(Scene.label)\
            .order_by(desc(Scene.detected_at)).first()
        current_scene = latest_scene[0] if latest_scene else "unknown"

        avg_conf_raw = db.query(func.avg(Detection.confidence))\
            .filter(Detection.frame_time >= today_start).scalar()
        avg_confidence = round(float(avg_conf_raw) * 100, 1) if avg_conf_raw else 0.0

        last_det = db.query(Detection.frame_time)\
            .order_by(desc(Detection.frame_time)).first()
        last_detection = last_det[0].isoformat() if last_det else None

        return {
            "interactions_today": total_today,
            "total_all_time":     total_all_time,
            "active_people":      people_count,
            "alerts_today":       alerts_today,
            "current_scene":      current_scene,
            "avg_confidence":     avg_confidence,
            "last_detection":     last_detection,
        }

    # ── Analytics helper ─────────────────────────────────────────────────────
    @staticmethod
    def _range_to_interval(range: str) -> str:
        return {"24h": "24 hours", "7d": "7 days", "30d": "30 days"}.get(range, "24 hours")

    def get_hourly_activity(self, db: Session, range: str = "24h") -> list:
        """Hourly (24h) or daily (7d/30d) detection counts for the line chart.
        Timezone conversion is done in Python (zoneinfo) so it always works
        regardless of when load_dotenv() ran relative to this module's import.
        """
        from zoneinfo import ZoneInfo
        interval = self._range_to_interval(range)
        _range = builtins_range
        tz_name = os.getenv('DISPLAY_TIMEZONE', 'Asia/Kolkata')

        if range == "24h":
            # Fetch raw UTC hour-buckets from Postgres — no tz conversion in SQL
            rows = db.execute(text(f"""
                SELECT
                    date_trunc('hour', frame_time AT TIME ZONE 'UTC') AS bucket,
                    COUNT(*) AS cnt
                FROM detections
                WHERE frame_time >= NOW() - INTERVAL '{interval}'
                GROUP BY bucket
                ORDER BY bucket
            """)).fetchall()

            # Convert each UTC bucket to local time in Python
            local_tz = ZoneInfo(tz_name)
            utc_tz   = ZoneInfo('UTC')
            buckets  = {f"{h:02d}:00": 0 for h in _range(24)}
            for r in rows:
                dt_utc = r[0]
                if dt_utc.tzinfo is None:
                    dt_utc = dt_utc.replace(tzinfo=utc_tz)
                dt_local = dt_utc.astimezone(local_tz)
                key = f"{dt_local.hour:02d}:00"
                buckets[key] = buckets.get(key, 0) + r[1]

            return [
                {"time": k, "hour": k, "count": v, "interactions": v}
                for k, v in buckets.items()
            ]
        else:
            # Daily buckets — convert date in Python too
            rows = db.execute(text(f"""
                SELECT
                    date_trunc('day', frame_time AT TIME ZONE 'UTC') AS bucket,
                    COUNT(*) AS cnt
                FROM detections
                WHERE frame_time >= NOW() - INTERVAL '{interval}'
                GROUP BY bucket
                ORDER BY bucket
            """)).fetchall()
            local_tz = ZoneInfo(tz_name)
            utc_tz   = ZoneInfo('UTC')
            result = []
            for r in rows:
                dt_utc = r[0]
                if dt_utc.tzinfo is None:
                    dt_utc = dt_utc.replace(tzinfo=utc_tz)
                dt_local = dt_utc.astimezone(local_tz)
                result.append({
                    "time": dt_local.strftime("%b %d"), "hour": dt_local.strftime("%b %d"),
                    "count": r[1], "interactions": r[1],
                })
            return result


    def get_scene_distribution(self, db: Session, range: str = "7d") -> list:
        """Scene percentage breakdown for Analytics.tsx pie chart."""
        interval = self._range_to_interval(range)
        rows = db.execute(text(f"""
            SELECT label, COUNT(*) AS count
            FROM scenes
            WHERE label IS NOT NULL
              AND detected_at >= NOW() - INTERVAL '{interval}'
            GROUP BY label
        """)).fetchall()

        total = sum(r[1] for r in rows)
        if total == 0:
            return []

        colors = {
            "workspace": "#22C55E",
            "meeting":   "#06B6D4",
            "home":      "#A78BFA",
            "public":    "#F59E0B",
            "break":     "#EC4899",
            "other":     "#6B7280",
        }
        return [
            {
                "name":  r[0],
                "value": round((r[1] / total) * 100),
                "count": r[1],
                "color": colors.get(r[0], "#6B7280"),
            }
            for r in sorted(rows, key=lambda x: x[1], reverse=True)
        ]

    def get_object_distribution(self, db: Session, range: str = "24h") -> list:
        """
        Detected object type breakdown.
        Primary CAVA objects (person + workspace items) are shown individually.
        Everything else (bottle, bowl, cup, vase …) is collapsed into a single
        'misc' bucket so the chart stays clean and meaningful.
        """
        # Objects that deserve their own slice in the chart
        PRIMARY = {
            "person", "laptop", "keyboard", "mouse", "monitor",
            "chair", "book", "cell phone",
        }
        COLORS = {
            "person":     "#06B6D4",
            "laptop":     "#3B82F6",
            "keyboard":   "#8B5CF6",
            "mouse":      "#A78BFA",
            "monitor":    "#22C55E",
            "chair":      "#F59E0B",
            "book":       "#EC4899",
            "cell phone": "#F97316",
            "misc":       "#6B7280",
        }

        interval = self._range_to_interval(range)
        rows = db.execute(text(f"""
            SELECT object_type, COUNT(*) AS count
            FROM detections
            WHERE frame_time >= NOW() - INTERVAL '{interval}'
              AND object_type IS NOT NULL
            GROUP BY object_type
            ORDER BY count DESC
        """)).fetchall()

        if not rows:
            return []

        # Bucket rows into primary + misc
        buckets: dict[str, int] = {}
        for r in rows:
            label = (r[0] or "unknown").lower()
            if label in PRIMARY:
                buckets[label] = buckets.get(label, 0) + r[1]
            else:
                buckets["misc"] = buckets.get("misc", 0) + r[1]

        total = sum(buckets.values()) or 1

        # Sort: primary first by count, misc always last
        def sort_key(item):
            name, cnt = item
            return (name == "misc", -cnt)

        result = []
        for name, cnt in sorted(buckets.items(), key=sort_key):
            pct = round(cnt / total * 100)
            result.append({
                "name":       name,
                "count":      cnt,
                "percentage": pct,
                "value":      pct,   # alias for Recharts dataKey="value"
                "color":      COLORS.get(name, "#6B7280"),
            })
        return result




    def get_camera_distribution(self, db: Session, range: str = "24h") -> list:
        """Detection counts grouped by camera name, filtered by time range."""
        interval = self._range_to_interval(range)
        rows = db.execute(text(f"""
            SELECT
                COALESCE(c.name, 'Unknown (' || d.camera_id::text || ')') AS camera_name,
                COUNT(*) AS count
            FROM detections d
            LEFT JOIN cameras c ON c.id = d.camera_id
            WHERE d.frame_time >= NOW() - INTERVAL '{interval}'
            GROUP BY camera_name
            ORDER BY count DESC
            LIMIT 10
        """)).fetchall()
        return [{"camera": r[0], "count": r[1]} for r in rows]

    def get_analytics_summary(self, db: Session, range: str = "24h") -> dict:
        """KPI summary for Analytics.tsx top cards."""
        interval = self._range_to_interval(range)
        total_dets = db.execute(text(f"""
            SELECT COUNT(*) FROM detections
            WHERE frame_time >= NOW() - INTERVAL '{interval}'
        """)).scalar() or 0

        unique_objects = db.execute(text(f"""
            SELECT COUNT(DISTINCT object_type) FROM detections
            WHERE frame_time >= NOW() - INTERVAL '{interval}'
        """)).scalar() or 0

        avg_conf = db.execute(text(f"""
            SELECT AVG(confidence) FROM detections
            WHERE frame_time >= NOW() - INTERVAL '{interval}'
        """)).scalar()
        avg_conf_pct = round(float(avg_conf) * 100, 1) if avg_conf else 0.0

        active_alerts = db.execute(text(
            "SELECT COUNT(*) FROM alerts WHERE status = 'active'"
        )).scalar() or 0

        cameras_active = db.execute(text(
            "SELECT COUNT(*) FROM cameras WHERE status = 'online'"
        )).scalar() or 0

        # Dominant scene in range
        dominant_scene_row = db.execute(text(f"""
            SELECT label, COUNT(*) AS cnt
            FROM scenes
            WHERE detected_at >= NOW() - INTERVAL '{interval}'
              AND label IS NOT NULL
            GROUP BY label ORDER BY cnt DESC LIMIT 1
        """)).first()
        dominant_scene = dominant_scene_row[0] if dominant_scene_row else "unknown"

        return {
            "total_detections": total_dets,
            "unique_object_types": unique_objects,
            "avg_confidence": avg_conf_pct,
            "active_alerts": active_alerts,
            "cameras_active": cameras_active,
            "dominant_scene": dominant_scene,
        }

    def get_recent_scenes(self, db: Session, page: int = 1, limit: int = 10) -> dict:
        """
        Return paginated scene TRANSITIONS — rows where the label changed from the
        previous row. Uses a LAG window so consecutive identical saves are collapsed,
        giving the UI meaningful change events instead of identical cards.
        Returns {total, page, per_page, items}.
        """
        from datetime import timezone as _tz, timedelta as _td

        offset = (page - 1) * limit

        # Count total transitions today (for pagination controls)
        total = db.execute(text("""
            SELECT COUNT(*) FROM (
                SELECT label,
                       LAG(label) OVER (ORDER BY detected_at) AS prev_label
                FROM scenes
                WHERE detected_at >= NOW() - INTERVAL '24 hours'
            ) t
            WHERE label IS DISTINCT FROM prev_label
        """)).scalar() or 0

        rows = db.execute(text("""
            SELECT id, label, environment, confidence, detected_at
            FROM (
                SELECT id, label, environment, confidence, detected_at,
                       LAG(label) OVER (ORDER BY detected_at) AS prev_label
                FROM scenes
                WHERE detected_at >= NOW() - INTERVAL '24 hours'
            ) t
            WHERE label IS DISTINCT FROM prev_label
            ORDER BY detected_at DESC
            LIMIT :limit OFFSET :offset
        """), {"limit": limit, "offset": offset}).fetchall()

        items = []
        for row in rows:
            obj_count = 0
            if row[4]:
                dt = row[4]
                if dt.tzinfo is None:
                    dt = dt.replace(tzinfo=_tz.utc)
                lo = (dt - _td(seconds=30)).isoformat()
                hi = (dt + _td(seconds=30)).isoformat()
                obj_count = db.execute(text(
                    "SELECT COUNT(*) FROM detections "
                    "WHERE frame_time BETWEEN CAST(:lo AS timestamptz) AND CAST(:hi AS timestamptz)"
                ), {"lo": lo, "hi": hi}).scalar() or 0

            dt_str = None
            if row[4]:
                dt = row[4]
                if dt.tzinfo is None:
                    dt = dt.replace(tzinfo=_tz.utc)
                dt_str = dt.strftime("%Y-%m-%dT%H:%M:%SZ")

            items.append({
                "id":           row[0],
                "label":        row[1],
                "environment":  row[2],
                "confidence":   round(float(row[3] or 0) * 100, 1),
                "object_count": int(obj_count),
                "detected_at":  dt_str,
            })

        return {"total": total, "page": page, "per_page": limit, "items": items}

    def get_scene_stats(self, db: Session) -> dict:
        """KPIs + auto-generated insights for SceneUnderstanding.tsx."""
        today_start = datetime.utcnow().replace(hour=0, minute=0, second=0, microsecond=0)

        analyzed   = db.execute(text("SELECT COUNT(*) FROM scenes WHERE detected_at >= :t"),
                                {"t": today_start}).scalar() or 0
        distinct   = db.execute(text("SELECT COUNT(DISTINCT label) FROM scenes WHERE detected_at >= :t"),
                                {"t": today_start}).scalar() or 0
        avg_c_raw  = db.execute(text("SELECT AVG(confidence) FROM scenes WHERE detected_at >= :t"),
                                {"t": today_start}).scalar()
        avg_conf   = round(float(avg_c_raw or 0) * 100, 1)

        # Scene transitions (label changes between consecutive rows)
        transitions = db.execute(text("""
            SELECT COUNT(*) FROM (
                SELECT label,
                       LAG(label) OVER (ORDER BY detected_at) AS prev_label
                FROM scenes
                WHERE detected_at >= :t
            ) t WHERE label IS DISTINCT FROM prev_label AND prev_label IS NOT NULL
        """), {"t": today_start}).scalar() or 0

        # Most common scene label today
        top_row = db.execute(text("""
            SELECT label, COUNT(*) AS cnt FROM scenes
            WHERE detected_at >= :t GROUP BY label ORDER BY cnt DESC LIMIT 1
        """), {"t": today_start}).first()

        # Most detected object type today
        top_obj = db.execute(text("""
            SELECT object_type, COUNT(*) AS cnt FROM detections
            WHERE frame_time >= :t GROUP BY object_type ORDER BY cnt DESC LIMIT 1
        """), {"t": today_start}).first()

        # Detection rate (detections per minute today)
        det_count = db.execute(text("SELECT COUNT(*) FROM detections WHERE frame_time >= :t"),
                               {"t": today_start}).scalar() or 0
        elapsed_mins = max(1, (datetime.utcnow() - today_start).total_seconds() / 60)
        det_rate = round(det_count / elapsed_mins, 1)

        # Build insight strings from real data
        insights = []
        if top_row:
            insights.append(f"Most common scene today: '{top_row[0].title()}' ({top_row[1]} snapshots)")
        if avg_conf > 0:
            level = "high" if avg_conf >= 75 else "moderate" if avg_conf >= 55 else "low"
            insights.append(f"Scene classification confidence is {level} at {avg_conf}% average")
        if top_obj:
            insights.append(f"Most detected object: '{top_obj[0]}' ({top_obj[1]} detections today)")
        if det_rate > 0:
            insights.append(f"Detection rate: {det_rate} objects/min since midnight")
        if transitions > 0:
            insights.append(f"{transitions} scene transition{'s' if transitions != 1 else ''} detected today")
        if not insights:
            insights.append("No scene data collected yet — start the monitoring pipeline.")

        return {
            "analyzed_today":  analyzed,
            "distinct_scenes": distinct,
            "avg_confidence":  avg_conf,
            "scene_changes":   transitions,
            "insights":        insights,
        }


    def get_tracking_summary(self, db: Session) -> dict:
        today_start = datetime.utcnow().replace(hour=0, minute=0, second=0, microsecond=0)

        # Hourly chart — IST timezone
        tracking_rows = db.execute(text(f"""
            SELECT
                date_trunc('hour', frame_time AT TIME ZONE 'UTC' AT TIME ZONE '{_tz()}') AS hour,
                COUNT(DISTINCT track_id) AS tracks
            FROM detections
            WHERE track_id IS NOT NULL
              AND frame_time >= NOW() - INTERVAL '24 hours'
            GROUP BY hour
            ORDER BY hour
        """)).fetchall()

        tracking_over_time = [
            {"time": str(int(r[0].hour)).zfill(2) + ":00", "tracks": r[1]}
            for r in tracking_rows
        ]

        # Object type breakdown
        type_rows = db.execute(text("""
            SELECT object_type, COUNT(DISTINCT track_id) AS count
            FROM detections
            WHERE track_id IS NOT NULL
              AND frame_time >= NOW() - INTERVAL '24 hours'
            GROUP BY object_type
        """)).fetchall()

        total_tracks = sum(r[1] for r in type_rows)
        tracker_types = [
            {
                "name":  r[0] or "unknown",
                "value": round((r[1] / total_tracks) * 100) if total_tracks else 0,
            }
            for r in type_rows
        ]

        # Active tracks in last 10 minutes
        active_rows = db.execute(text("""
            SELECT track_id, object_type,
                   MIN(frame_time) AS start_time,
                   MAX(frame_time) AS end_time,
                   AVG(confidence) AS avg_conf
            FROM detections
            WHERE track_id IS NOT NULL
              AND frame_time >= NOW() - INTERVAL '10 minutes'
            GROUP BY track_id, object_type
            ORDER BY end_time DESC
            LIMIT 10
        """)).fetchall()

        active_tracks = []
        total_dur = 0.0
        for r in active_rows:
            dur = (r[3] - r[2]).total_seconds() if r[2] and r[3] else 0
            total_dur += dur
            active_tracks.append({
                "id":         str(r[0]),
                "type":       r[1] or "unknown",
                "duration":   dur,
                "confidence": round(float(r[4] or 0) * 100, 1),
            })

        # KPI values
        avg_dur = (total_dur / len(active_tracks)) if active_tracks else 0
        avg_conf_row = db.execute(text("""
            SELECT AVG(confidence) FROM detections
            WHERE track_id IS NOT NULL AND frame_time >= :today
        """), {"today": today_start}).scalar()
        track_accuracy = round(float(avg_conf_row or 0) * 100, 1)

        return {
            "tracking_over_time": tracking_over_time,
            "tracker_types":      tracker_types,
            "active_tracks":      active_tracks,
            "kpi": {
                "active_count":   len(active_tracks),
                "total_today":    total_tracks,
                "avg_duration":   f"{int(avg_dur//60)}m {int(avg_dur%60)}s" if avg_dur else "—",
                "track_accuracy": f"{track_accuracy}%" if track_accuracy else "—",
            },
        }

    def get_alerts(self, db: Session, resolved: bool = False, severity: Optional[str] = None) -> list:
        """Active or resolved alerts for Alerts.tsx, optionally filtered by severity."""
        if resolved:
            query = db.query(Alert).filter(Alert.status == "resolved")
        else:
            query = db.query(Alert).filter(Alert.status != "resolved")

        if severity:
            query = query.filter(Alert.severity == severity.lower())

        items = query.order_by(desc(Alert.detected_at)).limit(50).all()
        return [self._alert_to_dict(a) for a in items]

    # ------------------------------------------------------------------ #
    # Helpers
    # ------------------------------------------------------------------ #

    def _detection_to_dict(self, d: Detection) -> dict:
        timestamp = getattr(d, "frame_time", None)
        confidence = getattr(d, "confidence", None)
        return {
            "id":          f"DET-{d.id:04d}",
            "time":        timestamp.strftime("%H:%M:%S") if timestamp is not None else "",
            "label":       d.object_type or "unknown",
            "scene":       "unknown",
            "confidence":  int(float(confidence or 0) * 100),
            "track_id":    d.track_id,
            "bbox":        d.bbox,
            "camera_id":   d.camera_id,
        }

    def _alert_to_dict(self, a: Alert) -> dict:
        timestamp = getattr(a, "detected_at", None)
        return {
            "id":       a.id,
            "severity": a.severity,
            "type":     a.type,
            "message":  a.message,
            "status":   a.status,
            "time":     timestamp.strftime("%H:%M") if timestamp is not None else "",
        }


# Singleton instance
db_service = DBService()
