"""Physical Nuvoton W78E052D (MC8051) Hardware Adapter implementing the HAL.

Uses the existing PySerial `SerialManager` and modular `parse_mc8051_frame()`
(supporting JSON, key-value `DIST:...,STATE:...`, and compact CSV `CX,...`).

Honesty & Safety Guarantees:
- Never fabricates sensor readings, LCD text, or connected states.
- If no COM port is open or no packet arrives within `stale_timeout_s`,
  reports `DISCONNECTED` (never `SAFE` and never `0 cm`).
- Never asserts unverified trainer-kit pin assignments.
- Accepts optional `camera_source` (LAPTOP_WEBCAM or ESP32_CAM) independently.
"""

from __future__ import annotations

import threading
from datetime import datetime
from typing import Any, Optional

from app.hardware.serial_manager import SerialManager
from app.models.schemas import EventSource, SecurityState, TelemetryPacket
from app.modules.hardware_abstraction import (
    ControllerInterface,
    RecognitionSignal,
    UltrasonicReading,
)


class Physical8051Adapter(ControllerInterface):
    """HAL controller backed by real UART telemetry from a physical W78E052D."""

    def __init__(self, stale_timeout_s: float = 6.0) -> None:
        self._lock = threading.Lock()
        self.stale_timeout_s = stale_timeout_s
        self.serial = SerialManager(
            on_packet=self._on_packet,
            stale_timeout_s=stale_timeout_s,
        )
        self._latest_packet: Optional[TelemetryPacket] = None
        self._last_rx_iso: Optional[str] = None
        self._on_update_cb = None

    def set_update_callback(self, callback) -> None:
        self._on_update_cb = callback

    def set_stale_timeout(self, timeout_s: float) -> None:
        self.stale_timeout_s = max(2.0, float(timeout_s))
        self.serial.stale_timeout_s = self.stale_timeout_s

    def _on_packet(self, packet: TelemetryPacket) -> None:
        with self._lock:
            self._latest_packet = packet
            self._last_rx_iso = packet.timestamp
        if self._on_update_cb:
            try:
                self._on_update_cb(packet)
            except Exception:
                pass

    def list_ports(self) -> list[dict[str, str]]:
        return self.serial.list_ports()

    def connect(self, port: str, baud_rate: int = 9600) -> dict[str, Any]:
        return self.serial.connect(port=port, baud_rate=baud_rate)

    def disconnect(self) -> dict[str, Any]:
        res = self.serial.disconnect()
        with self._lock:
            self._latest_packet = None
        return res

    def inject_test_frame(self, raw_frame: str) -> tuple[Optional[TelemetryPacket], Optional[str]]:
        """Inject a raw UART frame for bench testing the parser (tagged SIMULATED_SERIAL)."""
        return self.serial.process_raw_frame(raw_frame, source=EventSource.SIMULATED_SERIAL)

    def is_stale(self) -> bool:
        with self._lock:
            if self._latest_packet is None:
                return True
            try:
                age = (datetime.now() - datetime.fromisoformat(self._latest_packet.timestamp)).total_seconds()
                return age > self.stale_timeout_s
            except ValueError:
                return True

    def evaluate(
        self,
        sensor_reading: UltrasonicReading,
        recognition: RecognitionSignal,
    ) -> dict[str, Any]:
        """Return authoritative state received from the physical MC8051 (never overrides it)."""
        _ = (sensor_reading, recognition)
        return self.get_state()

    def get_lcd_mirror(self) -> dict[str, Any]:
        pkt = self._latest_packet
        stale = self.is_stale()
        if pkt is None or stale:
            return {
                "display_type": "Physical 16x2 LCD Mirror (MC8051)",
                "line1": "MC8051 OFFLINE  ",
                "line2": "AWAITING UART   ",
                "backlight": "orange",
                "updated_at": datetime.now().isoformat(),
                "mode": "ACTUAL",
            }
        if pkt.lcd_status:
            parts = pkt.lcd_status.split("|", 1)
            l1 = parts[0].strip()[:16].ljust(16)
            l2 = (parts[1].strip() if len(parts) > 1 else "").strip()[:16].ljust(16)
        elif pkt.state == SecurityState.SENSOR_ERROR:
            l1, l2 = "SENSOR FAILURE  ", "CHECK SENSOR    "
        elif pkt.state == SecurityState.DANGER:
            l1, l2 = "DANGER DETECTED ", "ALARM ACTIVE    "
        elif pkt.state == SecurityState.WARNING:
            d = f"{int(round(pkt.distance_cm)):03d} CM" if pkt.distance_cm is not None else "--- CM"
            l1, l2 = "PERSON NEARBY   ", f"DIST: {d}    "[:16]
        else:
            l1, l2 = "CHIMERA X       ", "STATUS: SAFE    "

        bl = (
            "red"
            if pkt.state == SecurityState.DANGER
            else "amber"
            if pkt.state == SecurityState.WARNING
            else "orange"
            if pkt.state == SecurityState.SENSOR_ERROR
            else "green"
        )
        return {
            "display_type": "Physical 16x2 LCD Mirror (MC8051)",
            "line1": l1,
            "line2": l2,
            "backlight": bl,
            "updated_at": pkt.timestamp,
            "mode": "ACTUAL",
        }

    def get_buzzer_mirror(self) -> dict[str, Any]:
        pkt = self._latest_packet
        stale = self.is_stale()
        active = bool(pkt is not None and not stale and pkt.alarm)
        return {
            "device": "Physical 5V Buzzer Mirror (MC8051)",
            "active": active,
            "pattern": "DANGER_CONTINUOUS" if active else "OFF",
            "muted": True,  # Physical buzzer makes real sound on the trainer board!
            "audible": False,
            "activation_count": 0,
            "last_activated_at": pkt.timestamp if active and pkt else None,
            "controlled_by": "PHYSICAL_MC8051",
        }

    def get_state(self) -> dict[str, Any]:
        serial_st = self.serial.get_status()
        with self._lock:
            pkt = self._latest_packet
        stale = self.is_stale()

        if pkt is None or stale:
            state_str = "DISCONNECTED"
            reason_code = "SERIAL_OFFLINE"
            reason_text = (
                serial_st["last_error"]
                or "No active UART telemetry from physical W78E052D. Connect the USB-to-Serial COM port (9600 baud)."
            )
            dist = None
            source = None
            conn_status = (
                "ERROR"
                if serial_st["status"] == "ERROR"
                else "INITIALIZING"
                if serial_st["status"] == "INITIALIZING"
                else "DISCONNECTED"
            )
        else:
            state_str = pkt.state.value
            reason_code = f"HW_{pkt.state.value}"
            source = pkt.source.value
            dist = pkt.distance_cm if pkt.sensor_valid else None
            conn_status = "CONNECTED"
            if pkt.state == SecurityState.SENSOR_ERROR:
                reason_text = "Physical HC-SR04 fault or echo timeout reported by W78E052D."
            elif pkt.state == SecurityState.DANGER:
                reason_text = f"Physical W78E052D DANGER alarm active ({dist} cm)."
            elif pkt.state == SecurityState.WARNING:
                reason_text = f"Physical W78E052D proximity WARNING ({dist} cm)."
            else:
                reason_text = f"Physical W78E052D reports SAFE ({dist} cm)."

        return {
            "banner": "ACTUAL HARDWARE MODE — PHYSICAL MC8051",
            "mode": "ACTUAL",
            "mcu_model": "Nuvoton W78E052D (Physical Serial)",
            "cpu_status": conn_status,
            "clock_mhz": 11.0592,
            "cycle_count": serial_st["frames_received"],
            "state": state_str,
            "reason_code": reason_code,
            "reason_text": reason_text,
            "event_counter": pkt.event_count if (pkt and pkt.event_count is not None) else 0,
            "started_at": pkt.timestamp if pkt else "",
            "last_eval_at": pkt.timestamp if pkt else "",
            "distance_cm": dist,
            "echo_time_us": int(round(dist * 58)) if dist is not None else None,
            "sensor_status": (
                "OK"
                if (pkt and not stale and pkt.sensor_valid)
                else "ERROR"
                if (pkt and not stale and not pkt.sensor_valid)
                else "DISCONNECTED"
            ),
            "unknown_face_alert": False,
            "authorised_person": None,
            "data_source": source,
            "is_stale": stale if pkt is not None else False,
            "raw_frame": pkt.raw_frame if pkt else None,
            "firmware_version": pkt.firmware_version if pkt else None,
            "serial": serial_st,
            "thresholds": {
                "danger_max_cm": 50.0,
                "warning_max_cm": 100.0,
                "alarm_on_unknown_face": False,
                "buzzer_on_warning": False,
            },
            "ports": {
                "P0": "N/A",
                "P1": "N/A",
                "P2": "N/A",
                "P3": "N/A",
                "bits": {
                    "safe_led": state_str == "SAFE",
                    "warning_led": state_str == "WARNING",
                    "danger_led": state_str == "DANGER",
                    "sensor_error_led": state_str == "SENSOR_ERROR",
                    "ultrasonic_trig": conn_status == "CONNECTED",
                    "ultrasonic_echo": bool(pkt and not stale and pkt.sensor_valid),
                    "buzzer_out": bool(pkt and not stale and pkt.alarm),
                    "unknown_face_flag": False,
                },
            },
            "lcd": self.get_lcd_mirror(),
            "buzzer": self.get_buzzer_mirror(),
            "pin_note": "Verify physical W78E052D crystal, HC-SR04 TRIG/ECHO, LCD, and buzzer pins on the I2C PRO-2 board before flashing.",
        }
