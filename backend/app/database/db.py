"""SQLite persistence layer with strict separation between real, simulated, and demo data.

Tables:
- events: MC8051 ultrasonic hardware security events
- telemetry_history: MC8051 distance time-series
- settings: persisted SystemSettings JSON
- identities: enrolled authorised person metadata (NO inferred sensitive traits)
- face_embeddings: local 128-D float32 SFace embeddings linked to identities
- visitor_events: People Activity Log (authorised / unrecognised visits & review state)
"""

from __future__ import annotations

import json
import sqlite3
import threading
from datetime import datetime, timedelta
from pathlib import Path
from typing import Any, Optional

from app.models.schemas import (
    ComponentStatus,
    EventSource,
    IdentityStatus,
    ReviewStatus,
    SecurityEvent,
    SecurityState,
    SystemSettings,
    TelemetryPacket,
    VisitorCategory,
    VisitorEventSource,
)

BASE_DIR = Path(__file__).resolve().parent.parent.parent
DB_PATH = BASE_DIR / "chimera_x.db"
DATA_DIR = BASE_DIR / "data"
IDENTITIES_DIR = DATA_DIR / "identities"
SNAPSHOTS_DIR = DATA_DIR / "snapshots"
PENDING_REFS_DIR = DATA_DIR / "pending_references"


