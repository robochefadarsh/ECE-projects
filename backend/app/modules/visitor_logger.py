"""Unified Visitor & Security Event Logger with cooldown deduplication.

Prevents hundreds of duplicate rows when a person stays in front of the webcam,
updates `last_seen`, `duration_seconds`, and `frame_count`, stores optional local
snapshots, and separates `REAL CAMERA`, `SIMULATION DATA`, and `TEST DATA`.
"""

from __future__ import annotations

import threading
import time
import uuid
from dataclasses import dataclass
from datetime import datetime
from pathlib import Path
from typing import Any, Optional

import numpy as np

from app.modules import database as db_mod
from app.modules.database import VirtualDatabase
from app.modules.face_recognition import DetectedFace, FaceEngine, MatchResult


@dataclass
class ActiveVisit:
    log_id: int
    category: str  # AUTHORISED | UNKNOWN
    identity_id: Optional[int]
    person_name: str
    first_seen_ts: float
    last_seen_ts: float
    frame_count: int
    embedding: Optional[np.ndarray]


class VisitorLogger:
    """Tracks continuous appearances and logs both visitor and virtual-8051 events."""

    def __init__(self, db: VirtualDatabase, engine: FaceEngine) -> None:
        self.db = db
        self.engine = engine
        self._lock = threading.Lock()
        self._active_visits: list[ActiveVisit] = []
        self._last_hw_state: Optional[str] = None

    def record_face_detection(
        self,
        frame: np.ndarray,
        face: DetectedFace,
        match: MatchResult,
        camera_status: str,
        distance_cm: Optional[float],
        echo_time_us: Optional[int],
        security_state: str,
        buzzer_active: bool,
        cooldown_seconds: int = 12,
        save_snapshot: bool = True,
        data_source: str = "REAL_CAMERA",
        note: Optional[str] = None,
    ) -> tuple[dict[str, Any], bool]:
        now_iso = datetime.now().isoformat()
        now_ts = time.time()
        category = "AUTHORISED" if match.matched else "UNKNOWN"
        person_label = match.display_name if match.matched else "UNKNOWN"

        with self._lock:
            self._active_visits = [
                v for v in self._active_visits if (now_ts - v.last_seen_ts) <= cooldown_seconds
            ]
            existing: Optional[ActiveVisit] = None
            for v in self._active_visits:
                if category == "AUTHORISED" and v.category == "AUTHORISED" and v.identity_id == match.identity_id:
                    existing = v
                    break
                if category == "UNKNOWN" and v.category == "UNKNOWN":
                    if v.embedding is not None and face.embedding is not None:
                        if self.engine.cosine_similarity(v.embedding, face.embedding) >= 0.45:
                            existing = v
                            break

            if existing is not None:
                existing.last_seen_ts = now_ts
                existing.frame_count += 1
                duration = max(0.0, existing.last_seen_ts - existing.first_seen_ts)
                updated = self.db.update_visit_log(
                    log_id=existing.log_id,
                    last_seen=now_iso,
                    duration_seconds=duration,
                    frame_count=existing.frame_count,
                    similarity_score=match.similarity_score,
                    distance_cm=distance_cm,
                    security_state=security_state,
                    buzzer_active=buzzer_active,
                )
                return (updated or {}), False

        snap_name: Optional[str] = None
        if save_snapshot:
            annotated = self.engine.draw_annotations(frame, [(face, match)])
            jpg = self.engine.encode_jpeg(annotated, quality=85)
            if jpg:
                snap_name = f"snap_{now_ts:.0f}_{uuid.uuid4().hex[:6]}.jpg"
                (db_mod.SNAPSHOTS_DIR / snap_name).write_bytes(jpg)

        event_type = "AUTHORISED_PERSON" if category == "AUTHORISED" else "UNRECOGNISED_PERSON"
        review_status = "AUTO_LOGGED" if category == "AUTHORISED" else "PENDING_REVIEW"
        final_note = note
        if not final_note:
            if match.ambiguous:
                final_note = "Ambiguous match between enrolled identities — operator verification required."
            elif category == "UNKNOWN":
                final_note = "UNRECOGNISED — VERIFICATION REQUIRED"
            else:
                final_note = f"Authorised match (cosine sim {match.similarity_score:.3f})" if match.similarity_score is not None else "Authorised match"

        created = self.db.insert_log(
            event_type=event_type,
            person_identity=person_label,
            identity_id=match.identity_id,
            category=category,
            similarity_score=match.similarity_score,
            det_confidence=face.det_confidence,
            camera_status=camera_status,
            distance_cm=distance_cm,
            echo_time_us=echo_time_us,
            security_state=security_state,
            buzzer_active=buzzer_active,
            snapshot_filename=snap_name,
            first_seen=now_iso,
            last_seen=now_iso,
            duration_seconds=0.0,
            frame_count=1,
            review_status=review_status,
            data_source=data_source,
            note=final_note,
        )

        if created.get("id"):
            with self._lock:
                self._active_visits.append(
                    ActiveVisit(
                        log_id=int(created["id"]),
                        category=category,
                        identity_id=match.identity_id,
                        person_name=person_label,
                        first_seen_ts=now_ts,
                        last_seen_ts=now_ts,
                        frame_count=1,
                        embedding=face.embedding,
                    )
                )
        return created, True

    def maybe_log_controller_transition(
        self,
        security_state: str,
        reason_code: str,
        reason_text: str,
        distance_cm: Optional[float],
        echo_time_us: Optional[int],
        buzzer_active: bool,
        camera_status: str,
        data_source: str = "SIMULATION_DATA",
        force: bool = False,
    ) -> Optional[dict[str, Any]]:
        with self._lock:
            if not force and self._last_hw_state == security_state:
                return None
            self._last_hw_state = security_state

        now_iso = datetime.now().isoformat()
        review = "PENDING_REVIEW" if security_state in ("DANGER", "SENSOR_ERROR") else "AUTO_LOGGED"
        return self.db.insert_log(
            event_type=reason_code,
            person_identity="N/A",
            identity_id=None,
            category="HARDWARE_EVENT",
            similarity_score=None,
            det_confidence=None,
            camera_status=camera_status,
            distance_cm=distance_cm,
            echo_time_us=echo_time_us,
            security_state=security_state,
            buzzer_active=buzzer_active,
            snapshot_filename=None,
            first_seen=now_iso,
            last_seen=now_iso,
            duration_seconds=0.0,
            frame_count=1,
            review_status=review,
            data_source=data_source,
            note=reason_text,
        )

    def remove_snapshots(self, filenames: list[str]) -> None:
        for name in filenames:
            if not name:
                continue
            p = (db_mod.SNAPSHOTS_DIR / Path(name).name).resolve()
            if p.parent == db_mod.SNAPSHOTS_DIR.resolve() and p.exists():
                try:
                    p.unlink()
                except Exception:
                    pass

    def reset_tracker(self) -> None:
        with self._lock:
            self._active_visits.clear()
            self._last_hw_state = None
