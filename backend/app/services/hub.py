"""Central CHIMERA X state coordinator, event processor, recognition bridge, and WebSocket hub."""

from __future__ import annotations

import asyncio
import json
import logging
from datetime import datetime
from typing import Any, Optional

from fastapi import WebSocket

from app.database.db import DatabaseManager
from app.hardware.serial_manager import SerialManager
from app.models.schemas import (
    ComponentStatus,
    EventSource,
    OperatingMode,
    SecurityState,
    SystemSettings,
    TelemetryPacket,
)
from app.services.camera_manager import CameraManager
from app.services.demo_service import DemoGenerator
from app.services.face_engine import FaceEngine
from app.services.recognition_service import RecognitionService

logger = logging.getLogger("chimera_x.hub")


class ChimeraXHub:
    """Coordinates MC8051 serial bridge, demo mode, ESP32-CAM, FaceEngine, SQLite, and WebSockets."""

    def __init__(self) -> None:
        self.started_at = datetime.now()
        self.db = DatabaseManager()
        self.settings: SystemSettings = self.db.load_settings()

        # Ensure camera module reflects confirmed hardware if blank or old default
        if not self.settings.camera.camera_module or self.settings.camera.camera_module == "OV2640":
            self.settings.camera.camera_module = "RHYX V21-45"

        # Always start in REAL HARDWARE mode (never auto-switch to DEMO!)
        self.mode: OperatingMode = OperatingMode.REAL

        self.camera = CameraManager(self.settings.camera)
        self.serial = SerialManager(
            on_packet=self._handle_serial_packet_sync,
            stale_timeout_s=self.settings.connection.stale_timeout_s,
        )
        self.demo = DemoGenerator(on_packet=self._handle_demo_packet)

        # Local CPU face recognition engine (YuNet + SFace — never triggers MC8051 buzzer)
        self.face_engine = FaceEngine()
        self.recognition = RecognitionService(
            db=self.db,
            camera=self.camera,
            engine=self.face_engine,
            get_settings=lambda: self.settings.face_recognition,
            on_event=self._handle_recognition_event_sync,
        )

        # Enforce privacy retention limits on startup
        try:
            pruned = self.db.prune_old_records(
                event_retention_days=self.settings.face_recognition.event_retention_days,
                snapshot_retention_days=self.settings.face_recognition.snapshot_retention_days,
            )
            self.recognition.remove_snapshot_files(pruned["snapshot_filenames"])
            if pruned["deleted_events"] > 0:
                logger.info("Pruned %d expired visitor events per retention policy.", pruned["deleted_events"])
        except Exception as exc:
            logger.warning("Retention pruning skipped: %s", exc)

        self._loop: Optional[asyncio.AbstractEventLoop] = None
        self._ws_clients: set[WebSocket] = set()

        # Latest authoritative snapshots kept strictly separated by mode
        self._latest_real: Optional[TelemetryPacket] = None
        self._latest_demo: Optional[TelemetryPacket] = None
        self._last_logged_state: dict[OperatingMode, Optional[SecurityState]] = {
            OperatingMode.REAL: None,
            OperatingMode.DEMO: None,
        }
        self._min_dist: dict[OperatingMode, Optional[float]] = {
            OperatingMode.REAL: None,
            OperatingMode.DEMO: None,
        }
        self._max_dist: dict[OperatingMode, Optional[float]] = {
            OperatingMode.REAL: None,
            OperatingMode.DEMO: None,
        }
        self._last_valid_dist: dict[OperatingMode, Optional[float]] = {
            OperatingMode.REAL: None,
            OperatingMode.DEMO: None,
        }
        self._last_alarm_time: dict[OperatingMode, Optional[str]] = {
            OperatingMode.REAL: None,
            OperatingMode.DEMO: None,
        }
        self._recent_real_history: list[dict[str, Any]] = []
        self._recent_demo_history: list[dict[str, Any]] = []

    def bind_loop(self, loop: asyncio.AbstractEventLoop) -> None:
        self._loop = loop

    def _handle_recognition_event_sync(self, payload: dict[str, Any]) -> None:
        """Broadcast live recognition status or visitor events over WebSocket."""
        message = {
            **payload,
            "visitor_summary": self.db.get_visitor_summary(include_demo=(self.mode == OperatingMode.DEMO)),
        }
        self._schedule_broadcast(message)

    def _handle_serial_packet_sync(self, packet: TelemetryPacket) -> None:
        event_obj = self._record_packet(packet, OperatingMode.REAL)
        if self.mode == OperatingMode.REAL:
            payload = self._build_ws_message(packet, event_obj)
            self._schedule_broadcast(payload)

    def _handle_demo_packet(self, packet: TelemetryPacket) -> None:
        event_obj = self._record_packet(packet, OperatingMode.DEMO)
        if self.mode == OperatingMode.DEMO:
            payload = self._build_ws_message(packet, event_obj)
            self._schedule_broadcast(payload)

    def _record_packet(
        self, packet: TelemetryPacket, bucket: OperatingMode
    ) -> Optional[dict[str, Any]]:
        if bucket == OperatingMode.REAL:
            self._latest_real = packet
            hist = self._recent_real_history
        else:
            self._latest_demo = packet
            hist = self._recent_demo_history

        if packet.sensor_valid and packet.distance_cm is not None:
            d = packet.distance_cm
            self._last_valid_dist[bucket] = d
            prev_min = self._min_dist[bucket]
            prev_max = self._max_dist[bucket]
            self._min_dist[bucket] = d if prev_min is None else min(prev_min, d)
            self._max_dist[bucket] = d if prev_max is None else max(prev_max, d)

        if packet.alarm:
            self._last_alarm_time[bucket] = packet.timestamp

        hist.append(
            {
                "time": packet.timestamp[11:19] if len(packet.timestamp) >= 19 else packet.timestamp,
                "timestamp": packet.timestamp,
                "distance_cm": packet.distance_cm if packet.sensor_valid else None,
                "state": packet.state.value,
                "alarm": packet.alarm,
                "sensor_valid": packet.sensor_valid,
            }
        )
        if len(hist) > 60:
            del hist[0 : len(hist) - 60]

        try:
            self.db.insert_telemetry_sample(packet)
        except Exception as exc:
            logger.warning("Failed to persist telemetry sample: %s", exc)

        prev_state = self._last_logged_state[bucket]
        self._last_logged_state[bucket] = packet.state
        should_log_event = (
            prev_state != packet.state
            or packet.state == SecurityState.SENSOR_ERROR
            or (packet.state == SecurityState.DANGER and packet.alarm)
        )
        if should_log_event:
            note = None
            if packet.source == EventSource.DEMO:
                note = "DEMO DATA — generated example reading"
            elif packet.source == EventSource.SIMULATED_SERIAL:
                note = "Simulated UART frame injected via Diagnostics harness"
            elif packet.state == SecurityState.SENSOR_ERROR:
                note = "HC-SR04 timeout or invalid reading reported by MC8051"
            elif packet.state == SecurityState.DANGER:
                note = "MC8051 activated danger alarm state"

            ev = self.db.insert_event(packet, self.camera.status, note=note)
            return ev.model_dump(mode="json")
        return None

    def _build_ws_message(
        self, packet: TelemetryPacket, event: Optional[dict[str, Any]]
    ) -> dict[str, Any]:
        return {
            "type": "telemetry",
            "mode": self.mode.value,
            "telemetry": packet.model_dump(mode="json"),
            "event": event,
            "status": self.get_status_snapshot(),
        }

    def _schedule_broadcast(self, message: dict[str, Any]) -> None:
        if self._loop and self._loop.is_running():
            asyncio.run_coroutine_threadsafe(self.broadcast(message), self._loop)

    async def broadcast(self, message: dict[str, Any]) -> None:
        if not self._ws_clients:
            return
        text = json.dumps(message)
        stale_clients: list[WebSocket] = []
        for ws in list(self._ws_clients):
            try:
                await ws.send_text(text)
            except Exception:
                stale_clients.append(ws)
        for ws in stale_clients:
            self._ws_clients.discard(ws)

    async def register_ws(self, ws: WebSocket) -> None:
        await ws.accept()
        self._ws_clients.add(ws)
        await ws.send_text(
            json.dumps({"type": "snapshot", "status": self.get_status_snapshot()})
        )

    def unregister_ws(self, ws: WebSocket) -> None:
        self._ws_clients.discard(ws)

    async def set_mode(self, new_mode: OperatingMode) -> dict[str, Any]:
        if new_mode == self.mode:
            return self.get_status_snapshot()

        self.mode = new_mode
        if new_mode == OperatingMode.DEMO:
            existing = self.db.get_events(mode="DEMO", limit=1)
            if existing["total"] == 0 and not self._recent_demo_history:
                self.demo.seed_initial_history(14)
            await self.demo.start()
        else:
            await self.demo.stop()

        snapshot = self.get_status_snapshot()
        await self.broadcast({"type": "mode_changed", "status": snapshot})
        return snapshot

    def update_settings(self, new_settings: SystemSettings) -> SystemSettings:
        saved = self.db.save_settings(new_settings)
        self.settings = saved
        self.camera.update_settings(saved.camera)
        self.serial.stale_timeout_s = saved.connection.stale_timeout_s
        return saved

    def get_status_snapshot(self) -> dict[str, Any]:
        now = datetime.now()
        backend_uptime = int((now - self.started_at).total_seconds())

        if self.mode == OperatingMode.DEMO:
            latest = self._latest_demo
            is_stale = False
            mc_conn_status = ComponentStatus.CONNECTED.value
            hist = self._recent_demo_history
            event_count_data = self.db.get_events("DEMO", limit=1)["total"]
        else:
            latest = self._latest_real
            serial_st = self.serial.get_status()
            is_stale = True
            if latest is not None:
                try:
                    age = (now - datetime.fromisoformat(latest.timestamp)).total_seconds()
                    is_stale = age > self.settings.connection.stale_timeout_s
                except ValueError:
                    is_stale = True
            mc_conn_status = (
                ComponentStatus.CONNECTED.value
                if (serial_st["status"] == ComponentStatus.CONNECTED.value and not is_stale)
                else (
                    ComponentStatus.INITIALIZING.value
                    if serial_st["status"] == ComponentStatus.INITIALIZING.value
                    else (
                        ComponentStatus.ERROR.value
                        if serial_st["status"] == ComponentStatus.ERROR.value
                        else ComponentStatus.DISCONNECTED.value
                    )
                )
            )
            hist = self._recent_real_history
            event_count_data = self.db.get_events("REAL", limit=1)["total"]

        if latest is None:
            effective_state = SecurityState.DISCONNECTED
            telemetry_dict = None
        elif self.mode == OperatingMode.REAL and is_stale:
            effective_state = SecurityState.DISCONNECTED
            copy_pkt = latest.model_copy(update={"stale": True})
            telemetry_dict = copy_pkt.model_dump(mode="json")
        else:
            effective_state = latest.state
            telemetry_dict = latest.model_dump(mode="json")

        return {
            "mode": self.mode.value,
            "timestamp": now.isoformat(),
            "backend_uptime_seconds": backend_uptime,
            "effective_state": effective_state.value,
            "is_stale": is_stale if latest is not None else False,
            "telemetry": telemetry_dict,
            "stats": {
                "last_valid_distance_cm": self._last_valid_dist[self.mode],
                "min_distance_cm": self._min_dist[self.mode],
                "max_distance_cm": self._max_dist[self.mode],
                "last_alarm_time": self._last_alarm_time[self.mode],
                "total_stored_events": event_count_data,
                "hw_event_count": latest.event_count if latest else None,
            },
            "recent_history": hist[-40:],
            "mc8051_status": mc_conn_status,
            "camera": self.camera.get_status(),
            "serial": self.serial.get_status(),
            "thresholds": self.settings.thresholds.model_dump(mode="json"),
            "recognition": self.recognition.get_status(),
            "visitor_summary": self.db.get_visitor_summary(include_demo=(self.mode == OperatingMode.DEMO)),
        }

    def get_diagnostics(self) -> dict[str, Any]:
        snap = self.get_status_snapshot()
        latest = snap["telemetry"]
        serial_st = snap["serial"]
        cam_st = snap["camera"]
        rec_st = snap["recognition"]

        return {
            "mode": self.mode.value,
            "backend_status": ComponentStatus.CONNECTED.value,
            "backend_uptime_seconds": snap["backend_uptime_seconds"],
            "mc8051": {
                "controller_id": "Nuvoton W78E052D (8051 Core, 8KB Flash)",
                "board": "8051 I2C PRO-2 Trainer Board",
                "connection_status": snap["mc8051_status"],
                "firmware_version": latest["firmware_version"] if latest else None,
                "last_received_data": latest["timestamp"] if latest else None,
                "raw_frame": latest["raw_frame"] if latest else None,
                "is_stale": snap["is_stale"],
                "serial_status": serial_st["status"],
                "sensor_status": (
                    ComponentStatus.ERROR.value
                    if (latest and not latest["sensor_valid"])
                    else (
                        ComponentStatus.CONNECTED.value
                        if (latest and latest["sensor_valid"] and not snap["is_stale"])
                        else ComponentStatus.UNKNOWN.value
                    )
                ),
                "lcd_status": latest["lcd_status"] if (latest and latest["lcd_status"]) else ComponentStatus.UNKNOWN.value,
                "buzzer_status": (
                    ("ACTIVE" if latest["alarm"] else "STANDBY")
                    if (latest and not snap["is_stale"])
                    else ComponentStatus.UNKNOWN.value
                ),
                "data_source": latest["source"] if latest else None,
                "explanation": (
                    "Running in DEMO MODE with generated example telemetry."
                    if self.mode == OperatingMode.DEMO
                    else (
                        "Active telemetry stream received from MC8051 serial bridge."
                        if snap["mc8051_status"] == ComponentStatus.CONNECTED.value and not snap["is_stale"]
                        else (
                            serial_st["last_error"]
                            or "No active UART telemetry from W78E052D. Connect the USB-to-serial port and select the COM port + baud rate (typically 9600)."
                        )
                    )
                ),
            },
            "esp32_cam": {
                "module": f"AI-Thinker ESP32-CAM ({cam_st['camera_module']})",
                "role": "Dedicated Wi-Fi Camera Subsystem (No AI / No Security Logic)",
                "availability": cam_st["status"],
                "wifi_status": cam_st["wifi_status"],
                "stream_status": cam_st["status"],
                "configured_ip": cam_st["configured_ip"],
                "stream_url": cam_st["stream_url"],
                "last_successful_connection": cam_st["last_successful_connection"],
                "explanation": cam_st["last_error"]
                or (
                    "ESP32-CAM endpoint is reachable."
                    if cam_st["status"] == ComponentStatus.CONNECTED.value
                    else "Configure the ESP32-CAM (RHYX V21-45) IP address from Arduino IDE Serial Monitor."
                ),
            },
            "face_recognition": rec_st,
            "serial_bridge": serial_st,
            "unverified_hardware_items": [
                {
                    "item": "W78E052D Crystal Frequency",
                    "status": "REQUIRES VERIFICATION",
                    "detail": "Commonly 11.0592 MHz on 8051 trainer boards for exact 9600 baud (TH1=0xFD in 12T mode). Confirm oscillator marking on the I2C PRO-2 board.",
                },
                {
                    "item": "HC-SR04 TRIG / ECHO Pin Mapping",
                    "status": "REQUIRES VERIFICATION",
                    "detail": "Verify exact port pins (e.g., P1.x or P3.x) on the 8051 I2C PRO-2 header before compiling Keil µVision firmware.",
                },
                {
                    "item": "16×2 LCD Pin Mapping (4-bit vs 8-bit)",
                    "status": "REQUIRES VERIFICATION",
                    "detail": "Confirm RS, RW, EN, and data bus pins wired on the trainer board socket, plus 10kΩ contrast potentiometer.",
                },
                {
                    "item": "Active Buzzer & Status LED Pins",
                    "status": "REQUIRES VERIFICATION",
                    "detail": "Verify active-HIGH vs active-LOW transistor driver polarity on the onboard buzzer/LED header.",
                },
                {
                    "item": "W78E052D Live UART Protocol & ISP Switch",
                    "status": "REQUIRES VERIFICATION",
                    "detail": "Confirm TXD/RXD (P3.1/P3.0) routing through the USB-to-serial chip (CH340/CP2102) and confirm whether firmware outputs JSON, KV, or CSV.",
                },
                {
                    "item": "RHYX V21-45 Pixel Format & JPEG Output",
                    "status": "REQUIRES VERIFICATION",
                    "detail": "RHYX V21-45 lacks hardware JPEG compression (outputs RGB565/YUV422). Verify software-encoded JPEG works on /capture or :81/stream, and ensure 5V/1A+ supply.",
                },
            ],
        }
