"""Unified SQLite Database module for CHIMERA X Virtual Prototype.

Stores:
- identities (4-person authorised registry, consent flag, no inferred traits)
- face_embeddings (128-D local float32 SFace vectors)
- unified_logs (complete visitor + ultrasonic + virtual 8051 security events)
- sensor_history (HC-SR04 simulated distance history)
- app_settings (JSON-persisted system thresholds, policy, retention, camera)
"""

from __future__ import annotations

import json
import sqlite3
import threading
from datetime import datetime, timedelta
from pathlib import Path
from typing import Any, Optional

BASE_DIR = Path(__file__).resolve().parent.parent.parent
DB_PATH = BASE_DIR / "chimera_x_virtual.db"
DATA_DIR = BASE_DIR / "data"
IDENTITIES_DIR = DATA_DIR / "identities"
SNAPSHOTS_DIR = DATA_DIR / "snapshots"
PENDING_REFS_DIR = DATA_DIR / "pending_references"


class VirtualDatabase:
    """Thread-safe SQLite store for CHIMERA X Virtual 8051 AI Security System."""

    def __init__(self, db_path: Optional[Path] = None) -> None:
        self.db_path = db_path if db_path is not None else DB_PATH
        IDENTITIES_DIR.mkdir(parents=True, exist_ok=True)
        SNAPSHOTS_DIR.mkdir(parents=True, exist_ok=True)
        self._lock = threading.Lock()
        self._init_schema()

    def _connect(self) -> sqlite3.Connection:
        conn = sqlite3.connect(str(self.db_path), check_same_thread=False)
        conn.row_factory = sqlite3.Row
        conn.execute("PRAGMA foreign_keys = ON")
        return conn

    def _init_schema(self) -> None:
        with self._lock:
            with self._connect() as conn:
                conn.executescript(
                    """
                    CREATE TABLE IF NOT EXISTS identities (
                        id INTEGER PRIMARY KEY AUTOINCREMENT,
                        display_name TEXT NOT NULL,
                        short_code TEXT,
                        status TEXT NOT NULL DEFAULT 'PENDING_NAME',
                        consent_confirmed INTEGER NOT NULL DEFAULT 0,
                        notes TEXT,
                        created_at TEXT NOT NULL,
                        updated_at TEXT NOT NULL
                    );

                    CREATE TABLE IF NOT EXISTS face_embeddings (
                        id INTEGER PRIMARY KEY AUTOINCREMENT,
                        identity_id INTEGER NOT NULL,
                        image_filename TEXT NOT NULL,
                        embedding_blob BLOB NOT NULL,
                        embedding_dim INTEGER NOT NULL DEFAULT 128,
                        model_name TEXT NOT NULL DEFAULT 'sface_2021dec',
                        det_confidence REAL,
                        blur_score REAL,
                        quality_score REAL,
                        face_width INTEGER,
                        face_height INTEGER,
                        created_at TEXT NOT NULL,
                        FOREIGN KEY (identity_id) REFERENCES identities(id) ON DELETE CASCADE
                    );

                    CREATE TABLE IF NOT EXISTS unified_logs (
                        id INTEGER PRIMARY KEY AUTOINCREMENT,
                        timestamp TEXT NOT NULL,
                        event_type TEXT NOT NULL,
                        person_identity TEXT NOT NULL,
                        identity_id INTEGER,
                        category TEXT NOT NULL,
                        similarity_score REAL,
                        det_confidence REAL,
                        camera_status TEXT NOT NULL,
                        distance_cm REAL,
                        echo_time_us INTEGER,
                        security_state TEXT NOT NULL,
                        buzzer_active INTEGER NOT NULL DEFAULT 0,
                        snapshot_filename TEXT,
                        first_seen TEXT NOT NULL,
                        last_seen TEXT NOT NULL,
                        duration_seconds REAL NOT NULL DEFAULT 0,
                        frame_count INTEGER NOT NULL DEFAULT 1,
                        review_status TEXT NOT NULL DEFAULT 'AUTO_LOGGED',
                        reviewed_at TEXT,
                        data_source TEXT NOT NULL,
                        note TEXT,
                        FOREIGN KEY (identity_id) REFERENCES identities(id) ON DELETE SET NULL
                    );

                    CREATE INDEX IF NOT EXISTS idx_unified_ts
                        ON unified_logs(first_seen DESC, id DESC);
                    CREATE INDEX IF NOT EXISTS idx_unified_state
                        ON unified_logs(security_state);
                    CREATE INDEX IF NOT EXISTS idx_unified_cat
                        ON unified_logs(category);

                    CREATE TABLE IF NOT EXISTS sensor_history (
                        id INTEGER PRIMARY KEY AUTOINCREMENT,
                        timestamp TEXT NOT NULL,
                        distance_cm REAL,
                        echo_time_us INTEGER,
                        sensor_valid INTEGER NOT NULL,
                        security_state TEXT NOT NULL,
                        source TEXT NOT NULL
                    );

                    CREATE TABLE IF NOT EXISTS app_settings (
                        key TEXT PRIMARY KEY,
                        value_json TEXT NOT NULL,
                        updated_at TEXT NOT NULL
                    );
                    """
                )
                conn.commit()

    # -------------------- Settings --------------------

    def load_settings_dict(self) -> dict[str, Any]:
        with self._lock:
            with self._connect() as conn:
                row = conn.execute(
                    "SELECT value_json FROM app_settings WHERE key = ?", ("virtual_settings",)
                ).fetchone()
        if not row:
            return {}
        try:
            return json.loads(row["value_json"])
        except Exception:
            return {}

    def save_settings_dict(self, data: dict[str, Any]) -> None:
        now = datetime.now().isoformat()
        with self._lock:
            with self._connect() as conn:
                conn.execute(
                    """
                    INSERT INTO app_settings (key, value_json, updated_at)
                    VALUES (?, ?, ?)
                    ON CONFLICT(key) DO UPDATE SET
                        value_json = excluded.value_json,
                        updated_at = excluded.updated_at
                    """,
                    ("virtual_settings", json.dumps(data), now),
                )
                conn.commit()

    # -------------------- Identities & Embeddings --------------------

    def create_identity(
        self,
        display_name: str,
        short_code: Optional[str] = None,
        status: str = "PENDING_NAME",
        consent_confirmed: bool = False,
        notes: Optional[str] = None,
    ) -> dict[str, Any]:
        now = datetime.now().isoformat()
        with self._lock:
            with self._connect() as conn:
                cur = conn.execute(
                    """
                    INSERT INTO identities (display_name, short_code, status, consent_confirmed, notes, created_at, updated_at)
                    VALUES (?, ?, ?, ?, ?, ?, ?)
                    """,
                    (
                        display_name.strip(),
                        short_code.strip() if short_code else None,
                        status,
                        1 if consent_confirmed else 0,
                        notes.strip() if notes else None,
                        now,
                        now,
                    ),
                )
                ident_id = int(cur.lastrowid)
                conn.commit()
        return self.get_identity(ident_id) or {}

    def update_identity(
        self,
        identity_id: int,
        display_name: Optional[str] = None,
        short_code: Optional[str] = None,
        status: Optional[str] = None,
        consent_confirmed: Optional[bool] = None,
        notes: Optional[str] = None,
    ) -> Optional[dict[str, Any]]:
        now = datetime.now().isoformat()
        with self._lock:
            with self._connect() as conn:
                row = conn.execute("SELECT * FROM identities WHERE id = ?", (identity_id,)).fetchone()
                if not row:
                    return None
                conn.execute(
                    """
                    UPDATE identities
                    SET display_name = ?, short_code = ?, status = ?, consent_confirmed = ?, notes = ?, updated_at = ?
                    WHERE id = ?
                    """,
                    (
                        display_name.strip() if display_name is not None else row["display_name"],
                        (short_code.strip() if short_code else None) if short_code is not None else row["short_code"],
                        status if status is not None else row["status"],
                        (1 if consent_confirmed else 0) if consent_confirmed is not None else row["consent_confirmed"],
                        (notes.strip() if notes else None) if notes is not None else row["notes"],
                        now,
                        identity_id,
                    ),
                )
                conn.commit()
        return self.get_identity(identity_id)

    def add_embedding(
        self,
        identity_id: int,
        image_filename: str,
        embedding_blob: bytes,
        det_confidence: float,
        blur_score: float,
        quality_score: float,
        face_width: int,
        face_height: int,
    ) -> dict[str, Any]:
        now = datetime.now().isoformat()
        with self._lock:
            with self._connect() as conn:
                cur = conn.execute(
                    """
                    INSERT INTO face_embeddings (
                        identity_id, image_filename, embedding_blob, embedding_dim,
                        model_name, det_confidence, blur_score, quality_score,
                        face_width, face_height, created_at
                    ) VALUES (?, ?, ?, 128, 'sface_2021dec', ?, ?, ?, ?, ?, ?)
                    """,
                    (identity_id, image_filename, embedding_blob, det_confidence, blur_score, quality_score, face_width, face_height, now),
                )
                eid = int(cur.lastrowid)
                conn.execute("UPDATE identities SET updated_at = ? WHERE id = ?", (now, identity_id))
                conn.commit()
        return {
            "id": eid,
            "identity_id": identity_id,
            "image_filename": image_filename,
            "image_url": f"/api/identities/{identity_id}/photos/{image_filename}",
            "det_confidence": det_confidence,
            "blur_score": blur_score,
            "quality_score": quality_score,
            "face_width": face_width,
            "face_height": face_height,
            "created_at": now,
        }

    def list_identities(self) -> list[dict[str, Any]]:
        with self._lock:
            with self._connect() as conn:
                id_rows = conn.execute("SELECT * FROM identities ORDER BY id ASC").fetchall()
                em_rows = conn.execute(
                    """
                    SELECT id, identity_id, image_filename, det_confidence, blur_score,
                           quality_score, face_width, face_height, created_at
                    FROM face_embeddings ORDER BY id ASC
                    """
                ).fetchall()
        by_id: dict[int, list[dict[str, Any]]] = {}
        for er in em_rows:
            by_id.setdefault(er["identity_id"], []).append(
                {
                    "id": er["id"],
                    "identity_id": er["identity_id"],
                    "image_filename": er["image_filename"],
                    "image_url": f"/api/identities/{er['identity_id']}/photos/{er['image_filename']}",
                    "det_confidence": er["det_confidence"],
                    "blur_score": er["blur_score"],
                    "quality_score": er["quality_score"],
                    "face_width": er["face_width"],
                    "face_height": er["face_height"],
                    "created_at": er["created_at"],
                }
            )
        return [
            {
                "id": r["id"],
                "display_name": r["display_name"],
                "short_code": r["short_code"],
                "status": r["status"],
                "consent_confirmed": bool(r["consent_confirmed"]),
                "notes": r["notes"],
                "created_at": r["created_at"],
                "updated_at": r["updated_at"],
                "photo_count": len(by_id.get(r["id"], [])),
                "photos": by_id.get(r["id"], []),
            }
            for r in id_rows
        ]

    def get_identity(self, identity_id: int) -> Optional[dict[str, Any]]:
        for item in self.list_identities():
            if item["id"] == identity_id:
                return item
        return None

    def get_active_gallery_rows(self) -> list[dict[str, Any]]:
        with self._lock:
            with self._connect() as conn:
                rows = conn.execute(
                    """
                    SELECT i.id AS identity_id, i.display_name, i.short_code, fe.embedding_blob
                    FROM face_embeddings fe
                    JOIN identities i ON i.id = fe.identity_id
                    WHERE i.status = 'ACTIVE' AND i.consent_confirmed = 1
                    """
                ).fetchall()
        return [dict(r) for r in rows]

    def delete_embedding(self, identity_id: int, embedding_id: int) -> Optional[str]:
        with self._lock:
            with self._connect() as conn:
                row = conn.execute(
                    "SELECT image_filename FROM face_embeddings WHERE id = ? AND identity_id = ?",
                    (embedding_id, identity_id),
                ).fetchone()
                if not row:
                    return None
                conn.execute("DELETE FROM face_embeddings WHERE id = ?", (embedding_id,))
                conn.commit()
                return row["image_filename"]

    def delete_identity(self, identity_id: int) -> list[str]:
        with self._lock:
            with self._connect() as conn:
                rows = conn.execute(
                    "SELECT image_filename FROM face_embeddings WHERE identity_id = ?",
                    (identity_id,),
                ).fetchall()
                files = [r["image_filename"] for r in rows]
                cur = conn.execute("DELETE FROM identities WHERE id = ?", (identity_id,))
                conn.commit()
                return files if cur.rowcount > 0 else []

    # -------------------- Unified Visitor & Security Logs --------------------

    def insert_log(
        self,
        event_type: str,
        person_identity: str,
        identity_id: Optional[int],
        category: str,
        similarity_score: Optional[float],
        det_confidence: Optional[float],
        camera_status: str,
        distance_cm: Optional[float],
        echo_time_us: Optional[int],
        security_state: str,
        buzzer_active: bool,
        snapshot_filename: Optional[str],
        first_seen: str,
        last_seen: str,
        duration_seconds: float,
        frame_count: int,
        review_status: str,
        data_source: str,
        note: Optional[str] = None,
    ) -> dict[str, Any]:
        with self._lock:
            with self._connect() as conn:
                cur = conn.execute(
                    """
                    INSERT INTO unified_logs (
                        timestamp, event_type, person_identity, identity_id, category,
                        similarity_score, det_confidence, camera_status, distance_cm, echo_time_us,
                        security_state, buzzer_active, snapshot_filename, first_seen, last_seen,
                        duration_seconds, frame_count, review_status, data_source, note
                    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                    """,
                    (
                        first_seen,
                        event_type,
                        person_identity,
                        identity_id,
                        category,
                        similarity_score,
                        det_confidence,
                        camera_status,
                        distance_cm,
                        echo_time_us,
                        security_state,
                        1 if buzzer_active else 0,
                        snapshot_filename,
                        first_seen,
                        last_seen,
                        round(duration_seconds, 1),
                        frame_count,
                        review_status,
                        data_source,
                        note,
                    ),
                )
                lid = int(cur.lastrowid)
                conn.commit()
        return self.get_log(lid) or {}

    def update_visit_log(
        self,
        log_id: int,
        last_seen: str,
        duration_seconds: float,
        frame_count: int,
        similarity_score: Optional[float],
        distance_cm: Optional[float],
        security_state: str,
        buzzer_active: bool,
    ) -> Optional[dict[str, Any]]:
        with self._lock:
            with self._connect() as conn:
                row = conn.execute("SELECT similarity_score FROM unified_logs WHERE id = ?", (log_id,)).fetchone()
                if not row:
                    return None
                best_sim = row["similarity_score"]
                if similarity_score is not None:
                    best_sim = similarity_score if best_sim is None else max(best_sim, similarity_score)
                conn.execute(
                    """
                    UPDATE unified_logs
                    SET last_seen = ?, duration_seconds = ?, frame_count = ?,
                        similarity_score = ?, distance_cm = ?, security_state = ?, buzzer_active = ?
                    WHERE id = ?
                    """,
                    (last_seen, round(duration_seconds, 1), frame_count, best_sim, distance_cm, security_state, 1 if buzzer_active else 0, log_id),
                )
                conn.commit()
        return self.get_log(log_id)

    @staticmethod
    def _row_to_log(row: sqlite3.Row) -> dict[str, Any]:
        snap = row["snapshot_filename"]
        return {
            "id": row["id"],
            "timestamp": row["timestamp"],
            "event_type": row["event_type"],
            "person_identity": row["person_identity"],
            "identity_id": row["identity_id"],
            "category": row["category"],
            "similarity_score": row["similarity_score"],
            "det_confidence": row["det_confidence"],
            "camera_status": row["camera_status"],
            "distance_cm": row["distance_cm"],
            "echo_time_us": row["echo_time_us"],
            "security_state": row["security_state"],
            "buzzer_active": bool(row["buzzer_active"]),
            "snapshot_filename": snap,
            "snapshot_url": f"/api/logs/snapshots/{snap}" if snap else None,
            "first_seen": row["first_seen"],
            "last_seen": row["last_seen"],
            "duration_seconds": row["duration_seconds"],
            "frame_count": row["frame_count"],
            "review_status": row["review_status"],
            "reviewed_at": row["reviewed_at"],
            "data_source": row["data_source"],
            "note": row["note"],
        }

    def get_log(self, log_id: int) -> Optional[dict[str, Any]]:
        with self._lock:
            with self._connect() as conn:
                row = conn.execute("SELECT * FROM unified_logs WHERE id = ?", (log_id,)).fetchone()
        return self._row_to_log(row) if row else None

    def list_logs(
        self,
        search: Optional[str] = None,
        date_filter: Optional[str] = None,
        identity_filter: Optional[str] = None,
        category: Optional[str] = None,
        security_state: Optional[str] = None,
        data_source: Optional[str] = None,
        sort: str = "desc",
        limit: int = 250,
    ) -> dict[str, Any]:
        where: list[str] = []
        params: list[Any] = []
        if category and category.upper() != "ALL":
            where.append("category = ?")
            params.append(category.upper())
        if security_state and security_state.upper() != "ALL":
            where.append("security_state = ?")
            params.append(security_state.upper())
        if data_source and data_source.upper() != "ALL":
            where.append("data_source = ?")
            params.append(data_source.upper())
        if identity_filter and identity_filter.upper() != "ALL":
            where.append("person_identity = ?")
            params.append(identity_filter)
        if date_filter and date_filter.strip():
            where.append("first_seen LIKE ?")
            params.append(f"{date_filter.strip()}%")
        if search and search.strip():
            t = f"%{search.strip()}%"
            where.append("(person_identity LIKE ? OR event_type LIKE ? OR COALESCE(note, '') LIKE ? OR CAST(id AS TEXT) LIKE ?)")
            params.extend([t, t, t, t])

        w_sql = f"WHERE {' AND '.join(where)}" if where else ""
        ord_sql = "ASC" if sort.lower() == "asc" else "DESC"
        with self._lock:
            with self._connect() as conn:
                total = conn.execute(f"SELECT COUNT(*) FROM unified_logs {w_sql}", params).fetchone()[0]
                rows = conn.execute(
                    f"SELECT * FROM unified_logs {w_sql} ORDER BY first_seen {ord_sql}, id {ord_sql} LIMIT ?",
                    [*params, limit],
                ).fetchall()
        return {"total": int(total), "events": [self._row_to_log(r) for r in rows]}

    def review_log(self, log_id: int, review_status: str, note: Optional[str] = None) -> Optional[dict[str, Any]]:
        now = datetime.now().isoformat() if review_status == "REVIEWED" else None
        with self._lock:
            with self._connect() as conn:
                row = conn.execute("SELECT note FROM unified_logs WHERE id = ?", (log_id,)).fetchone()
                if not row:
                    return None
                conn.execute(
                    "UPDATE unified_logs SET review_status = ?, reviewed_at = ?, note = ? WHERE id = ?",
                    (review_status, now, note if note is not None else row["note"], log_id),
                )
                conn.commit()
        return self.get_log(log_id)

    def delete_log(self, log_id: int) -> Optional[str]:
        with self._lock:
            with self._connect() as conn:
                row = conn.execute("SELECT snapshot_filename FROM unified_logs WHERE id = ?", (log_id,)).fetchone()
                if not row:
                    return None
                conn.execute("DELETE FROM unified_logs WHERE id = ?", (log_id,))
                conn.commit()
                return row["snapshot_filename"]

    def clear_logs(self) -> list[str]:
        with self._lock:
            with self._connect() as conn:
                rows = conn.execute("SELECT snapshot_filename FROM unified_logs WHERE snapshot_filename IS NOT NULL").fetchall()
                conn.execute("DELETE FROM unified_logs")
                conn.execute("DELETE FROM sensor_history")
                conn.commit()
        return [r["snapshot_filename"] for r in rows]

    def record_sensor_sample(
        self,
        timestamp: str,
        distance_cm: Optional[float],
        echo_time_us: Optional[int],
        sensor_valid: bool,
        security_state: str,
        source: str = "SIMULATION",
    ) -> None:
        with self._lock:
            with self._connect() as conn:
                conn.execute(
                    """
                    INSERT INTO sensor_history (timestamp, distance_cm, echo_time_us, sensor_valid, security_state, source)
                    VALUES (?, ?, ?, ?, ?, ?)
                    """,
                    (timestamp, distance_cm, echo_time_us, 1 if sensor_valid else 0, security_state, source),
                )
                conn.execute(
                    "DELETE FROM sensor_history WHERE id NOT IN (SELECT id FROM sensor_history ORDER BY id DESC LIMIT 600)"
                )
                conn.commit()

    def get_analytics(self) -> dict[str, Any]:
        with self._lock:
            with self._connect() as conn:
                hist_rows = conn.execute(
                    "SELECT * FROM sensor_history ORDER BY id DESC LIMIT 120"
                ).fetchall()
                log_rows = conn.execute("SELECT * FROM unified_logs ORDER BY first_seen ASC").fetchall()

        hist_rows = list(reversed(hist_rows))
        authorised = 0
        unknown = 0
        pending = 0
        state_dist = {"SAFE": 0, "WARNING": 0, "DANGER": 0, "SENSOR_ERROR": 0}
        hourly: dict[str, dict[str, Any]] = {}

        for r in log_rows:
            if r["category"] == "AUTHORISED":
                authorised += 1
            elif r["category"] == "UNKNOWN":
                unknown += 1
            if r["review_status"] == "PENDING_REVIEW":
                pending += 1
            st = r["security_state"]
            if st in state_dist:
                state_dist[st] += 1
            hr = r["first_seen"][11:13] + ":00" if len(r["first_seen"]) >= 13 else "00:00"
            if hr not in hourly:
                hourly[hr] = {"hour": hr, "authorised": 0, "unknown": 0, "sensor": 0}
            if r["category"] == "AUTHORISED":
                hourly[hr]["authorised"] += 1
            elif r["category"] == "UNKNOWN":
                hourly[hr]["unknown"] += 1
            else:
                hourly[hr]["sensor"] += 1

        valid_d = [float(h["distance_cm"]) for h in hist_rows if h["sensor_valid"] and h["distance_cm"] is not None]
        return {
            "total_visitors": authorised + unknown,
            "authorised_count": authorised,
            "unrecognised_count": unknown,
            "pending_review_count": pending,
            "total_events": len(log_rows),
            "min_distance_cm": round(min(valid_d), 1) if valid_d else None,
            "avg_distance_cm": round(sum(valid_d) / len(valid_d), 1) if valid_d else None,
            "recognised_vs_unknown": [
                {"name": "AUTHORISED", "value": authorised},
                {"name": "UNRECOGNISED", "value": unknown},
            ],
            "security_state_distribution": [{"name": k, "value": v} for k, v in state_dist.items()],
            "event_frequency": sorted(hourly.values(), key=lambda x: x["hour"]),
            "distance_history": [
                {
                    "time": h["timestamp"][11:19] if len(h["timestamp"]) >= 19 else h["timestamp"],
                    "distance_cm": round(float(h["distance_cm"]), 1) if (h["sensor_valid"] and h["distance_cm"] is not None) else None,
                    "state": h["security_state"],
                }
                for h in hist_rows
            ],
        }

    def prune_retention(self, retention_days: int) -> list[str]:
        cutoff = (datetime.now() - timedelta(days=max(1, retention_days))).isoformat()
        with self._lock:
            with self._connect() as conn:
                rows = conn.execute(
                    "SELECT snapshot_filename FROM unified_logs WHERE first_seen < ? AND snapshot_filename IS NOT NULL",
                    (cutoff,),
                ).fetchall()
                conn.execute("DELETE FROM unified_logs WHERE first_seen < ?", (cutoff,))
                conn.commit()
        return [r["snapshot_filename"] for r in rows]
