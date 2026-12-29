"""Real-time face recognition, continuous visit tracking, and snapshot management.

Pipeline:
  ESP32-CAM (RHYX V21-45) -> MJPEG stream or /capture polling -> Python backend
  -> YuNet detection + quality checks -> SFace 128-D embedding
  -> Cosine comparison (threshold + ambiguity margin)
  -> Cooldown-deduplicated visit tracking -> SQLite visitor_events
  -> WebSocket broadcast to React dashboard.

CRITICAL SEPARATION:
- Does NOT trigger the MC8051 physical buzzer.
- Does NOT invent identities or infer sensitive characteristics.
- Unrecognised faces are always labeled: "UNRECOGNISED — VERIFICATION REQUIRED".
"""

from __future__ import annotations

import logging
import shutil
import threading
import time
import uuid
from dataclasses import dataclass
from datetime import datetime
from pathlib import Path
from typing import Any, Callable, Optional

import httpx
import numpy as np

from app.database.db import (
    IDENTITIES_DIR,
    PENDING_REFS_DIR,
    SNAPSHOTS_DIR,
    DatabaseManager,
)
from app.models.schemas import (
    ComponentStatus,
    FaceRecognitionSettings,
    IdentityStatus,
    ReviewStatus,
    VisitorCategory,
    VisitorEventSource,
)
from app.services.camera_manager import CameraManager
from app.services.face_engine import DetectedFace, FaceEngine, GalleryEntry, MatchResult

logger = logging.getLogger("chimera_x.recognition")


@dataclass
class ActiveVisit:
    visit_id: int
    category: VisitorCategory
    identity_id: Optional[int]
    person_name: str
    first_seen_ts: float
    last_seen_ts: float
    frame_count: int
    embedding: Optional[np.ndarray]


