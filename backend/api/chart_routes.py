"""
CAVA — Seaborn Chart API
Generates server-side matplotlib/seaborn charts and returns them as
base64-encoded PNG images via /api/charts/hourly and /api/charts/cameras.

These replace the Recharts bar-chart components in SceneUnderstanding.tsx
and Analytics.tsx so the plots look exactly like native seaborn output.
"""

import io
import base64
import os
from zoneinfo import ZoneInfo
from datetime import datetime

import matplotlib
matplotlib.use("Agg")   # non-interactive backend — no display needed
import matplotlib.pyplot as plt
import matplotlib.ticker as mticker
import seaborn as sns
import numpy as np

from fastapi import APIRouter, Depends
from fastapi.responses import Response
from sqlalchemy.orm import Session
from sqlalchemy import text

from db.connection import get_db

router = APIRouter(prefix="/api/charts")

# ── Shared style ──────────────────────────────────────────────────────────────
DARK_BG     = "#0F131D"
PANEL_BG    = "#0A0D14"
GRID_COLOR  = "#1F2937"
AXIS_COLOR  = "#6B7280"
TEXT_COLOR  = "#E5E7EB"
ACCENT_DARK = "#06B6D4"   # cyan-500
ACCENT_GLOW = "#0E7490"   # cyan-700

sns.set_theme(style="darkgrid")


def _tz() -> str:
    return os.getenv("DISPLAY_TIMEZONE", "Asia/Kolkata")


def _fig_to_png(fig) -> bytes:
    buf = io.BytesIO()
    fig.savefig(buf, format="png", dpi=150, bbox_inches="tight",
                facecolor=fig.get_facecolor())
    plt.close(fig)
    buf.seek(0)
    return buf.read()


def _dark_fig(w=8, h=3.4):
    """Create a figure with the CAVA dark theme applied."""
    fig, ax = plt.subplots(figsize=(w, h))
    fig.patch.set_facecolor(PANEL_BG)
    ax.set_facecolor(DARK_BG)
    ax.grid(color=GRID_COLOR, linewidth=0.6, linestyle="--", alpha=0.8)
    ax.tick_params(colors=AXIS_COLOR, labelsize=8)
    for spine in ax.spines.values():
        spine.set_edgecolor(GRID_COLOR)
    return fig, ax


# ── /api/charts/hourly ────────────────────────────────────────────────────────
@router.get("/hourly")
def chart_hourly(range: str = "24h", db: Session = Depends(get_db)):
    """
    Seaborn bar chart: detections per hour (24h) or per day (7d/30d).
    Returns PNG image bytes with Content-Type image/png.
    """
    from builtins import range as builtins_range

    intervals = {"24h": "24 hours", "7d": "7 days", "30d": "30 days"}
    interval  = intervals.get(range, "24 hours")

    local_tz = ZoneInfo(_tz())
    utc_tz   = ZoneInfo("UTC")

    if range == "24h":
        rows = db.execute(text(f"""
            SELECT
                date_trunc('hour', frame_time AT TIME ZONE 'UTC') AS bucket,
                COUNT(*) AS cnt
            FROM detections
            WHERE frame_time >= NOW() - INTERVAL '{interval}'
            GROUP BY bucket ORDER BY bucket
        """)).fetchall()

        buckets = {f"{h:02d}:00": 0 for h in builtins_range(24)}
        for r in rows:
            dt = r[0]
            if dt.tzinfo is None:
                dt = dt.replace(tzinfo=utc_tz)
            local = dt.astimezone(local_tz)
            key = f"{local.hour:02d}:00"
            buckets[key] = buckets.get(key, 0) + r[1]

        labels = list(buckets.keys())
        values = list(buckets.values())
        # X-axis: show every 2 hours
        tick_positions = list(builtins_range(0, 24, 2))
        tick_labels    = [labels[i] for i in tick_positions]

        fig, ax = _dark_fig(w=10, h=3.4)

        # Gradient colour: highlight bars with data
        palette = [ACCENT_DARK if v > 0 else "#1E3A4A" for v in values]
        bars = ax.bar(builtins_range(len(labels)), values, color=palette,
                      width=0.75, zorder=3, linewidth=0)

        # Glow effect on filled bars (duplicate bar, transparent, wider)
        for i, (v, c) in enumerate(zip(values, palette)):
            if v > 0:
                ax.bar(i, v, color=ACCENT_GLOW, width=1.0, zorder=2,
                       alpha=0.25, linewidth=0)

        ax.set_xticks(tick_positions)
        ax.set_xticklabels(tick_labels, color=AXIS_COLOR, fontsize=8, rotation=0)
        ax.yaxis.set_major_locator(mticker.MaxNLocator(integer=True, nbins=5))
        ax.tick_params(axis="y", colors=AXIS_COLOR, labelsize=8)
        ax.set_xlim(-0.5, 23.5)
        ax.set_ylabel("Detections", color=AXIS_COLOR, fontsize=8)
        ax.set_title(f"Hourly Activity — {_tz().split('/')[-1]} timezone",
                     color=TEXT_COLOR, fontsize=9, pad=8, loc="left")

        # Annotate peak bar
        if max(values) > 0:
            peak_i = values.index(max(values))
            ax.annotate(
                f"peak: {max(values)}",
                xy=(peak_i, max(values)),
                xytext=(peak_i, max(values) + max(values) * 0.05),
                ha="center", fontsize=7.5, color=ACCENT_DARK,
                arrowprops=dict(arrowstyle="->", color=ACCENT_DARK, lw=0.8),
            )

    else:
        # 7d / 30d — daily bars
        rows = db.execute(text(f"""
            SELECT
                date_trunc('day', frame_time AT TIME ZONE 'UTC') AS bucket,
                COUNT(*) AS cnt
            FROM detections
            WHERE frame_time >= NOW() - INTERVAL '{interval}'
            GROUP BY bucket ORDER BY bucket
        """)).fetchall()

        labels = []
        values = []
        for r in rows:
            dt = r[0]
            if dt.tzinfo is None:
                dt = dt.replace(tzinfo=utc_tz)
            local = dt.astimezone(local_tz)
            labels.append(local.strftime("%b %d"))
            values.append(r[1])

        if not labels:
            labels, values = ["No data"], [0]

        fig, ax = _dark_fig(w=10, h=3.4)
        palette = [ACCENT_DARK if v > 0 else "#1E3A4A" for v in values]
        ax.bar(builtins_range(len(labels)), values, color=palette,
               width=0.65, zorder=3, linewidth=0)
        ax.set_xticks(builtins_range(len(labels)))
        ax.set_xticklabels(labels, color=AXIS_COLOR, fontsize=8, rotation=20, ha="right")
        ax.yaxis.set_major_locator(mticker.MaxNLocator(integer=True, nbins=5))
        ax.tick_params(axis="y", colors=AXIS_COLOR, labelsize=8)
        ax.set_ylabel("Detections", color=AXIS_COLOR, fontsize=8)
        ax.set_title(f"Daily Activity ({range})", color=TEXT_COLOR, fontsize=9,
                     pad=8, loc="left")

    fig.tight_layout(pad=0.8)
    return Response(content=_fig_to_png(fig), media_type="image/png")


