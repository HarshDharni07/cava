"""
CAVA — PostgreSQL Database Connection
Uses SQLAlchemy for ORM + psycopg2 as the driver.
Credentials are read from a .env file (never hardcoded).
"""

import os
import uuid
from sqlalchemy import create_engine, text
import urllib.parse
from sqlalchemy.orm import sessionmaker, declarative_base
from dotenv import load_dotenv

load_dotenv()

# Support direct DATABASE_URL or assemble from individual components safely
if os.getenv("DATABASE_URL"):
    DATABASE_URL = os.getenv("DATABASE_URL").strip()
    if DATABASE_URL.startswith("postgres://"):
        DATABASE_URL = DATABASE_URL.replace("postgres://", "postgresql+psycopg2://", 1)
    elif DATABASE_URL.startswith("postgresql://"):
        DATABASE_URL = DATABASE_URL.replace("postgresql://", "postgresql+psycopg2://", 1)
else:
    db_user = os.getenv("DB_USER", "postgres")
    db_password = urllib.parse.quote_plus(os.getenv("DB_PASSWORD", "postgres"))
    db_host = os.getenv("DB_HOST", "localhost")
    db_port = os.getenv("DB_PORT", "5432")
    db_name = os.getenv("DB_NAME", "cava")
    DATABASE_URL = f"postgresql+psycopg2://{db_user}:{db_password}@{db_host}:{db_port}/{db_name}"

engine = create_engine(DATABASE_URL, pool_pre_ping=True)
SessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)
Base = declarative_base()


def ensure_database():
    """
    Auto-create the target database if it doesn't exist.
    Connects to the 'postgres' system database (which always exists),
    checks whether our DB is present, and creates it if not.
    Called once at startup before ensure_schema().
    """
    try:
        # Extract the target DB name from DATABASE_URL (works whether URL came from
        # DATABASE_URL env var or was assembled from components)
        _target_db = DATABASE_URL.rsplit("/", 1)[-1].split("?")[0]

        # Build a URL pointing at the 'postgres' maintenance DB instead of target
        admin_url = DATABASE_URL.rsplit("/", 1)[0] + "/postgres"
        admin_engine = create_engine(
            admin_url,
            isolation_level="AUTOCOMMIT",   # CREATE DATABASE can't run inside a transaction
            pool_pre_ping=True,
        )
        with admin_engine.connect() as conn:
            exists = conn.execute(
                text("SELECT 1 FROM pg_database WHERE datname = :name"),
                {"name": _target_db},
            ).scalar()
            if not exists:
                conn.execute(text(f'CREATE DATABASE "{_target_db}"'))
                print(f"[DB] Created database '{_target_db}' automatically.")
            else:
                print(f"[DB] Database '{_target_db}' already exists.")
        admin_engine.dispose()
    except Exception as e:
        print(f"[DB] Could not auto-create database (will try to continue): {e}")


