"""Central Virtual 8051 CHIMERA X Runtime Hub."""

from __future__ import annotations

import asyncio
import json
import logging
from datetime import datetime
from typing import Any, Optional

from fastapi import WebSocket

from app.models.schemas import FaceRecognitionSettings
from app.modules.camera_manager import LaptopCameraManager
from app.modules.database import VirtualDatabase
from app.modules.face_recognition import FaceEngine
from app.modules.identity_registry import IdentityRegistry
from app.modules.security_engine import SecurityPolicyEngine
from app.modules.visitor_logger import VisitorLogger

logger = logging.getLogger("chimera_x.virtual_hub")


class VirtualChimeraHub:
    """Coordinates all virtual hardware + real laptop webcam + real local AI recognition."""

    def __init__(self) -> None:
        self.db = VirtualDatabase()
        saved = self.db.load_settings_dict()

        self.settings: dict[str, Any] = {
            "danger_max_cm": float(saved.get("danger_max_cm", 50.0)),
            "warning_max_cm": float(saved.get("warning_max_cm", 100.0)),
            "alarm_on_unknown_face": bool(saved.get("alarm_on_unknown_face", False)),
            "buzzer_on_warning": bool(saved.get("buzzer_on_warning", False)),
            "similarity_threshold": float(saved.get("similarity_threshold", 0.44)),
            "ambiguity_margin": float(saved.get("ambiguity_margin", 0.06)),
            "min_det_confidence": float(saved.get("min_det_confidence", 0.72)),
            "min_face_size_px": int(saved.get("min_face_size_px", 48)),
            "min_blur_variance": float(saved.get("min_blur_variance", 35.0)),
            "visit_cooldown_seconds": int(saved.get("visit_cooldown_seconds", 12)),
            "save_unknown_snapshots": bool(saved.get("save_unknown_snapshots", True)),
            "save_authorised_snapshots": bool(saved.get("save_authorised_snapshots", False)),
            "retention_days": int(saved.get("retention_days", 30)),
            "auto_interval_ms": int(saved.get("auto_interval_ms", 1200)),
            "mirror_webcam": bool(saved.get("mirror_webcam", True)),
            "muted": bool(saved.get("muted", False)),
        }

        self.engine = FaceEngine()
        self.registry = IdentityRegistry(self.db, self.engine)
        self.camera = LaptopCameraManager()
        self.logger = VisitorLogger(self.db, self.engine)
        self.security = SecurityPolicyEngine(
            warning_max_cm=self.settings["warning_max_cm"],
            danger_max_cm=self.settings["danger_max_cm"],
            alarm_on_unknown_face=self.settings["alarm_on_unknown_face"],
            buzzer_on_warning=self.settings["buzzer_on_warning"],
        )
        self.security.buzzer.set_muted(self.settings["muted"])
        self.security.sensor.set_auto_mode(False, self.settings["auto_interval_ms"])

        # Prune expired snapshots/events per retention policy
        try:
            old_snaps = self.db.prune_retention(self.settings["retention_days"])
            self.logger.remove_snapshots(old_snaps)
        except Exception as exc:
            logger.warning("Retention prune skipped: %s", exc)

        self.latest_detections: list[dict[str, Any]] = []
        self.latest_frame_size: dict[str, int] = {"width": 0, "height": 0}
        self.last_recognition_at: Optional[str] = None
        self.last_test_result: Optional[dict[str, Any]] = None

        self._ws_clients: set[WebSocket] = set()
        self._loop: Optional[asyncio.AbstractEventLoop] = None
        self._ticker_task: Optional[asyncio.Task[None]] = None

    def get_rec_cfg(self) -> FaceRecognitionSettings:
        return FaceRecognitionSettings(
            similarity_threshold=self.settings["similarity_threshold"],
            ambiguity_margin=self.settings["ambiguity_margin"],
            min_det_confidence=self.settings["min_det_confidence"],
            min_face_size_px=self.settings["min_face_size_px"],
            min_blur_variance=self.settings["min_blur_variance"],
            visit_cooldown_seconds=self.settings["visit_cooldown_seconds"],
            save_unrecognised_snapshots=self.settings["save_unknown_snapshots"],
            save_authorised_snapshots=self.settings["save_authorised_snapshots"],
        )

    def start_background_loop(self, loop: asyncio.AbstractEventLoop) -> None:
        self._loop = loop
        self._ticker_task = loop.create_task(self._auto_tick_loop())

    async def stop_background_loop(self) -> None:
        if self._ticker_task:
            self._ticker_task.cancel()
            try:
                await self._ticker_task
            except asyncio.CancelledError:
                pass
            self._ticker_task = None

    async def _auto_tick_loop(self) -> None:
        """Ticks the Virtual 8051 when auto-sensor mode or test-buzzer pulse expires."""
        while True:
            await asyncio.sleep(0.4)
            try:
                stepped = self.security.sensor.maybe_step_auto()
                # Also refresh if buzzer test pulse just expired
                import time
                buzzer_expiring = (
                    self.security.buzzer.pattern == "TEST_BEEP"
                    and time.time() >= self.security.buzzer.test_until_ts
                )
                if stepped or buzzer_expiring:
                    ctrl = self.security.tick()
                    reading = self.security.sensor.get_state()["reading"]
                    if stepped:
                        self.db.record_sensor_sample(
                            timestamp=reading["timestamp"],
                            distance_cm=reading["distance_cm"],
                            echo_time_us=reading["echo_time_us"],
                            sensor_valid=reading["sensor_valid"],
                            security_state=ctrl["state"],
                            source="SIMULATION",
                        )
                        self.logger.maybe_log_controller_transition(
                            security_state=ctrl["state"],
                            reason_code=ctrl["reason_code"],
                            reason_text=ctrl["reason_text"],
                            distance_cm=reading["distance_cm"],
                            echo_time_us=reading["echo_time_us"],
                            buzzer_active=ctrl["buzzer"]["active"],
                            camera_status=self.camera.status,
                            data_source="SIMULATION_DATA",
                        )
                    await self.broadcast_state("state_update")
            except asyncio.CancelledError:
                break
            except Exception as exc:
                logger.warning("Auto-tick error: %s", exc)

    def apply_settings(self, updates: dict[str, Any]) -> dict[str, Any]:
        merged = {**self.settings, **updates}
        warn = float(merged["warning_max_cm"])
        danger = float(merged["danger_max_cm"])
        if danger >= warn:
            raise ValueError("Danger threshold must be strictly lower than Warning threshold.")
        if danger < 2 or warn > 400:
            raise ValueError("Thresholds must be within HC-SR04 range (2–400 cm).")

        self.security.controller.configure(
            warning_max_cm=warn,
            danger_max_cm=danger,
            alarm_on_unknown_face=bool(merged["alarm_on_unknown_face"]),
            buzzer_on_warning=bool(merged["buzzer_on_warning"]),
        )
        self.security.buzzer.set_muted(bool(merged["muted"]))
        self.security.sensor.set_auto_mode(
            self.security.sensor.auto_mode,
            int(merged["auto_interval_ms"]),
        )
        self.settings = merged
        self.db.save_settings_dict(merged)
        self.security.tick()
        return dict(self.settings)

    def analyze_webcam_frame(
        self,
        image_bytes: bytes,
        data_source: str = "REAL_CAMERA",
        log_events: bool = True,
    ) -> dict[str, Any]:
        """Run genuine local YuNet + SFace face recognition on a laptop webcam frame."""
        if not self.engine.ready:
            return {
                "ok": False,
                "error": self.engine.init_error or "Face recognition models not ready.",
                "detections": [],
            }

        frame = self.engine.decode_image(image_bytes)
        if frame is None:
            return {"ok": False, "error": "Failed to decode frame image.", "detections": []}

        h, w = frame.shape[:2]
        self.latest_frame_size = {"width": int(w), "height": int(h)}
        if data_source == "REAL_CAMERA":
            self.camera.mark_frame_analyzed()

        cfg = self.get_rec_cfg()
        faces = self.engine.detect_and_embed(frame, cfg, for_enrollment=False, max_dim=720)
        gallery = self.registry.get_gallery()

        detections: list[dict[str, Any]] = []
        authorised_names: list[str] = []
        unknown_count = 0
        ambiguous_count = 0
        rejected_count = 0
        new_events: list[dict[str, Any]] = []

        # Step 1: Classify every detected face
        classified = []
        for face in faces:
            if not face.quality_ok or face.embedding is None:
                rejected_count += 1
                classified.append((face, None))
                continue
            match = self.engine.match_embedding(face.embedding, gallery, cfg)
            if match.matched:
                authorised_names.append(match.display_name)
            else:
                unknown_count += 1
                if match.ambiguous:
                    ambiguous_count += 1
            classified.append((face, match))

        # Step 2: Feed recognition signal into authoritative Virtual 8051 controller!
        ctrl_state = self.security.update_recognition_signal(
            faces_detected=len(faces),
            authorised_names=authorised_names,
            unknown_count=unknown_count,
            quality_rejected_count=rejected_count,
            ambiguous_count=ambiguous_count,
            camera_active=(self.camera.status == "CONNECTED" or data_source == "REAL_CAMERA"),
        )
        reading = self.security.sensor.get_state()["reading"]

        # Step 3: Serialize detections & log deduplicated visits
        for face, match in classified:
            if match is None:
                detections.append(
                    {
                        "bbox": list(face.bbox),
                        "quality_ok": False,
                        "reject_reason": face.reject_reason,
                        "det_confidence": face.det_confidence,
                        "blur_score": face.blur_score,
                        "matched": False,
                        "ambiguous": False,
                        "display_name": "LOW QUALITY",
                        "status_label": f"REJECTED ({face.reject_reason})",
                        "similarity_score": None,
                    }
                )
                continue

            if log_events:
                save_snap = (
                    self.settings["save_unknown_snapshots"]
                    if not match.matched
                    else self.settings["save_authorised_snapshots"]
                )
                ev, is_new = self.logger.record_face_detection(
                    frame=frame,
                    face=face,
                    match=match,
                    camera_status=self.camera.status,
                    distance_cm=reading["distance_cm"],
                    echo_time_us=reading["echo_time_us"],
                    security_state=ctrl_state["state"],
                    buzzer_active=ctrl_state["buzzer"]["active"],
                    cooldown_seconds=self.settings["visit_cooldown_seconds"],
                    save_snapshot=save_snap,
                    data_source=data_source,
                )
                if is_new and ev:
                    new_events.append(ev)

            detections.append(
                {
                    "bbox": list(face.bbox),
                    "quality_ok": True,
                    "reject_reason": None,
                    "det_confidence": face.det_confidence,
                    "blur_score": face.blur_score,
                    "matched": match.matched,
                    "ambiguous": match.ambiguous,
                    "identity_id": match.identity_id,
                    "display_name": match.display_name,
                    "status_label": match.status_label,
                    "similarity_score": match.similarity_score,
                    "second_best_score": match.second_best_score,
                }
            )

        self.latest_detections = detections
        self.last_recognition_at = datetime.now().isoformat()

        return {
            "ok": True,
            "timestamp": self.last_recognition_at,
            "frame_size": self.latest_frame_size,
            "faces_detected": len(faces),
            "authorised_names": authorised_names,
            "unknown_count": unknown_count,
            "quality_rejected": rejected_count,
            "detections": detections,
            "new_events": new_events,
            "virtual_8051": ctrl_state,
        }

    def get_snapshot(self) -> dict[str, Any]:
        identities = self.db.list_identities()
        active_ids = sum(1 for i in identities if i["status"] == "ACTIVE" and i["consent_confirmed"])
        pending_ids = sum(1 for i in identities if i["status"] == "PENDING_NAME")
        recent_logs = self.db.list_logs(limit=6)["events"]
        analytics = self.db.get_analytics()

        return {
            "mode_banner": "VIRTUAL 8051 — SIMULATION MODE",
            "hardware_mode": "VIRTUAL",
            "timestamp": datetime.now().isoformat(),
            "virtual_8051": self.security.controller.get_state(),
            "sensor": self.security.sensor.get_state(),
            "lcd": self.security.lcd.get_state(),
            "buzzer": self.security.buzzer.get_state(),
            "camera": self.camera.get_state(),
            "recognition": {
                "model": self.engine.get_model_info(),
                "active_gallery_embeddings": len(self.registry.get_gallery()),
                "active_identities": active_ids,
                "pending_identities": pending_ids,
                "last_recognition_at": self.last_recognition_at,
                "frame_size": self.latest_frame_size,
                "latest_detections": self.latest_detections,
                "similarity_threshold": self.settings["similarity_threshold"],
            },
            "summary": {
                "total_visitors": analytics["total_visitors"],
                "authorised_count": analytics["authorised_count"],
                "unrecognised_count": analytics["unrecognised_count"],
                "pending_review_count": analytics["pending_review_count"],
                "total_events": analytics["total_events"],
            },
            "recent_logs": recent_logs,
            "settings": dict(self.settings),
            "last_test_result": self.last_test_result,
        }

    async def register_ws(self, ws: WebSocket) -> None:
        await ws.accept()
        self._ws_clients.add(ws)
        await ws.send_text(json.dumps({"type": "snapshot", "data": self.get_snapshot()}))

    def unregister_ws(self, ws: WebSocket) -> None:
        self._ws_clients.discard(ws)

    async def broadcast_state(self, event_type: str = "state_update", extra: Optional[dict[str, Any]] = None) -> None:
        if not self._ws_clients:
            return
        payload: dict[str, Any] = {"type": event_type, "data": self.get_snapshot()}
        if extra:
            payload.update(extra)
        text = json.dumps(payload)
        dead: list[WebSocket] = []
        for ws in list(self._ws_clients):
            try:
                await ws.send_text(text)
            except Exception:
                dead.append(ws)
        for ws in dead:
            self._ws_clients.discard(ws)