# ── /api/charts/cameras ───────────────────────────────────────────────────────
@router.get("/cameras")
def chart_cameras(range: str = "24h", db: Session = Depends(get_db)):
    """
    Horizontal seaborn bar chart: detections per camera.
    Returns PNG image bytes with Content-Type image/png.
    """
    intervals = {"24h": "24 hours", "7d": "7 days", "30d": "30 days"}
    interval  = intervals.get(range, "24 hours")

    rows = db.execute(text(f"""
        SELECT
            COALESCE(c.name, 'Camera ' || SUBSTRING(d.camera_id::text, 1, 8)) AS cam,
            COUNT(*) AS cnt
        FROM detections d
        LEFT JOIN cameras c ON c.id = d.camera_id
        WHERE d.frame_time >= NOW() - INTERVAL '{interval}'
        GROUP BY cam
        ORDER BY cnt DESC
        LIMIT 10
    """)).fetchall()

    if not rows:
        rows = [("No data", 0)]

    names  = [r[0] for r in rows]
    values = [r[1] for r in rows]
    total  = max(sum(values), 1)

    # Colour gradient: brighter = more detections
    norm    = plt.Normalize(vmin=0, vmax=max(values) or 1)
    palette = [plt.cm.cool(norm(v)) for v in values]

    fig, ax = _dark_fig(w=7, h=max(2.5, 0.55 * len(names)))

    bars = ax.barh(names[::-1], values[::-1], color=palette[::-1],
                   height=0.6, zorder=3, linewidth=0)

    # Percentage labels at end of each bar
    for bar, v in zip(bars, values[::-1]):
        pct = round(v / total * 100)
        ax.text(bar.get_width() + max(values) * 0.01, bar.get_y() + bar.get_height() / 2,
                f"{pct}%", va="center", ha="left", color=TEXT_COLOR, fontsize=7.5)

    ax.set_xlabel("Detections", color=AXIS_COLOR, fontsize=8)
    ax.set_title(f"Detections by Camera ({range})",
                 color=TEXT_COLOR, fontsize=9, pad=8, loc="left")
    ax.tick_params(axis="y", colors=TEXT_COLOR, labelsize=8)
    ax.tick_params(axis="x", colors=AXIS_COLOR, labelsize=7)
    ax.set_xlim(0, max(values) * 1.18 if max(values) > 0 else 1)

    fig.tight_layout(pad=0.8)
    return Response(content=_fig_to_png(fig), media_type="image/png")