def ensure_schema():
    """Best-effort schema bootstrap for local development."""
    # Import ORM models so Base.metadata knows about every table.
    import db.models  # noqa: F401

    Base.metadata.create_all(bind=engine)

    with engine.begin() as conn:
        conn.execute(text("""
            CREATE TABLE IF NOT EXISTS cameras (
                id UUID PRIMARY KEY,
                name TEXT NOT NULL,
                type TEXT,
                status TEXT DEFAULT 'offline',
                location TEXT,
                fps INTEGER,
                created_at TIMESTAMPTZ DEFAULT NOW()
            );
        """))

        conn.execute(text("""
            CREATE TABLE IF NOT EXISTS scenes (
                id SERIAL PRIMARY KEY,
                camera_id UUID,
                label TEXT NOT NULL,
                environment TEXT,
                confidence FLOAT,
                detected_at TIMESTAMPTZ DEFAULT NOW()
            );
        """))

        conn.execute(text("""
            ALTER TABLE detections ADD COLUMN IF NOT EXISTS camera_id UUID;
            ALTER TABLE detections ADD COLUMN IF NOT EXISTS object_type VARCHAR(50);
            ALTER TABLE detections ADD COLUMN IF NOT EXISTS frame_time TIMESTAMPTZ;
        """))

        # Guard legacy migration UPDATEs by checking column existence first.
        def _col_exists(table: str, column: str) -> bool:
            r = conn.execute(text(
                "SELECT 1 FROM information_schema.columns WHERE table_name = :t AND column_name = :c"
            ), {"t": table, "c": column}).first()
            return bool(r)

        if _col_exists('detections', 'label') and _col_exists('detections', 'object_type'):
            conn.execute(text("""
                UPDATE detections
                SET object_type = label
                WHERE object_type IS NULL;
            """))

        if _col_exists('detections', 'timestamp') and _col_exists('detections', 'frame_time'):
            conn.execute(text("""
                UPDATE detections
                SET frame_time = timestamp
                WHERE frame_time IS NULL;
            """))

        conn.execute(text("""
            ALTER TABLE alerts ADD COLUMN IF NOT EXISTS camera_id UUID;
            ALTER TABLE alerts ADD COLUMN IF NOT EXISTS type VARCHAR(200);
            ALTER TABLE alerts ADD COLUMN IF NOT EXISTS status VARCHAR(20);
            ALTER TABLE alerts ADD COLUMN IF NOT EXISTS location TEXT;
            ALTER TABLE alerts ADD COLUMN IF NOT EXISTS detected_at TIMESTAMPTZ;
        """))

        if _col_exists('alerts', 'title') and _col_exists('alerts', 'type'):
            conn.execute(text("""
                UPDATE alerts
                SET type = title
                WHERE type IS NULL;
            """))

        if _col_exists('alerts', 'timestamp') and _col_exists('alerts', 'detected_at'):
            conn.execute(text("""
                UPDATE alerts
                SET detected_at = timestamp
                WHERE detected_at IS NULL;
            """))

        if _col_exists('alerts', 'resolved') and _col_exists('alerts', 'status'):
            conn.execute(text("""
                UPDATE alerts
                SET status = CASE WHEN resolved THEN 'resolved' ELSE 'active' END
                WHERE status IS NULL;
            """))

        # ── camera_config: persist camera settings in DB instead of .env ──────
        conn.execute(text("""
            CREATE TABLE IF NOT EXISTS camera_config (
                id              SERIAL PRIMARY KEY,
                source          TEXT NOT NULL DEFAULT '0',
                mode            TEXT NOT NULL DEFAULT 'laptop',
                wifi_ip         TEXT,
                zone_type       TEXT NOT NULL DEFAULT 'desk',
                yolo_confidence FLOAT DEFAULT 0.40,
                updated_at      TIMESTAMPTZ DEFAULT NOW()
            );
        """))

        # Seed from .env values on first boot (one-time migration)
        config_count = conn.execute(text("SELECT COUNT(*) FROM camera_config")).scalar() or 0
        if config_count == 0:
            env_source = os.getenv("CAMERA_SOURCE", "0").strip('"').strip("'")
            env_zone   = os.getenv("ZONE_TYPE", "desk")
            env_conf   = float(os.getenv("YOLO_CONFIDENCE", "0.40"))

            if env_source == "0" or env_source == "1":
                env_mode = "laptop"
            elif "localhost" in env_source:
                env_mode = "usb"
            else:
                env_mode   = "wifi"

            conn.execute(text("""
                INSERT INTO camera_config (source, mode, wifi_ip, zone_type, yolo_confidence)
                VALUES (:src, :mode, :ip, :zone, :conf)
            """), {
                "src":  env_source,
                "mode": env_mode,
                "ip":   None if env_mode != "wifi" else env_source.split("//")[1].split(":")[0],
                "zone": env_zone,
                "conf": env_conf,
            })
            print(f"[DB] camera_config seeded from .env: source={env_source}, mode={env_mode}")