class DatabaseManager:
    """Thread-safe SQLite manager for hardware events, identities, embeddings, and visits."""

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
                    CREATE TABLE IF NOT EXISTS events (
                        id INTEGER PRIMARY KEY AUTOINCREMENT,
                        timestamp TEXT NOT NULL,
                        date TEXT NOT NULL,
                        time TEXT NOT NULL,
                        distance_cm REAL,
                        threat_level TEXT NOT NULL,
                        alarm_active INTEGER NOT NULL,
                        sensor_valid INTEGER NOT NULL,
                        source TEXT NOT NULL,
                        camera_state TEXT NOT NULL,
                        event_count_hw INTEGER,
                        note TEXT
                    );

                    CREATE INDEX IF NOT EXISTS idx_events_source_ts
                        ON events(source, timestamp DESC);

                    CREATE TABLE IF NOT EXISTS telemetry_history (
                        id INTEGER PRIMARY KEY AUTOINCREMENT,
                        timestamp TEXT NOT NULL,
                        distance_cm REAL,
                        state TEXT NOT NULL,
                        alarm_active INTEGER NOT NULL,
                        sensor_valid INTEGER NOT NULL,
                        source TEXT NOT NULL
                    );

                    CREATE INDEX IF NOT EXISTS idx_telemetry_source_ts
                        ON telemetry_history(source, timestamp DESC);

                    CREATE TABLE IF NOT EXISTS settings (
                        key TEXT PRIMARY KEY,
                        value_json TEXT NOT NULL,
                        updated_at TEXT NOT NULL
                    );

                    CREATE TABLE IF NOT EXISTS identities (
                        id INTEGER PRIMARY KEY AUTOINCREMENT,
                        display_name TEXT NOT NULL,
                        short_code TEXT,
                        status TEXT NOT NULL DEFAULT 'ACTIVE',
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
                        quality_status TEXT NOT NULL DEFAULT 'GOOD',
                        created_at TEXT NOT NULL,
                        FOREIGN KEY (identity_id) REFERENCES identities(id) ON DELETE CASCADE
                    );

                    CREATE INDEX IF NOT EXISTS idx_face_embeddings_identity
                        ON face_embeddings(identity_id);

                    CREATE TABLE IF NOT EXISTS visitor_events (
                        id INTEGER PRIMARY KEY AUTOINCREMENT,
                        camera_id TEXT NOT NULL,
                        identity_id INTEGER,
                        person_name TEXT NOT NULL,
                        category TEXT NOT NULL,
                        status_label TEXT NOT NULL,
                        similarity_score REAL,
                        det_confidence REAL,
                        quality_score REAL,
                        first_seen TEXT NOT NULL,
                        last_seen TEXT NOT NULL,
                        duration_seconds REAL NOT NULL DEFAULT 0,
                        frame_count INTEGER NOT NULL DEFAULT 1,
                        snapshot_filename TEXT,
                        review_status TEXT NOT NULL DEFAULT 'AUTO_LOGGED',
                        reviewed_at TEXT,
                        event_source TEXT NOT NULL,
                        note TEXT,
                        FOREIGN KEY (identity_id) REFERENCES identities(id) ON DELETE SET NULL
                    );

                    CREATE INDEX IF NOT EXISTS idx_visitor_events_source_ts
                        ON visitor_events(event_source, first_seen DESC);
                    CREATE INDEX IF NOT EXISTS idx_visitor_events_category
                        ON visitor_events(category);
                    """
                )
                conn.commit()

    def _sources_for_mode(self, mode: str) -> tuple[str, ...]:
        if mode == "DEMO":
            return (EventSource.DEMO.value,)
        return (EventSource.HARDWARE.value, EventSource.SIMULATED_SERIAL.value)

    # -------------------- MC8051 Events --------------------

    def insert_event(
        self,
        packet: TelemetryPacket,
        camera_state: ComponentStatus,
        note: Optional[str] = None,
    ) -> SecurityEvent:
        ts = packet.timestamp or datetime.now().isoformat()
        try:
            dt = datetime.fromisoformat(ts)
        except ValueError:
            dt = datetime.now()
            ts = dt.isoformat()

        date_str = dt.strftime("%Y-%m-%d")
        time_str = dt.strftime("%H:%M:%S")

        with self._lock:
            with self._connect() as conn:
                cur = conn.execute(
                    """
                    INSERT INTO events (
                        timestamp, date, time, distance_cm, threat_level,
                        alarm_active, sensor_valid, source, camera_state,
                        event_count_hw, note
                    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                    """,
                    (
                        ts,
                        date_str,
                        time_str,
                        packet.distance_cm,
                        packet.state.value,
                        1 if packet.alarm else 0,
                        1 if packet.sensor_valid else 0,
                        packet.source.value,
                        camera_state.value,
                        packet.event_count,
                        note,
                    ),
                )
                event_id = int(cur.lastrowid)
                conn.commit()

        return SecurityEvent(
            id=event_id,
            date=date_str,
            time=time_str,
            timestamp=ts,
            distance_cm=packet.distance_cm,
            threat_level=packet.state,
            alarm_active=packet.alarm,
            sensor_valid=packet.sensor_valid,
            source=packet.source,
            camera_state=camera_state,
            event_count_hw=packet.event_count,
            note=note,
        )

    def insert_telemetry_sample(self, packet: TelemetryPacket) -> None:
        with self._lock:
            with self._connect() as conn:
                conn.execute(
                    """
                    INSERT INTO telemetry_history (
                        timestamp, distance_cm, state, alarm_active, sensor_valid, source
                    ) VALUES (?, ?, ?, ?, ?, ?)
                    """,
                    (
                        packet.timestamp,
                        packet.distance_cm,
                        packet.state.value,
                        1 if packet.alarm else 0,
                        1 if packet.sensor_valid else 0,
                        packet.source.value,
                    ),
                )
                conn.execute(
                    """
                    DELETE FROM telemetry_history
                    WHERE source = ? AND id NOT IN (
                        SELECT id FROM telemetry_history
                        WHERE source = ?
                        ORDER BY id DESC
                        LIMIT 2000
                    )
                    """,
                    (packet.source.value, packet.source.value),
                )
                conn.commit()

    def get_events(
        self,
        mode: str,
        threat_level: Optional[str] = None,
        search: Optional[str] = None,
        sort: str = "desc",
        limit: int = 200,
        offset: int = 0,
        include_simulated: bool = True,
    ) -> dict[str, Any]:
        if mode == "DEMO":
            sources = [EventSource.DEMO.value]
        else:
            sources = [EventSource.HARDWARE.value]
            if include_simulated:
                sources.append(EventSource.SIMULATED_SERIAL.value)

        placeholders = ",".join("?" for _ in sources)
        where_clauses = [f"source IN ({placeholders})"]
        params: list[Any] = list(sources)

        if threat_level and threat_level.upper() != "ALL":
            where_clauses.append("threat_level = ?")
            params.append(threat_level.upper())

        if search and search.strip():
            term = f"%{search.strip()}%"
            where_clauses.append(
                "(CAST(id AS TEXT) LIKE ? OR date LIKE ? OR time LIKE ? OR threat_level LIKE ? OR COALESCE(note, '') LIKE ? OR source LIKE ?)"
            )
            params.extend([term, term, term, term, term, term])

        where_sql = " AND ".join(where_clauses)
        order_sql = "ASC" if sort.lower() == "asc" else "DESC"

        with self._lock:
            with self._connect() as conn:
                total = conn.execute(
                    f"SELECT COUNT(*) FROM events WHERE {where_sql}", params
                ).fetchone()[0]

                rows = conn.execute(
                    f"""
                    SELECT * FROM events
                    WHERE {where_sql}
                    ORDER BY timestamp {order_sql}, id {order_sql}
                    LIMIT ? OFFSET ?
                    """,
                    [*params, limit, offset],
                ).fetchall()

        events = [
            SecurityEvent(
                id=row["id"],
                date=row["date"],
                time=row["time"],
                timestamp=row["timestamp"],
                distance_cm=row["distance_cm"],
                threat_level=SecurityState(row["threat_level"]),
                alarm_active=bool(row["alarm_active"]),
                sensor_valid=bool(row["sensor_valid"]),
                source=EventSource(row["source"]),
                camera_state=ComponentStatus(row["camera_state"]),
                event_count_hw=row["event_count_hw"],
                note=row["note"],
            )
            for row in rows
        ]
        return {"events": events, "total": int(total)}

    def clear_events_for_mode(self, mode: str) -> int:
        sources = self._sources_for_mode(mode)
        placeholders = ",".join("?" for _ in sources)
        with self._lock:
            with self._connect() as conn:
                cur = conn.execute(
                    f"DELETE FROM events WHERE source IN ({placeholders})", list(sources)
                )
                conn.execute(
                    f"DELETE FROM telemetry_history WHERE source IN ({placeholders})",
                    list(sources),
                )
                conn.commit()
                return int(cur.rowcount)

    def get_analytics(self, mode: str, history_limit: int = 120) -> dict[str, Any]:
        sources = self._sources_for_mode(mode)
        placeholders = ",".join("?" for _ in sources)

        with self._lock:
            with self._connect() as conn:
                telemetry_rows = conn.execute(
                    f"""
                    SELECT timestamp, distance_cm, state, alarm_active, sensor_valid, source
                    FROM telemetry_history
                    WHERE source IN ({placeholders})
                    ORDER BY id DESC
                    LIMIT ?
                    """,
                    [*sources, history_limit],
                ).fetchall()

                event_rows = conn.execute(
                    f"""
                    SELECT timestamp, distance_cm, threat_level, alarm_active, sensor_valid, source
                    FROM events
                    WHERE source IN ({placeholders})
                    ORDER BY timestamp ASC
                    """,
                    list(sources),
                ).fetchall()

        telemetry_rows = list(reversed(telemetry_rows))

        valid_distances = [
            float(r["distance_cm"])
            for r in telemetry_rows
            if r["sensor_valid"] and r["distance_cm"] is not None
        ]

        dist_history = [
            {
                "timestamp": r["timestamp"],
                "time": r["timestamp"][11:19] if len(r["timestamp"]) >= 19 else r["timestamp"],
                "distance_cm": round(float(r["distance_cm"]), 1)
                if (r["sensor_valid"] and r["distance_cm"] is not None)
                else None,
                "state": r["state"],
                "sensor_valid": bool(r["sensor_valid"]),
                "source": r["source"],
            }
            for r in telemetry_rows
        ]

        distribution = {"SAFE": 0, "WARNING": 0, "DANGER": 0, "SENSOR_ERROR": 0}
        hourly_counts: dict[str, dict[str, Any]] = {}
        danger_events = 0
        sensor_errors = 0

        for r in event_rows:
            lvl = r["threat_level"]
            if lvl in distribution:
                distribution[lvl] += 1
            if lvl == "DANGER":
                danger_events += 1
            if lvl == "SENSOR_ERROR" or not r["sensor_valid"]:
                sensor_errors += 1

            hour_label = r["timestamp"][11:13] + ":00" if len(r["timestamp"]) >= 13 else "00:00"
            if hour_label not in hourly_counts:
                hourly_counts[hour_label] = {
                    "hour": hour_label,
                    "total": 0,
                    "safe": 0,
                    "warning": 0,
                    "danger": 0,
                    "error": 0,
                }
            hourly_counts[hour_label]["total"] += 1
            if lvl == "SAFE":
                hourly_counts[hour_label]["safe"] += 1
            elif lvl == "WARNING":
                hourly_counts[hour_label]["warning"] += 1
            elif lvl == "DANGER":
                hourly_counts[hour_label]["danger"] += 1
            else:
                hourly_counts[hour_label]["error"] += 1

        return {
            "mode": mode,
            "has_data": len(telemetry_rows) > 0 or len(event_rows) > 0,
            "is_demo_data": mode == "DEMO",
            "distance_history": dist_history,
            "detection_frequency": [
                {"level": k, "count": v} for k, v in distribution.items()
            ],
            "threat_distribution": [
                {"name": k, "value": v} for k, v in distribution.items()
            ],
            "events_per_hour": sorted(hourly_counts.values(), key=lambda x: x["hour"]),
            "summary": {
                "min_distance_cm": round(min(valid_distances), 1) if valid_distances else None,
                "max_distance_cm": round(max(valid_distances), 1) if valid_distances else None,
                "avg_distance_cm": round(sum(valid_distances) / len(valid_distances), 1)
                if valid_distances
                else None,
                "total_events": len(event_rows),
                "total_samples": len(telemetry_rows),
                "danger_events": danger_events,
                "sensor_errors": sensor_errors,
            },
        }

    # -------------------- Settings --------------------

    def load_settings(self) -> SystemSettings:
        with self._lock:
            with self._connect() as conn:
                row = conn.execute(
                    "SELECT value_json FROM settings WHERE key = ?", ("system_settings",)
                ).fetchone()
        if not row:
            return SystemSettings()
        try:
            data = json.loads(row["value_json"])
            settings = SystemSettings.model_validate(data)
            settings.thresholds.applied_to_hardware = False
            return settings
        except Exception:
            return SystemSettings()

    def save_settings(self, settings: SystemSettings) -> SystemSettings:
        settings.thresholds.applied_to_hardware = False
        payload = settings.model_dump_json()
        now = datetime.now().isoformat()
        with self._lock:
            with self._connect() as conn:
                conn.execute(
                    """
                    INSERT INTO settings (key, value_json, updated_at)
                    VALUES (?, ?, ?)
                    ON CONFLICT(key) DO UPDATE SET
                        value_json = excluded.value_json,
                        updated_at = excluded.updated_at
                    """,
                    ("system_settings", payload, now),
                )
                conn.commit()
        return settings

    # -------------------- Identity Registry & Biometric Embeddings --------------------

    def create_identity(
        self,
        display_name: str,
        short_code: Optional[str] = None,
        status: IdentityStatus = IdentityStatus.ACTIVE,
        consent_confirmed: bool = False,
        notes: Optional[str] = None,
    ) -> dict[str, Any]:
        now = datetime.now().isoformat()
        with self._lock:
            with self._connect() as conn:
                cur = conn.execute(
                    """
                    INSERT INTO identities (
                        display_name, short_code, status, consent_confirmed, notes, created_at, updated_at
                    ) VALUES (?, ?, ?, ?, ?, ?, ?)
                    """,
                    (
                        display_name.strip(),
                        short_code.strip() if short_code else None,
                        status.value,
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
        status: Optional[IdentityStatus] = None,
        consent_confirmed: Optional[bool] = None,
        notes: Optional[str] = None,
    ) -> Optional[dict[str, Any]]:
        now = datetime.now().isoformat()
        with self._lock:
            with self._connect() as conn:
                row = conn.execute(
                    "SELECT * FROM identities WHERE id = ?", (identity_id,)
                ).fetchone()
                if not row:
                    return None
                new_name = display_name.strip() if display_name is not None else row["display_name"]
                new_code = (
                    (short_code.strip() if short_code else None)
                    if short_code is not None
                    else row["short_code"]
                )
                new_status = status.value if status is not None else row["status"]
                new_consent = (
                    (1 if consent_confirmed else 0)
                    if consent_confirmed is not None
                    else row["consent_confirmed"]
                )
                new_notes = (
                    (notes.strip() if notes else None) if notes is not None else row["notes"]
                )
                conn.execute(
                    """
                    UPDATE identities
                    SET display_name = ?, short_code = ?, status = ?, consent_confirmed = ?, notes = ?, updated_at = ?
                    WHERE id = ?
                    """,
                    (new_name, new_code, new_status, new_consent, new_notes, now, identity_id),
                )
                conn.commit()
        return self.get_identity(identity_id)

    def add_face_embedding(
        self,
        identity_id: int,
        image_filename: str,
        embedding_blob: bytes,
        det_confidence: float,
        blur_score: float,
        quality_score: float,
        face_width: int,
        face_height: int,
        quality_status: str = "GOOD",
        model_name: str = "sface_2021dec",
    ) -> dict[str, Any]:
        now = datetime.now().isoformat()
        with self._lock:
            with self._connect() as conn:
                cur = conn.execute(
                    """
                    INSERT INTO face_embeddings (
                        identity_id, image_filename, embedding_blob, embedding_dim,
                        model_name, det_confidence, blur_score, quality_score,
                        face_width, face_height, quality_status, created_at
                    ) VALUES (?, ?, ?, 128, ?, ?, ?, ?, ?, ?, ?, ?)
                    """,
                    (
                        identity_id,
                        image_filename,
                        embedding_blob,
                        model_name,
                        det_confidence,
                        blur_score,
                        quality_score,
                        face_width,
                        face_height,
                        quality_status,
                        now,
                    ),
                )
                emb_id = int(cur.lastrowid)
                conn.execute(
                    "UPDATE identities SET updated_at = ? WHERE id = ?", (now, identity_id)
                )
                conn.commit()
        return {
            "id": emb_id,
            "identity_id": identity_id,
            "image_filename": image_filename,
            "image_url": f"/api/identities/{identity_id}/photos/{image_filename}",
            "det_confidence": det_confidence,
            "blur_score": blur_score,
            "quality_score": quality_score,
            "face_width": face_width,
            "face_height": face_height,
            "quality_status": quality_status,
            "created_at": now,
        }

    def list_identities(self) -> list[dict[str, Any]]:
        with self._lock:
            with self._connect() as conn:
                rows = conn.execute(
                    "SELECT * FROM identities ORDER BY id ASC"
                ).fetchall()
                emb_rows = conn.execute(
                    """
                    SELECT id, identity_id, image_filename, det_confidence, blur_score,
                           quality_score, face_width, face_height, quality_status, model_name, created_at
                    FROM face_embeddings
                    ORDER BY id ASC
                    """
                ).fetchall()

        emb_by_id: dict[int, list[dict[str, Any]]] = {}
        for er in emb_rows:
            item = {
                "id": er["id"],
                "identity_id": er["identity_id"],
                "image_filename": er["image_filename"],
                "image_url": f"/api/identities/{er['identity_id']}/photos/{er['image_filename']}",
                "det_confidence": er["det_confidence"],
                "blur_score": er["blur_score"],
                "quality_score": er["quality_score"],
                "face_width": er["face_width"],
                "face_height": er["face_height"],
                "quality_status": er["quality_status"],
                "model_name": er["model_name"],
                "created_at": er["created_at"],
            }
            emb_by_id.setdefault(er["identity_id"], []).append(item)

        result: list[dict[str, Any]] = []
        for r in rows:
            photos = emb_by_id.get(r["id"], [])
            result.append(
                {
                    "id": r["id"],
                    "display_name": r["display_name"],
                    "short_code": r["short_code"],
                    "status": r["status"],
                    "consent_confirmed": bool(r["consent_confirmed"]),
                    "notes": r["notes"],
                    "created_at": r["created_at"],
                    "updated_at": r["updated_at"],
                    "photo_count": len(photos),
                    "photos": photos,
                }
            )
        return result

    def get_identity(self, identity_id: int) -> Optional[dict[str, Any]]:
        for ident in self.list_identities():
            if ident["id"] == identity_id:
                return ident
        return None

    def get_active_gallery_rows(self) -> list[dict[str, Any]]:
        """Load raw embeddings ONLY for ACTIVE identities with consent confirmed."""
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
        return [
            {
                "identity_id": r["identity_id"],
                "display_name": r["display_name"],
                "short_code": r["short_code"],
                "embedding_blob": r["embedding_blob"],
            }
            for r in rows
        ]

    def delete_embedding(self, identity_id: int, embedding_id: int) -> Optional[str]:
        with self._lock:
            with self._connect() as conn:
                row = conn.execute(
                    "SELECT image_filename FROM face_embeddings WHERE id = ? AND identity_id = ?",
                    (embedding_id, identity_id),
                ).fetchone()
                if not row:
                    return None
                filename = row["image_filename"]
                conn.execute("DELETE FROM face_embeddings WHERE id = ?", (embedding_id,))
                conn.commit()
        return filename

    def delete_identity(self, identity_id: int) -> list[str]:
        """Delete identity + cascading embeddings; returns image filenames to remove from disk."""
        with self._lock:
            with self._connect() as conn:
                emb_rows = conn.execute(
                    "SELECT image_filename FROM face_embeddings WHERE identity_id = ?",
                    (identity_id,),
                ).fetchall()
                filenames = [r["image_filename"] for r in emb_rows]
                cur = conn.execute("DELETE FROM identities WHERE id = ?", (identity_id,))
                conn.commit()
                if cur.rowcount == 0:
                    return []
        return filenames

    # -------------------- People Activity Log (Visitor Events) --------------------

    def insert_visitor_event(
        self,
        camera_id: str,
        identity_id: Optional[int],
        person_name: str,
        category: VisitorCategory,
        status_label: str,
        similarity_score: Optional[float],
        det_confidence: Optional[float],
        quality_score: Optional[float],
        first_seen: str,
        last_seen: str,
        duration_seconds: float = 0.0,
        frame_count: int = 1,
        snapshot_filename: Optional[str] = None,
        review_status: Optional[ReviewStatus] = None,
        event_source: VisitorEventSource = VisitorEventSource.REAL_CAMERA,
        note: Optional[str] = None,
    ) -> dict[str, Any]:
        rev = review_status or (
            ReviewStatus.PENDING_REVIEW
            if category == VisitorCategory.UNRECOGNISED
            else ReviewStatus.AUTO_LOGGED
        )
        with self._lock:
            with self._connect() as conn:
                cur = conn.execute(
                    """
                    INSERT INTO visitor_events (
                        camera_id, identity_id, person_name, category, status_label,
                        similarity_score, det_confidence, quality_score,
                        first_seen, last_seen, duration_seconds, frame_count,
                        snapshot_filename, review_status, event_source, note
                    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                    """,
                    (
                        camera_id,
                        identity_id,
                        person_name,
                        category.value,
                        status_label,
                        similarity_score,
                        det_confidence,
                        quality_score,
                        first_seen,
                        last_seen,
                        round(duration_seconds, 1),
                        frame_count,
                        snapshot_filename,
                        rev.value,
                        event_source.value,
                        note,
                    ),
                )
                vid = int(cur.lastrowid)
                conn.commit()
        return self.get_visitor_event(vid) or {}

    def update_visitor_visit(
        self,
        visit_id: int,
        last_seen: str,
        duration_seconds: float,
        frame_count: int,
        similarity_score: Optional[float] = None,
        det_confidence: Optional[float] = None,
        quality_score: Optional[float] = None,
    ) -> Optional[dict[str, Any]]:
        with self._lock:
            with self._connect() as conn:
                row = conn.execute(
                    "SELECT similarity_score, det_confidence, quality_score FROM visitor_events WHERE id = ?",
                    (visit_id,),
                ).fetchone()
                if not row:
                    return None
                best_sim = row["similarity_score"]
                if similarity_score is not None:
                    best_sim = similarity_score if best_sim is None else max(best_sim, similarity_score)
                best_det = det_confidence if det_confidence is not None else row["det_confidence"]
                best_q = quality_score if quality_score is not None else row["quality_score"]
                conn.execute(
                    """
                    UPDATE visitor_events
                    SET last_seen = ?, duration_seconds = ?, frame_count = ?,
                        similarity_score = ?, det_confidence = ?, quality_score = ?
                    WHERE id = ?
                    """,
                    (
                        last_seen,
                        round(duration_seconds, 1),
                        frame_count,
                        best_sim,
                        best_det,
                        best_q,
                        visit_id,
                    ),
                )
                conn.commit()
        return self.get_visitor_event(visit_id)

    def _row_to_visitor_dict(self, row: sqlite3.Row) -> dict[str, Any]:
        snap = row["snapshot_filename"]
        return {
            "id": row["id"],
            "camera_id": row["camera_id"],
            "identity_id": row["identity_id"],
            "person_name": row["person_name"],
            "category": row["category"],
            "status_label": row["status_label"],
            "similarity_score": row["similarity_score"],
            "det_confidence": row["det_confidence"],
            "quality_score": row["quality_score"],
            "first_seen": row["first_seen"],
            "last_seen": row["last_seen"],
            "duration_seconds": row["duration_seconds"],
            "frame_count": row["frame_count"],
            "snapshot_filename": snap,
            "snapshot_url": f"/api/visitors/snapshots/{snap}" if snap else None,
            "review_status": row["review_status"],
            "reviewed_at": row["reviewed_at"],
            "event_source": row["event_source"],
            "note": row["note"],
        }

    def get_visitor_event(self, visit_id: int) -> Optional[dict[str, Any]]:
        with self._lock:
            with self._connect() as conn:
                row = conn.execute(
                    "SELECT * FROM visitor_events WHERE id = ?", (visit_id,)
                ).fetchone()
        return self._row_to_visitor_dict(row) if row else None

    def list_visitor_events(
        self,
        category: Optional[str] = None,
        review_status: Optional[str] = None,
        event_source: Optional[str] = None,
        date_filter: Optional[str] = None,
        search: Optional[str] = None,
        sort: str = "desc",
        limit: int = 200,
        offset: int = 0,
    ) -> dict[str, Any]:
        where_clauses: list[str] = []
        params: list[Any] = []

        if category and category.upper() != "ALL":
            where_clauses.append("category = ?")
            params.append(category.upper())

        if review_status and review_status.upper() != "ALL":
            where_clauses.append("review_status = ?")
            params.append(review_status.upper())

        if event_source and event_source.upper() != "ALL":
            where_clauses.append("event_source = ?")
            params.append(event_source.upper())

        if date_filter and date_filter.strip():
            where_clauses.append("first_seen LIKE ?")
            params.append(f"{date_filter.strip()}%")

        if search and search.strip():
            term = f"%{search.strip()}%"
            where_clauses.append(
                "(person_name LIKE ? OR status_label LIKE ? OR camera_id LIKE ? OR COALESCE(note, '') LIKE ? OR CAST(id AS TEXT) LIKE ?)"
            )
            params.extend([term, term, term, term, term])

        where_sql = f"WHERE {' AND '.join(where_clauses)}" if where_clauses else ""
        order_sql = "ASC" if sort.lower() == "asc" else "DESC"

        with self._lock:
            with self._connect() as conn:
                total = conn.execute(
                    f"SELECT COUNT(*) FROM visitor_events {where_sql}", params
                ).fetchone()[0]
                rows = conn.execute(
                    f"""
                    SELECT * FROM visitor_events
                    {where_sql}
                    ORDER BY first_seen {order_sql}, id {order_sql}
                    LIMIT ? OFFSET ?
                    """,
                    [*params, limit, offset],
                ).fetchall()

        return {
            "total": int(total),
            "events": [self._row_to_visitor_dict(r) for r in rows],
        }

    def get_visitor_summary(self, include_demo: bool = False) -> dict[str, Any]:
        with self._lock:
            with self._connect() as conn:
                src_sql = "" if include_demo else "WHERE event_source != 'DEMO'"
                and_sql = "AND" if src_sql else "WHERE"

                total = conn.execute(f"SELECT COUNT(*) FROM visitor_events {src_sql}").fetchone()[0]
                authorised = conn.execute(
                    f"SELECT COUNT(*) FROM visitor_events {src_sql} {and_sql} category = 'AUTHORISED'"
                ).fetchone()[0]
                unrecognised = conn.execute(
                    f"SELECT COUNT(*) FROM visitor_events {src_sql} {and_sql} category = 'UNRECOGNISED'"
                ).fetchone()[0]
                pending_review = conn.execute(
                    f"SELECT COUNT(*) FROM visitor_events {src_sql} {and_sql} review_status = 'PENDING_REVIEW'"
                ).fetchone()[0]
                active_ids = conn.execute(
                    "SELECT COUNT(*) FROM identities WHERE status = 'ACTIVE' AND consent_confirmed = 1"
                ).fetchone()[0]
                pending_ids = conn.execute(
                    "SELECT COUNT(*) FROM identities WHERE status = 'PENDING_NAME'"
                ).fetchone()[0]
                recent_rows = conn.execute(
                    f"SELECT * FROM visitor_events {src_sql} ORDER BY first_seen DESC, id DESC LIMIT 5"
                ).fetchall()

        return {
            "total_visits": int(total),
            "authorised_visits": int(authorised),
            "unrecognised_visits": int(unrecognised),
            "pending_review_alerts": int(pending_review),
            "active_identities": int(active_ids),
            "pending_identities": int(pending_ids),
            "recent_visits": [self._row_to_visitor_dict(r) for r in recent_rows],
        }

    def review_visitor_event(
        self,
        visit_id: int,
        review_status: ReviewStatus,
        note: Optional[str] = None,
    ) -> Optional[dict[str, Any]]:
        now = datetime.now().isoformat() if review_status == ReviewStatus.REVIEWED else None
        with self._lock:
            with self._connect() as conn:
                row = conn.execute(
                    "SELECT note FROM visitor_events WHERE id = ?", (visit_id,)
                ).fetchone()
                if not row:
                    return None
                new_note = note.strip() if note is not None else row["note"]
                conn.execute(
                    "UPDATE visitor_events SET review_status = ?, reviewed_at = ?, note = ? WHERE id = ?",
                    (review_status.value, now, new_note, visit_id),
                )
                conn.commit()
        return self.get_visitor_event(visit_id)

    def delete_visitor_event(self, visit_id: int) -> Optional[str]:
        with self._lock:
            with self._connect() as conn:
                row = conn.execute(
                    "SELECT snapshot_filename FROM visitor_events WHERE id = ?", (visit_id,)
                ).fetchone()
                if not row:
                    return None
                snap = row["snapshot_filename"]
                conn.execute("DELETE FROM visitor_events WHERE id = ?", (visit_id,))
                conn.commit()
        return snap

    def clear_visitor_events(self, event_source: Optional[str] = None) -> list[str]:
        with self._lock:
            with self._connect() as conn:
                if event_source:
                    rows = conn.execute(
                        "SELECT snapshot_filename FROM visitor_events WHERE event_source = ? AND snapshot_filename IS NOT NULL",
                        (event_source.upper(),),
                    ).fetchall()
                    conn.execute(
                        "DELETE FROM visitor_events WHERE event_source = ?",
                        (event_source.upper(),),
                    )
                else:
                    rows = conn.execute(
                        "SELECT snapshot_filename FROM visitor_events WHERE snapshot_filename IS NOT NULL"
                    ).fetchall()
                    conn.execute("DELETE FROM visitor_events")
                conn.commit()
        return [r["snapshot_filename"] for r in rows]

    def prune_old_records(self, event_retention_days: int, snapshot_retention_days: int) -> dict[str, Any]:
        """Apply privacy retention limits for old visitor events and snapshot files."""
        now = datetime.now()
        event_cutoff = (now - timedelta(days=event_retention_days)).isoformat()
        snap_cutoff = (now - timedelta(days=snapshot_retention_days)).isoformat()
        snaps_to_delete: list[str] = []

        with self._lock:
            with self._connect() as conn:
                old_event_snaps = conn.execute(
                    "SELECT snapshot_filename FROM visitor_events WHERE first_seen < ? AND snapshot_filename IS NOT NULL",
                    (event_cutoff,),
                ).fetchall()
                snaps_to_delete.extend(r["snapshot_filename"] for r in old_event_snaps)
                cur_ev = conn.execute(
                    "DELETE FROM visitor_events WHERE first_seen < ?", (event_cutoff,)
                )

                old_snaps = conn.execute(
                    "SELECT snapshot_filename FROM visitor_events WHERE first_seen < ? AND snapshot_filename IS NOT NULL",
                    (snap_cutoff,),
                ).fetchall()
                snaps_to_delete.extend(r["snapshot_filename"] for r in old_snaps)
                conn.execute(
                    "UPDATE visitor_events SET snapshot_filename = NULL WHERE first_seen < ?",
                    (snap_cutoff,),
                )
                conn.commit()
                deleted_events = int(cur_ev.rowcount)

        return {"deleted_events": deleted_events, "snapshot_filenames": list(set(snaps_to_delete))}
