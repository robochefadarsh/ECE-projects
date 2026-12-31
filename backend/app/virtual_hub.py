"""Central Virtual 8051 CHIMERA X Runtime Hub."""

from __future__ import annotations

import asyncio
import json
import logging
from datetime import datetime
from typing import Any, Optional

from fastapi import WebSocket

from app.models.schemas import CameraSettings, FaceRecognitionSettings, TelemetryPacket
from app.modules.camera_manager import LaptopCameraManager
from app.modules.database import VirtualDatabase
from app.modules.face_recognition import FaceEngine
from app.modules.identity_registry import IdentityRegistry
from app.modules.physical_8051 import Physical8051Adapter
from app.modules.security_engine import SecurityPolicyEngine
from app.modules.visitor_logger import VisitorLogger
from app.services.camera_manager import CameraManager as Esp32CameraManager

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
            # Dual-mode interchangeable hardware settings
            "hardware_mode": saved.get("hardware_mode", "SIMULATED"),
            "serial_port": str(saved.get("serial_port", "")),
            "serial_baud_rate": int(saved.get("serial_baud_rate", 9600)),
            "stale_timeout_s": float(saved.get("stale_timeout_s", 6.0)),
            "camera_source": str(saved.get("camera_source", "LAPTOP_WEBCAM")),
            "esp32_base_url": str(saved.get("esp32_base_url", "")),
            "esp32_camera_module": str(saved.get("esp32_camera_module", "RHYX V21-45")),
        }

        self.hardware_mode: str = (
            "ACTUAL" if self.settings["hardware_mode"] == "ACTUAL" else "SIMULATED"
        )

        self.engine = FaceEngine()
        self.registry = IdentityRegistry(self.db, self.engine)
        self.camera = LaptopCameraManager()
        self.esp32 = Esp32CameraManager(
            CameraSettings(
                base_url=self.settings["esp32_base_url"],
                camera_module=self.settings["esp32_camera_module"],
            )
        )
        self.logger = VisitorLogger(self.db, self.engine)
        self.security = SecurityPolicyEngine(
            warning_max_cm=self.settings["warning_max_cm"],
            danger_max_cm=self.settings["danger_max_cm"],
            alarm_on_unknown_face=self.settings["alarm_on_unknown_face"],
            buzzer_on_warning=self.settings["buzzer_on_warning"],
        )
        self.physical = Physical8051Adapter(stale_timeout_s=self.settings["stale_timeout_s"])
        self.physical.set_update_callback(self._handle_physical_packet_sync)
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

    def _handle_physical_packet_sync(self, packet: TelemetryPacket) -> None:
        """Called from PySerial reader thread or bench UART frame injector."""
        src = "ACTUAL_HARDWARE" if packet.source.value == "HARDWARE" else "SIMULATED_SERIAL"
        self.db.record_sensor_sample(
            timestamp=packet.timestamp,
            distance_cm=packet.distance_cm if packet.sensor_valid else None,
            echo_time_us=int(round(packet.distance_cm * 58)) if (packet.sensor_valid and packet.distance_cm is not None) else None,
            sensor_valid=packet.sensor_valid,
            security_state=packet.state.value,
            source=src,
        )
        self.logger.maybe_log_controller_transition(
            security_state=packet.state.value,
            reason_code=f"HW_{packet.state.value}",
            reason_text=f"Physical W78E052D reported {packet.state.value}" + (f" ({packet.distance_cm} cm)" if packet.distance_cm is not None else " (invalid reading)"),
            distance_cm=packet.distance_cm if packet.sensor_valid else None,
            echo_time_us=int(round(packet.distance_cm * 58)) if (packet.sensor_valid and packet.distance_cm is not None) else None,
            buzzer_active=packet.alarm,
            camera_status=self.camera.status,
            data_source=src,
        )
        if self._loop and self._loop.is_running() and self.hardware_mode == "ACTUAL":
            asyncio.run_coroutine_threadsafe(self.broadcast_state("physical_telemetry"), self._loop)

    def set_hardware_mode(self, mode: str) -> dict[str, Any]:
        target = "ACTUAL" if mode.upper() == "ACTUAL" else "SIMULATED"
        if target == self.hardware_mode:
            return self.get_snapshot()

        self.hardware_mode = target
        self.settings["hardware_mode"] = target
        self.db.save_settings_dict(self.settings)

        if target == "ACTUAL":
            # Stop virtual auto-sweep so simulated readings never pollute actual mode
            self.security.sensor.set_auto_mode(False)
            self.logger.reset_tracker()
        else:
            # Close physical serial safely when returning to Simulated mode
            self.physical.disconnect()
            self.logger.reset_tracker()
            self.security.tick()

        return self.get_snapshot()

    async def _auto_tick_loop(self) -> None:
        """Ticks the Virtual 8051 in SIMULATED mode, or checks stale serial in ACTUAL mode."""
        while True:
            await asyncio.sleep(0.4)
            try:
                if self.hardware_mode == "ACTUAL":
                    continue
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
        self.physical.set_stale_timeout(float(merged.get("stale_timeout_s", 6.0)))
        if "esp32_base_url" in updates or "esp32_camera_module" in updates:
            self.esp32.update_settings(
                CameraSettings(
                    base_url=str(merged.get("esp32_base_url", "")),
                    camera_module=str(merged.get("esp32_camera_module", "RHYX V21-45")),
                )
            )
        self.settings = merged
        self.db.save_settings_dict(merged)
        if self.hardware_mode == "SIMULATED":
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

        # Step 2: Feed recognition signal into authoritative controller (virtual only; never overrides real 8051!)
        if self.hardware_mode == "SIMULATED":
            ctrl_state = self.security.update_recognition_signal(
                faces_detected=len(faces),
                authorised_names=authorised_names,
                unknown_count=unknown_count,
                quality_rejected_count=rejected_count,
                ambiguous_count=ambiguous_count,
                camera_active=(self.camera.status == "CONNECTED" or data_source == "REAL_CAMERA"),
            )
            reading = self.security.sensor.get_state()["reading"]
        else:
            ctrl_state = self.physical.get_state()
            reading = {
                "distance_cm": ctrl_state["distance_cm"],
                "echo_time_us": ctrl_state["echo_time_us"],
            }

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

        is_actual = self.hardware_mode == "ACTUAL"
        if is_actual:
            phys = self.physical.get_state()
            controller_state = phys
            lcd_state = phys["lcd"]
            buzzer_state = phys["buzzer"]
            sensor_state = {
                "sensor_type": "HC-SR04 (PHYSICAL via MC8051)",
                "connected": phys["sensor_status"] == "OK",
                "auto_mode": False,
                "interval_ms": 0,
                "manual_distance_cm": phys["distance_cm"] if phys["distance_cm"] is not None else 0,
                "trig_pulse_count": phys["cycle_count"],
                "formula": "Reported by physical W78E052D over UART",
                "reading": {
                    "distance_cm": phys["distance_cm"],
                    "echo_time_us": phys["echo_time_us"],
                    "trig_active": phys["cpu_status"] == "CONNECTED",
                    "echo_active": phys["sensor_status"] == "OK",
                    "sensor_valid": phys["sensor_status"] == "OK",
                    "status": phys["sensor_status"],
                    "error_reason": None if phys["sensor_status"] == "OK" else phys["reason_text"],
                    "source": phys["data_source"] or "ACTUAL_HARDWARE",
                    "timestamp": phys["last_eval_at"],
                },
                "history": [],
            }
            mode_banner = "ACTUAL HARDWARE MODE — PHYSICAL MC8051"
        else:
            controller_state = self.security.controller.get_state()
            sensor_state = self.security.sensor.get_state()
            lcd_state = self.security.lcd.get_state()
            buzzer_state = self.security.buzzer.get_state()
            mode_banner = "VIRTUAL 8051 — SIMULATION MODE"

        return {
            "mode_banner": mode_banner,
            "hardware_mode": self.hardware_mode,
            "timestamp": datetime.now().isoformat(),
            "virtual_8051": controller_state,
            "sensor": sensor_state,
            "lcd": lcd_state,
            "buzzer": buzzer_state,
            "physical_hardware": {
                "serial": self.physical.serial.get_status(),
                "ports": self.physical.list_ports(),
                "esp32": self.esp32.get_status(),
                "camera_source": self.settings.get("camera_source", "LAPTOP_WEBCAM"),
            },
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