def seed_demo_data():
    """Insert a small demo dataset when the DB is empty."""
    default_camera_id = uuid.UUID("11111111-1111-1111-1111-111111111111")
    track_ids = [
        uuid.UUID("aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa"),
        uuid.UUID("bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb"),
        uuid.UUID("cccccccc-cccc-cccc-cccc-cccccccccccc"),
    ]

    with engine.begin() as conn:
        camera_count = conn.execute(text("SELECT COUNT(*) FROM cameras")).scalar() or 0
        if camera_count == 0:
            conn.execute(text("""
                INSERT INTO cameras (id, name, type, status, location, fps, created_at)
                VALUES (:id, 'Camera 01 - Workspace Area', 'ip', 'online', 'Main Office', 30, NOW()),
                       (:id2, 'Camera 02 - Lobby', 'ip', 'online', 'Lobby', 25, NOW())
                ON CONFLICT (id) DO NOTHING;
            """), {"id": default_camera_id, "id2": uuid.UUID("22222222-2222-2222-2222-222222222222")})

        detections_count = conn.execute(text("SELECT COUNT(*) FROM detections")).scalar() or 0
        if detections_count == 0:
            conn.execute(text("""
                INSERT INTO tracks (id, camera_id, object_type, primary_interaction, start_time, end_time, duration_secs, status)
                VALUES
                  (:track1, :camera_id, 'person', 'Laptop Work', NOW() - INTERVAL '20 minutes', NOW() - INTERVAL '5 minutes', 900, 'active'),
                  (:track2, :camera_id, 'person', 'Phone Usage', NOW() - INTERVAL '11 minutes', NOW() - INTERVAL '3 minutes', 480, 'active'),
                  (:track3, :camera_id, 'book', 'Reading', NOW() - INTERVAL '4 minutes', NOW(), 240, 'active')
            """), {
                "camera_id": default_camera_id,
                "track1": track_ids[0],
                "track2": track_ids[1],
                "track3": track_ids[2],
            })

            conn.execute(text("""
                                INSERT INTO detections (camera_id, track_id, object_type, confidence, bbox, frame_time)
                VALUES
                  (:camera_id, :track1, 'person', 0.98, '[120,80,240,320]'::jsonb, NOW() - INTERVAL '20 minutes'),
                  (:camera_id, :track1, 'laptop', 0.96, '[260,120,380,260]'::jsonb, NOW() - INTERVAL '16 minutes'),
                  (:camera_id, :track2, 'person', 0.94, '[500,100,600,300]'::jsonb, NOW() - INTERVAL '11 minutes'),
                                    (:camera_id, NULL, 'chair', 0.89, '[80,220,180,340]'::jsonb, NOW() - INTERVAL '7 minutes'),
                  (:camera_id, :track3, 'book', 0.91, '[320,140,410,240]'::jsonb, NOW() - INTERVAL '4 minutes')
            """), {
                "camera_id": default_camera_id,
                "track1": track_ids[0],
                "track2": track_ids[1],
                "track3": track_ids[2],
            })

        scenes_count = conn.execute(text("SELECT COUNT(*) FROM scenes")).scalar() or 0
        if scenes_count == 0:
            conn.execute(text("""
                INSERT INTO scenes (camera_id, label, environment, confidence, detected_at)
                VALUES
                  (:camera_id, 'workspace', 'indoor', 0.98, NOW() - INTERVAL '20 minutes'),
                  (:camera_id, 'meeting', 'indoor', 0.92, NOW() - INTERVAL '11 minutes'),
                  (:camera_id, 'home', 'indoor', 0.88, NOW() - INTERVAL '4 minutes')
            """), {"camera_id": default_camera_id})

        alerts_count = conn.execute(text("SELECT COUNT(*) FROM alerts")).scalar() or 0

        # ── Stale-data guard: wipe and reseed if DB only has the old fake rows ──
        # The old schema seeded "Unrecognized Object Detected" / low-only rows.
        # Detect this and replace with realistic multi-severity demo data.
        stale = False
        if alerts_count > 0:
            sev_counts = conn.execute(text(
                "SELECT severity, COUNT(*) FROM alerts GROUP BY severity"
            )).fetchall()
            sevs = {r[0] for r in sev_counts}
            # Stale if ONLY 'low' (or only low+critical with the old critical row)
            old_types = conn.execute(text(
                "SELECT COUNT(*) FROM alerts WHERE type = 'Unrecognized Object Detected'"
            )).scalar() or 0
            if old_types > 0 or (sevs <= {'low', 'critical'} and alerts_count > 10):
                conn.execute(text("DELETE FROM alerts"))
                alerts_count = 0
                stale = True
                print("[DB] Stale alert seed detected — wiped and will reseed.")

        if alerts_count == 0:
            conn.execute(text("""
                INSERT INTO alerts (type, severity, message, status, detected_at)
                VALUES
                  -- CRITICAL — camera/system failure
                  ('Camera Feed Lost',            'critical',
                   'No objects detected for 5 minutes. Camera may be offline, blocked, or the pipeline stalled.',
                   'active',   NOW() - INTERVAL '2 hours 10 minutes'),

                  -- HIGH — behavioural overruns
                  ('Extended Screen Time Alert',  'high',
                   'Cumulative laptop usage has exceeded 3 hours without a break. Consider a screen rest.',
                   'active',   NOW() - INTERVAL '1 hour 30 minutes'),

                  ('Unusual Inactivity Detected', 'high',
                   'No user activity detected for 32 minutes (threshold: 30 min).',
                   'resolved', NOW() - INTERVAL '3 hours 45 minutes'),

                  ('Persistent Low Confidence',   'high',
                   'Average detection confidence below 35% for 4 consecutive minutes. Check camera lens and position.',
                   'active',   NOW() - INTERVAL '45 minutes'),

                  ('Extended Screen Time Alert',  'high',
                   'Cumulative laptop usage has exceeded 3 h 20 m without a break.',
                   'resolved', NOW() - INTERVAL '5 hours'),

                  -- MEDIUM — moderate concerns
                  ('High Phone Usage',            'medium',
                   'Phone usage accounts for 47% of session time (threshold: 40%). May indicate distraction.',
                   'active',   NOW() - INTERVAL '1 hour'),

                  ('Device Left Unattended',      'medium',
                   'Laptop is visible but no person detected for 6 minutes. Screen may be unlocked and unattended.',
                   'active',   NOW() - INTERVAL '20 minutes'),

                  ('High Phone Usage',            'medium',
                   'Phone usage accounts for 52% of session time (threshold: 40%).',
                   'resolved', NOW() - INTERVAL '4 hours 15 minutes'),

                  ('Device Left Unattended',      'medium',
                   'Laptop visible, no person for 8 minutes. Screen may be unlocked.',
                   'resolved', NOW() - INTERVAL '6 hours 30 minutes'),

                  -- LOW — informational
                  ('Monitoring Session Started',  'low',
                   'First person detected. CAVA is actively monitoring. Session started at 09:00 UTC.',
                   'resolved', NOW() - INTERVAL '8 hours'),

                  ('Monitoring Session Started',  'low',
                   'First person detected. CAVA is actively monitoring. Session started at 13:15 UTC.',
                   'resolved', NOW() - INTERVAL '4 hours 30 minutes')
            """))
            print(f"[DB] {'Re-seeded' if stale else 'Seeded'} alerts with multi-severity demo data.")


def get_db():
    """FastAPI dependency — yields a DB session and closes it when done."""
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()
