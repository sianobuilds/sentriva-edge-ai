from contextlib import contextmanager
from datetime import datetime, timedelta, timezone
import json
import sqlite3
from pathlib import Path

from backend.schemas.config import Configuration


def encode(value):
    return json.dumps(value, ensure_ascii=False, separators=(",", ":"))


class Store:
    def __init__(self, path):
        self.path = path
        with self.connect() as db:
            db.executescript(Path(__file__).with_name("schema.sql").read_text())
            db.execute("UPDATE inference_sessions SET state='interrupted' WHERE state IN ('running','paused')")
            unfinished = db.execute(
                "SELECT event_records.id, event_records.data FROM event_records JOIN inference_sessions "
                "ON inference_sessions.id=event_records.run_id "
                "WHERE inference_sessions.state='interrupted' AND event_records.end_time IS NULL"
            )
            for row in unfinished:
                event = json.loads(row["data"])
                if event["state"] == "ACTIVE":
                    event.update(state="INTERRUPTED", reason="PROCESS_INTERRUPTED")
                    db.execute("UPDATE event_records SET data=? WHERE id=?", (encode(event), row["id"]))

    @contextmanager
    def connect(self):
        db = sqlite3.connect(self.path, timeout=5)
        db.row_factory = sqlite3.Row
        db.execute("PRAGMA foreign_keys=ON")
        try:
            with db:
                yield db
        finally:
            db.close()

    def query(self, statement, parameters=()):
        with self.connect() as db:
            return db.execute(statement, parameters).fetchall()

    def execute(self, statement, parameters=()):
        with self.connect() as db:
            db.execute(statement, parameters)

    def ensure_session(self, session):
        self.execute("INSERT OR IGNORE INTO portal_sessions(id) VALUES(?)", (session,))
        self.execute("UPDATE portal_sessions SET updated_at=CURRENT_TIMESTAMP WHERE id=? AND "
                     "updated_at < datetime('now','-10 minutes')", (session,))

    def config(self, session):
        row = self.query("SELECT data FROM configuration_versions WHERE session_id=? ORDER BY revision DESC LIMIT 1", (session,))
        return Configuration.model_validate_json(row[0]["data"]) if row else Configuration()

    def geometry(self, session, source):
        records = self.query("SELECT data FROM geometry_profiles WHERE session_id=? AND source_scope=?", (session, source))
        return json.loads(records[0]["data"]) if records else {"calibration": [], "zones": [], "lines": [],
                                                              "forklift_anchor": [.5, 1.]}

    def save_config(self, session, config):
        data = config.model_dump(mode="json")
        with self.connect() as db:
            db.execute("BEGIN IMMEDIATE")
            last = db.execute("SELECT COALESCE(MAX(revision),0) FROM configuration_versions WHERE session_id=?",
                              (session,)).fetchone()[0]
            data["revision"] = last + 1
            db.execute("INSERT INTO configuration_versions(session_id,revision,data) VALUES(?,?,?)",
                       (session, data["revision"], encode(data)))
            geometry = {key: data[key] for key in ("calibration", "zones", "lines", "forklift_anchor")}
            db.execute("INSERT INTO geometry_profiles(session_id,source_scope,data) VALUES(?,?,?) "
                       "ON CONFLICT(session_id,source_scope) DO UPDATE SET data=excluded.data,updated_at=CURRENT_TIMESTAMP",
                       (session, data["source_scope"], encode(geometry)))
            db.execute("DELETE FROM detection_zones WHERE session_id=?", (session,))
            db.execute("DELETE FROM measurement_lines WHERE session_id=?", (session,))
            db.execute("DELETE FROM calibration_profiles WHERE session_id=?", (session,))
            db.execute("DELETE FROM event_rules WHERE session_id=?", (session,))
            for zone in data["zones"]:
                db.execute("INSERT INTO detection_zones(session_id,id,name,type,color,enabled) VALUES(?,?,?,?,?,?)",
                           (session, *[zone[field] for field in ("id", "name", "type", "color", "enabled")]))
                db.executemany("INSERT INTO zone_vertices VALUES(?,?,?,?,?)", (
                    (session, zone["id"], i, *point) for i, point in enumerate(zone["vertices"])))
            db.executemany("INSERT INTO measurement_lines(session_id,id,data) VALUES(?,?,?)", (
                (session, line["id"], encode(line)) for line in data["lines"]))
            db.execute("INSERT INTO calibration_profiles(session_id,revision) VALUES(?,?)", (session, data["revision"]))
            db.executemany("INSERT INTO calibration_points VALUES(?,?,?,?,?,?)", (
                (session, i, *point["image"], *point["world"]) for i, point in enumerate(data["calibration"])))
            db.executemany("INSERT INTO event_rules(session_id,id,data) VALUES(?,?,?)", (
                (session, key, encode(rule)) for key, rule in data["rules"].items()))
            db.execute("DELETE FROM configuration_versions WHERE session_id=? AND revision < ?", (session, last - 99))
        return data

    def start_run(self, run, session, mode, source, model):
        self.execute("INSERT INTO inference_sessions(id,session_id,device_id,model_id,mode,source_id,state) "
                     "VALUES(?,?,'edge-01',?,?,?,'running')", (run, session, model, mode, source))

    def set_run_state(self, run, state):
        self.execute("UPDATE inference_sessions SET state=?, updated_at=CURRENT_TIMESTAMP WHERE id=?", (state, run))

    def recent_events(self, session):
        rows = self.query("SELECT data FROM event_records WHERE session_id=? ORDER BY wall_time DESC, id DESC LIMIT 30",
                          (session,))
        return [json.loads(row["data"]) for row in rows]

    def event(self, session, run, mode, model, event, tracks, snapshot):
        timestamp = datetime.now(timezone.utc)
        with self.connect() as db:
            row = db.execute("SELECT data FROM event_records WHERE id=? AND session_id=?", (event["id"], session)).fetchone()
            if event["state"] == "ACTIVE":
                if row:
                    return None
                data = {**event, "camera_id": "edge-01", "mode": mode, "model_version": model,
                        "run_id": run, "recorded_at": timestamp.isoformat(timespec="milliseconds"),
                        "test_data": mode == "SYNTHETIC SCENARIO TEST",
                        "snapshot_path": f'/api/events/{event["id"]}/snapshot' if snapshot else None,
                        "objects": [track for track in tracks if track["track_id"] in event["track_ids"]]}
                expires = timestamp + timedelta(days=event["retention_days"])
                db.execute("INSERT INTO event_records VALUES(?,?,?,'edge-01',?,?,?,?,?,NULL,?)",
                           (event["id"], session, run, event["type"], event["severity"], mode, data["recorded_at"],
                            expires.isoformat(), encode(data)))
                db.executemany("INSERT INTO event_objects VALUES(?,?,?)", (
                    (event["id"], obj["track_id"], encode(obj)) for obj in data["objects"]))
                if snapshot:
                    db.execute("INSERT INTO event_snapshots(event_id,content_type,content) VALUES(?,'image/jpeg',?)",
                               (event["id"], snapshot))
                return data
            if row:
                data = {**json.loads(row["data"]), **event}
                db.execute("UPDATE event_records SET end_time=?, data=? WHERE id=?", (event["end_time"], encode(data), event["id"]))
                return data
        return None
