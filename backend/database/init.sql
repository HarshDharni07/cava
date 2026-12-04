-- CAVA PostgreSQL Schema
-- Run this once to set up the database.
-- Usage: psql -U postgres -d cava -f init.sql

CREATE TABLE IF NOT EXISTS detections (
    id            SERIAL PRIMARY KEY,
    timestamp     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    frame_id      INTEGER,
    label         VARCHAR(50) NOT NULL,
    confidence    FLOAT NOT NULL,
    track_id      INTEGER,
    bbox          JSONB,
    scene         VARCHAR(50),
    interaction   VARCHAR(100),
    duration_ms   INTEGER
);

-- Performance indexes
CREATE INDEX IF NOT EXISTS idx_detections_timestamp ON detections(timestamp DESC);
CREATE INDEX IF NOT EXISTS idx_detections_label     ON detections(label);
CREATE INDEX IF NOT EXISTS idx_detections_scene     ON detections(scene);
CREATE INDEX IF NOT EXISTS idx_detections_track_id  ON detections(track_id);

-- Alerts table (Day 5)
CREATE TABLE IF NOT EXISTS alerts (
    id          SERIAL PRIMARY KEY,
    timestamp   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    severity    VARCHAR(10) NOT NULL CHECK (severity IN ('high', 'medium', 'low')),
    title       VARCHAR(200) NOT NULL,
    message     TEXT NOT NULL,
    confidence  FLOAT,
    resolved    BOOLEAN DEFAULT FALSE
);

CREATE INDEX IF NOT EXISTS idx_alerts_timestamp ON alerts(timestamp DESC);
CREATE INDEX IF NOT EXISTS idx_alerts_severity  ON alerts(severity);