class RecognitionService:
    """Manages local face recognition loop, gallery cache, visit dedup, and snapshots."""

    def __init__(
        self,
        db: DatabaseManager,
        camera: CameraManager,
        engine: FaceEngine,
        get_settings: Callable[[], FaceRecognitionSettings],
        on_event: Callable[[dict[str, Any]], None],
    ) -> None:
        self.db = db
        self.camera = camera
        self.engine = engine
        self._get_settings = get_settings
        self._on_event = on_event

        self._lock = threading.Lock()
        self._stop_event = threading.Event()
        self._thread: Optional[threading.Thread] = None

        self.running: bool = False
        self.engine_status: ComponentStatus = (
            ComponentStatus.DISCONNECTED if engine.ready else ComponentStatus.ERROR
        )
        self.stream_transport: str = "NONE"
        self.last_error: Optional[str] = engine.init_error
        self.last_frame_at: Optional[str] = None
        self.last_detection_at: Optional[str] = None
        self.frames_processed: int = 0
        self.faces_detected_total: int = 0
        self.quality_rejected_total: int = 0
        self.latest_faces: list[dict[str, Any]] = []
        self.latest_annotated_jpeg: Optional[bytes] = None
        self._gallery_cache: list[GalleryEntry] = []
        self._active_visits: list[ActiveVisit] = []

        self.reload_gallery()
        self.seed_pending_owner_references()

    def seed_pending_owner_references(self) -> None:
        """Stage the 4 owner-supplied photos as PENDING_NAME slots (never inventing names!)."""
        if not self.engine.ready:
            return
        if not PENDING_REFS_DIR.exists():
            return
        existing = self.db.list_identities()
        if existing:
            return

        ref_files = sorted(PENDING_REFS_DIR.glob("ref_slot_*.jpg"))
        if not ref_files:
            return

        cfg = self._get_settings()
        for idx, ref_path in enumerate(ref_files, start=1):
            try:
                raw_bytes = ref_path.read_bytes()
                face, err, _ = self.engine.extract_single_enrollment_face(raw_bytes, cfg)
                ident = self.db.create_identity(
                    display_name=f"Pending Person {idx}",
                    short_code=f"REF-{idx:02d}",
                    status=IdentityStatus.PENDING_NAME,
                    consent_confirmed=False,
                    notes="Owner-supplied reference photo. Enter real name, confirm consent, and activate before recognition matching.",
                )
                ident_id = ident["id"]
                if face is not None and face.embedding is not None:
                    filename = f"id_{ident_id}_{uuid.uuid4().hex[:8]}.jpg"
                    dest = IDENTITIES_DIR / filename
                    shutil.copyfile(ref_path, dest)
                    self.db.add_face_embedding(
                        identity_id=ident_id,
                        image_filename=filename,
                        embedding_blob=self.engine.embedding_to_bytes(face.embedding),
                        det_confidence=face.det_confidence,
                        blur_score=face.blur_score,
                        quality_score=face.quality_score,
                        face_width=face.bbox[2],
                        face_height=face.bbox[3],
                        quality_status="GOOD",
                    )
                    logger.info("Staged pending reference slot %d (id=%d, quality=%.2f)", idx, ident_id, face.quality_score)
                else:
                    logger.warning("Pending ref %s had quality issue: %s", ref_path.name, err)
            except Exception as exc:
                logger.warning("Failed staging pending reference %s: %s", ref_path.name, exc)

        self.reload_gallery()

    def reload_gallery(self) -> int:
        rows = self.db.get_active_gallery_rows()
        entries: list[GalleryEntry] = []
        for r in rows:
            entries.append(
                GalleryEntry(
                    identity_id=r["identity_id"],
                    display_name=r["display_name"],
                    short_code=r["short_code"],
                    embedding=self.engine.bytes_to_embedding(r["embedding_blob"]),
                )
            )
        with self._lock:
            self._gallery_cache = entries
        return len(entries)

    def start(self) -> dict[str, Any]:
        if self.running:
            return self.get_status()
        if not self.engine.ready:
            self.engine_status = ComponentStatus.ERROR
            self.last_error = self.engine.init_error or "Face recognition models are not loaded."
            return self.get_status()

        if not (self.camera.settings.stream_url or self.camera.settings.capture_url):
            self.engine_status = ComponentStatus.DISCONNECTED
            self.last_error = (
                "No ESP32-CAM (RHYX V21-45) URL configured. Set the camera IP on Live Surveillance first."
            )
            return self.get_status()

        self.reload_gallery()
        self._stop_event.clear()
        self.running = True
        self.engine_status = ComponentStatus.INITIALIZING
        self.last_error = None
        self._thread = threading.Thread(
            target=self._run_loop, name="chimera-face-recognition", daemon=True
        )
        self._thread.start()
        return self.get_status()

    def stop(self) -> dict[str, Any]:
        self._stop_event.set()
        self.running = False
        if self._thread and self._thread.is_alive():
            self._thread.join(timeout=2.5)
        self._thread = None
        self.engine_status = (
            ComponentStatus.DISCONNECTED if self.engine.ready else ComponentStatus.ERROR
        )
        self.stream_transport = "NONE"
        with self._lock:
            self.latest_faces = []
        return self.get_status()

    def _run_loop(self) -> None:
        while not self._stop_event.is_set():
            cfg = self._get_settings()
            mode = cfg.stream_mode

            connected_any = False
            if mode in ("auto", "mjpeg") and self.camera.settings.stream_url:
                connected_any = self._consume_mjpeg_stream(self.camera.settings.stream_url)
                if self._stop_event.is_set():
                    break

            if not connected_any and mode in ("auto", "capture") and self.camera.settings.capture_url:
                self._poll_capture_endpoint(self.camera.settings.capture_url)
                if self._stop_event.is_set():
                    break

            if not connected_any and mode == "mjpeg":
                self.engine_status = ComponentStatus.ERROR
                self.last_error = (
                    "Could not read MJPEG stream from ESP32-CAM (RHYX V21-45). Try 'capture' polling mode or verify IP."
                )
            time.sleep(1.5)

    def _consume_mjpeg_stream(self, url: str) -> bool:
        last_proc_ts = 0.0
        try:
            with httpx.Client(timeout=httpx.Timeout(connect=3.5, read=6.0, write=3.0, pool=3.0)) as client:
                with client.stream("GET", url) as resp:
                    if resp.status_code != 200:
                        self.last_error = f"MJPEG stream returned HTTP {resp.status_code}."
                        return False
                    self.stream_transport = "MJPEG"
                    self.engine_status = ComponentStatus.CONNECTED
                    self.last_error = None
                    buf = bytearray()
                    for chunk in resp.iter_bytes(chunk_size=4096):
                        if self._stop_event.is_set():
                            return True
                        buf.extend(chunk)
                        # Bound buffer against non-JPEG streams
                        if len(buf) > 4_000_000:
                            del buf[:-200_000]
                        while True:
                            start = buf.find(b"\xff\xd8")
                            if start == -1:
                                break
                            end = buf.find(b"\xff\xd9", start + 2)
                            if end == -1:
                                break
                            jpg_bytes = bytes(buf[start : end + 2])
                            del buf[: end + 2]

                            now = time.time()
                            interval_s = self._get_settings().process_interval_ms / 1000.0
                            if now - last_proc_ts >= interval_s:
                                last_proc_ts = now
                                self._process_jpeg_bytes(jpg_bytes, VisitorEventSource.REAL_CAMERA)
            return True
        except Exception as exc:
            self.engine_status = ComponentStatus.DISCONNECTED
            self.last_error = f"MJPEG disconnected ({exc}). Trying fallback if enabled."
            self.camera.report_client_stream_state("DISCONNECTED", self.last_error)
            return False

    def _poll_capture_endpoint(self, url: str) -> None:
        consecutive_errors = 0
        try:
            with httpx.Client(timeout=4.0) as client:
                while not self._stop_event.is_set():
                    cfg = self._get_settings()
                    t0 = time.time()
                    try:
                        resp = client.get(url)
                        if resp.status_code == 200 and resp.content[:2] == b"\xff\xd8":
                            consecutive_errors = 0
                            self.stream_transport = "CAPTURE_POLL"
                            self.engine_status = ComponentStatus.CONNECTED
                            self.last_error = None
                            self._process_jpeg_bytes(resp.content, VisitorEventSource.REAL_CAMERA)
                        else:
                            consecutive_errors += 1
                            self.last_error = f"Capture endpoint returned HTTP {resp.status_code} (or non-JPEG payload)."
                    except Exception as exc:
                        consecutive_errors += 1
                        self.last_error = f"Capture endpoint unreachable: {exc}"
                        self.engine_status = ComponentStatus.DISCONNECTED

                    if consecutive_errors >= 3:
                        self.camera.report_client_stream_state("DISCONNECTED", self.last_error)
                        return

                    elapsed = time.time() - t0
                    sleep_for = max(0.05, (cfg.process_interval_ms / 1000.0) - elapsed)
                    time.sleep(sleep_for)
        except Exception as exc:
            self.last_error = f"Capture polling failed: {exc}"
            self.engine_status = ComponentStatus.DISCONNECTED

    def _process_jpeg_bytes(
        self,
        jpg_bytes: bytes,
        event_source: VisitorEventSource,
        camera_id: Optional[str] = None,
    ) -> dict[str, Any]:
        frame = self.engine.decode_image(jpg_bytes)
        if frame is None:
            return {"ok": False, "error": "Failed to decode JPEG frame.", "detections": []}
        return self.process_frame(frame, event_source=event_source, camera_id=camera_id)

    def process_frame(
        self,
        frame: np.ndarray,
        event_source: VisitorEventSource = VisitorEventSource.REAL_CAMERA,
        camera_id: Optional[str] = None,
    ) -> dict[str, Any]:
        """Run detection + matching + cooldown-deduplicated visit logging on a BGR frame."""
        cfg = self._get_settings()
        cam_id = camera_id or f"ESP32-CAM-{self.camera.settings.camera_module.replace(' ', '-')}"
        now_dt = datetime.now()
        now_iso = now_dt.isoformat()
        now_ts = time.time()

        faces = self.engine.detect_and_embed(frame, cfg, for_enrollment=False, max_dim=960)
        with self._lock:
            gallery = list(self._gallery_cache)

        paired: list[tuple[DetectedFace, Optional[MatchResult]]] = []
        serialized_faces: list[dict[str, Any]] = []
        emitted_events: list[dict[str, Any]] = []

        rejected_count = 0
        for face in faces:
            if not face.quality_ok or face.embedding is None:
                rejected_count += 1
                paired.append((face, None))
                serialized_faces.append(
                    {
                        "bbox": list(face.bbox),
                        "quality_ok": False,
                        "reject_reason": face.reject_reason,
                        "det_confidence": face.det_confidence,
                        "blur_score": face.blur_score,
                        "quality_score": face.quality_score,
                        "matched": False,
                        "display_name": "LOW QUALITY",
                        "status_label": f"REJECTED ({face.reject_reason})",
                        "similarity_score": None,
                        "ambiguous": False,
                    }
                )
                continue

            match = self.engine.match_embedding(face.embedding, gallery, cfg)
            paired.append((face, match))

            # Log or update continuous visit ONLY for real/manual tests (never demo fake loops unless explicit)
            visit_record, is_new = self._track_and_record_visit(
                frame=frame,
                face=face,
                match=match,
                cfg=cfg,
                camera_id=cam_id,
                now_iso=now_iso,
                now_ts=now_ts,
                event_source=event_source,
            )
            if visit_record:
                emitted_events.append(visit_record)
                self._on_event(
                    {
                        "type": "visitor_event",
                        "is_new": is_new,
                        "event": visit_record,
                    }
                )

            serialized_faces.append(
                {
                    "bbox": list(face.bbox),
                    "quality_ok": True,
                    "reject_reason": None,
                    "det_confidence": face.det_confidence,
                    "blur_score": face.blur_score,
                    "quality_score": face.quality_score,
                    "matched": match.matched,
                    "ambiguous": match.ambiguous,
                    "identity_id": match.identity_id,
                    "display_name": match.display_name,
                    "status_label": match.status_label,
                    "similarity_score": match.similarity_score,
                    "second_best_score": match.second_best_score,
                    "reason": match.reason,
                }
            )

        annotated_jpeg = self.engine.encode_jpeg(self.engine.draw_annotations(frame, paired), quality=80)

        with self._lock:
            self.last_frame_at = now_iso
            if faces:
                self.last_detection_at = now_iso
            self.frames_processed += 1
            self.faces_detected_total += len(faces)
            self.quality_rejected_total += rejected_count
            self.latest_faces = serialized_faces
            self.latest_annotated_jpeg = annotated_jpeg if annotated_jpeg else None

        self._on_event(
            {
                "type": "recognition_update",
                "recognition": self.get_status(),
            }
        )

        return {
            "ok": True,
            "timestamp": now_iso,
            "camera_id": cam_id,
            "faces_detected": len(faces),
            "quality_rejected": rejected_count,
            "detections": serialized_faces,
            "events": emitted_events,
        }

    def _track_and_record_visit(
        self,
        frame: np.ndarray,
        face: DetectedFace,
        match: MatchResult,
        cfg: FaceRecognitionSettings,
        camera_id: str,
        now_iso: str,
        now_ts: float,
        event_source: VisitorEventSource,
    ) -> tuple[Optional[dict[str, Any]], bool]:
        cooldown = float(cfg.visit_cooldown_seconds)
        category = VisitorCategory.AUTHORISED if match.matched else VisitorCategory.UNRECOGNISED

        with self._lock:
            # Drop expired active visits
            self._active_visits = [
                v for v in self._active_visits if (now_ts - v.last_seen_ts) <= cooldown
            ]

            matched_active: Optional[ActiveVisit] = None
            for v in self._active_visits:
                if category == VisitorCategory.AUTHORISED and v.category == VisitorCategory.AUTHORISED:
                    if v.identity_id == match.identity_id:
                        matched_active = v
                        break
                elif category == VisitorCategory.UNRECOGNISED and v.category == VisitorCategory.UNRECOGNISED:
                    if v.embedding is not None and face.embedding is not None:
                        sim = self.engine.cosine_similarity(v.embedding, face.embedding)
                        if sim >= 0.45:
                            matched_active = v
                            break

            if matched_active is not None:
                matched_active.last_seen_ts = now_ts
                matched_active.frame_count += 1
                duration = max(0.0, matched_active.last_seen_ts - matched_active.first_seen_ts)
                updated = self.db.update_visitor_visit(
                    visit_id=matched_active.visit_id,
                    last_seen=now_iso,
                    duration_seconds=duration,
                    frame_count=matched_active.frame_count,
                    similarity_score=match.similarity_score,
                    det_confidence=face.det_confidence,
                    quality_score=face.quality_score,
                )
                return updated, False

        # New visit -> optionally save local snapshot
        snap_name: Optional[str] = None
        should_snap = (
            cfg.save_unrecognised_snapshots
            if category == VisitorCategory.UNRECOGNISED
            else cfg.save_authorised_snapshots
        )
        if should_snap:
            annotated = self.engine.draw_annotations(frame, [(face, match)])
            jpg = self.engine.encode_jpeg(annotated, quality=85)
            if jpg:
                snap_name = f"visit_{now_ts:.0f}_{uuid.uuid4().hex[:6]}.jpg"
                (SNAPSHOTS_DIR / snap_name).write_bytes(jpg)

        note: Optional[str] = None
        if event_source == VisitorEventSource.MANUAL_TEST:
            note = "Manual verification image test"
        elif match.ambiguous:
            note = "Ambiguous match between enrolled identities — requires operator verification."
        elif category == VisitorCategory.UNRECOGNISED:
            note = match.reason or "No reliable match in enrolled Identity Registry."

        created = self.db.insert_visitor_event(
            camera_id=camera_id,
            identity_id=match.identity_id,
            person_name=match.display_name,
            category=category,
            status_label=match.status_label,
            similarity_score=match.similarity_score,
            det_confidence=face.det_confidence,
            quality_score=face.quality_score,
            first_seen=now_iso,
            last_seen=now_iso,
            duration_seconds=0.0,
            frame_count=1,
            snapshot_filename=snap_name,
            review_status=(
                ReviewStatus.PENDING_REVIEW
                if category == VisitorCategory.UNRECOGNISED
                else ReviewStatus.AUTO_LOGGED
            ),
            event_source=event_source,
            note=note,
        )

        if created.get("id"):
            with self._lock:
                self._active_visits.append(
                    ActiveVisit(
                        visit_id=int(created["id"]),
                        category=category,
                        identity_id=match.identity_id,
                        person_name=match.display_name,
                        first_seen_ts=now_ts,
                        last_seen_ts=now_ts,
                        frame_count=1,
                        embedding=face.embedding,
                    )
                )

        return created, True

    def reset_visit_tracker(self) -> None:
        with self._lock:
            self._active_visits.clear()

    def get_status(self) -> dict[str, Any]:
        cfg = self._get_settings()
        with self._lock:
            return {
                "running": self.running,
                "engine_status": self.engine_status.value,
                "stream_transport": self.stream_transport,
                "camera_module": self.camera.settings.camera_module,
                "model": self.engine.get_model_info(),
                "active_gallery_embeddings": len(self._gallery_cache),
                "last_error": self.last_error,
                "last_frame_at": self.last_frame_at,
                "last_detection_at": self.last_detection_at,
                "frames_processed": self.frames_processed,
                "faces_detected_total": self.faces_detected_total,
                "quality_rejected_total": self.quality_rejected_total,
                "latest_faces": list(self.latest_faces),
                "has_annotated_frame": self.latest_annotated_jpeg is not None,
                "thresholds": {
                    "similarity_threshold": cfg.similarity_threshold,
                    "ambiguity_margin": cfg.ambiguity_margin,
                    "min_det_confidence": cfg.min_det_confidence,
                    "min_face_size_px": cfg.min_face_size_px,
                    "min_blur_variance": cfg.min_blur_variance,
                    "visit_cooldown_seconds": cfg.visit_cooldown_seconds,
                    "process_interval_ms": cfg.process_interval_ms,
                },
            }

    @staticmethod
    def remove_identity_files(filenames: list[str]) -> None:
        for name in filenames:
            if not name:
                continue
            path = (IDENTITIES_DIR / Path(name).name).resolve()
            if path.parent == IDENTITIES_DIR.resolve() and path.exists():
                try:
                    path.unlink()
                except Exception:
                    pass

    @staticmethod
    def remove_snapshot_files(filenames: list[str]) -> None:
        for name in filenames:
            if not name:
                continue
            path = (SNAPSHOTS_DIR / Path(name).name).resolve()
            if path.parent == SNAPSHOTS_DIR.resolve() and path.exists():
                try:
                    path.unlink()
                except Exception:
                    pass
