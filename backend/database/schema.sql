PRAGMA foreign_keys = ON;
PRAGMA journal_mode = WAL;
CREATE TABLE IF NOT EXISTS schema_migrations (version INTEGER PRIMARY KEY, applied_at TEXT DEFAULT CURRENT_TIMESTAMP);
INSERT OR IGNORE INTO schema_migrations(version) VALUES(1);
CREATE TABLE IF NOT EXISTS portal_sessions (
    id TEXT PRIMARY KEY, active_model TEXT, created_at TEXT DEFAULT CURRENT_TIMESTAMP,
    updated_at TEXT DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS devices (
    id TEXT PRIMARY KEY, name TEXT NOT NULL, updated_at TEXT DEFAULT CURRENT_TIMESTAMP
);
INSERT OR IGNORE INTO devices(id,name) VALUES('edge-01','SENTRIVA Edge CPU Reference');
CREATE TABLE IF NOT EXISTS video_sources (
    id TEXT PRIMARY KEY, session_id TEXT REFERENCES portal_sessions(id) ON DELETE CASCADE,
    data TEXT NOT NULL, created_at TEXT DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS model_versions (
    id TEXT PRIMARY KEY, data TEXT NOT NULL, updated_at TEXT DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS datasets (
    id TEXT PRIMARY KEY, data TEXT NOT NULL, created_at TEXT DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS inference_sessions (
    id TEXT PRIMARY KEY, session_id TEXT NOT NULL REFERENCES portal_sessions(id) ON DELETE CASCADE,
    device_id TEXT NOT NULL REFERENCES devices(id), model_id TEXT REFERENCES model_versions(id),
    mode TEXT NOT NULL, source_id TEXT NOT NULL, state TEXT NOT NULL,
    created_at TEXT DEFAULT CURRENT_TIMESTAMP, updated_at TEXT DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS configuration_versions (
    session_id TEXT NOT NULL REFERENCES portal_sessions(id) ON DELETE CASCADE,
    revision INTEGER NOT NULL, data TEXT NOT NULL, created_at TEXT DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY(session_id, revision)
);
CREATE TABLE IF NOT EXISTS calibration_profiles (
    session_id TEXT PRIMARY KEY REFERENCES portal_sessions(id) ON DELETE CASCADE,
    revision INTEGER NOT NULL, updated_at TEXT DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS calibration_points (
    session_id TEXT NOT NULL REFERENCES calibration_profiles(session_id) ON DELETE CASCADE,
    rank INTEGER NOT NULL, x REAL NOT NULL, y REAL NOT NULL, world_x REAL NOT NULL, world_y REAL NOT NULL,
    PRIMARY KEY(session_id,rank)
);
CREATE TABLE IF NOT EXISTS detection_zones (
    session_id TEXT NOT NULL REFERENCES portal_sessions(id) ON DELETE CASCADE,
    id TEXT NOT NULL, name TEXT NOT NULL, type TEXT NOT NULL, color TEXT NOT NULL,
    enabled INTEGER NOT NULL, updated_at TEXT DEFAULT CURRENT_TIMESTAMP, PRIMARY KEY(session_id,id)
);
CREATE TABLE IF NOT EXISTS zone_vertices (
    session_id TEXT NOT NULL, zone_id TEXT NOT NULL, rank INTEGER NOT NULL, x REAL NOT NULL, y REAL NOT NULL,
    PRIMARY KEY(session_id,zone_id,rank),
    FOREIGN KEY(session_id,zone_id) REFERENCES detection_zones(session_id,id) ON DELETE CASCADE
);
CREATE TABLE IF NOT EXISTS measurement_lines (
    session_id TEXT NOT NULL REFERENCES portal_sessions(id) ON DELETE CASCADE,
    id TEXT NOT NULL, data TEXT NOT NULL, updated_at TEXT DEFAULT CURRENT_TIMESTAMP, PRIMARY KEY(session_id,id)
);
CREATE TABLE IF NOT EXISTS event_rules (
    session_id TEXT NOT NULL REFERENCES portal_sessions(id) ON DELETE CASCADE,
    id TEXT NOT NULL, data TEXT NOT NULL, updated_at TEXT DEFAULT CURRENT_TIMESTAMP, PRIMARY KEY(session_id,id)
);
CREATE TABLE IF NOT EXISTS event_records (
    id TEXT PRIMARY KEY, session_id TEXT NOT NULL REFERENCES portal_sessions(id) ON DELETE CASCADE,
    run_id TEXT NOT NULL REFERENCES inference_sessions(id) ON DELETE CASCADE,
    camera_id TEXT NOT NULL REFERENCES devices(id), type TEXT NOT NULL, severity TEXT NOT NULL,
    mode TEXT NOT NULL, wall_time TEXT NOT NULL, expires_at TEXT NOT NULL, end_time REAL, data TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS event_scope_time ON event_records(session_id,wall_time DESC);
CREATE INDEX IF NOT EXISTS event_scope_type ON event_records(session_id,type,wall_time DESC);
CREATE INDEX IF NOT EXISTS event_expiration ON event_records(expires_at);
CREATE TABLE IF NOT EXISTS event_objects (
    event_id TEXT NOT NULL REFERENCES event_records(id) ON DELETE CASCADE,
    track_id INTEGER NOT NULL, data TEXT NOT NULL, PRIMARY KEY(event_id,track_id)
);
CREATE TABLE IF NOT EXISTS event_snapshots (
    event_id TEXT PRIMARY KEY REFERENCES event_records(id) ON DELETE CASCADE,
    content_type TEXT NOT NULL, content BLOB NOT NULL, created_at TEXT DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS benchmark_runs (
    id TEXT PRIMARY KEY, model_id TEXT NOT NULL REFERENCES model_versions(id),
    data TEXT NOT NULL, created_at TEXT DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS benchmark_metrics (
    run_id TEXT NOT NULL REFERENCES benchmark_runs(id) ON DELETE CASCADE,
    name TEXT NOT NULL, value REAL NOT NULL, PRIMARY KEY(run_id,name)
);
CREATE TABLE IF NOT EXISTS demo_scenarios (
    id TEXT PRIMARY KEY, data TEXT NOT NULL, updated_at TEXT DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS system_logs (
    id INTEGER PRIMARY KEY, session_id TEXT REFERENCES portal_sessions(id) ON DELETE CASCADE,
    level TEXT NOT NULL, message TEXT NOT NULL, created_at TEXT DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS system_logs_scope ON system_logs(session_id,id DESC);

CREATE TABLE IF NOT EXISTS geometry_profiles (
    session_id TEXT NOT NULL REFERENCES portal_sessions(id) ON DELETE CASCADE,
    source_scope TEXT NOT NULL, data TEXT NOT NULL, updated_at TEXT DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY(session_id,source_scope)
);
INSERT OR IGNORE INTO schema_migrations(version) VALUES(2);
