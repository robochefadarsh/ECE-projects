"""Software Emulation of the Nuvoton W78E052D (8051) Microcontroller.

This module is the authoritative decision-maker in VIRTUAL MODE.
It receives HC-SR04 sensor readings (virtual today, serial tomorrow) and
optional AI recognition policy signals, computes the final security state,
updates virtual 8051 I/O ports (P0, P1, P2, P3), writes the 16x2 LCD lines,
and drives the 5V active buzzer output.

Clearly tagged: "VIRTUAL 8051 — SIMULATION MODE" (never pretends real HW).
No physical trainer-kit pin assignments are claimed as verified.
"""

from __future__ import annotations

import threading
from datetime import datetime
from typing import Any, Optional

from app.modules.buzzer_simulator import BuzzerSimulator
from app.modules.hardware_abstraction import (
    BuzzerPattern,
    ControllerInterface,
    RecognitionSignal,
    SecurityLevel,
    UltrasonicReading,
)
from app.modules.lcd_simulator import LCDSimulator


class Virtual8051Controller(ControllerInterface):
    """Emulated Nuvoton W78E052D executing CHIMERA X security logic."""

    def __init__(
        self,
        lcd: LCDSimulator,
        buzzer: BuzzerSimulator,
        warning_max_cm: float = 100.0,
        danger_max_cm: float = 50.0,
        alarm_on_unknown_face: bool = False,
        buzzer_on_warning: bool = False,
    ) -> None:
        self._lock = threading.Lock()
        self.lcd = lcd
        self.buzzer = buzzer

        self.warning_max_cm = float(warning_max_cm)
        self.danger_max_cm = float(danger_max_cm)
        self.alarm_on_unknown_face = bool(alarm_on_unknown_face)
        self.buzzer_on_warning = bool(buzzer_on_warning)

        self.cpu_status: str = "RUNNING"
        self.clock_mhz: float = 11.0592
        self.cycle_count: int = 0
        self.state: SecurityLevel = "SAFE"
        self.reason_code: str = "CLEAR"
        self.reason_text: str = "Perimeter clear — monitoring active"
        self.event_counter: int = 0
        self.started_at: str = datetime.now().isoformat()
        self.last_eval_at: str = datetime.now().isoformat()
        self.last_distance_cm: Optional[float] = None
        self.last_echo_us: Optional[int] = None
        self.last_sensor_status: str = "OK"
        self.last_unknown_alert: bool = False
        self.last_authorised_name: Optional[str] = None

        # Virtual 8051 SFR / port bit maps (purely simulated logical representation!)
        self.ports: dict[str, int] = {
            "P0": 0x00,  # Virtual LCD data bus byte snapshot
            "P1": 0x00,  # Virtual ultrasonic TRIG/ECHO logical lines
            "P2": 0x01,  # Virtual status LED indicators (bit0=SAFE, bit1=WARN, bit2=DANGER, bit3=ERR)
            "P3": 0x00,  # Virtual buzzer + control bits (bit7=BUZZER, bit6=UNK_FLAG)
        }

    def configure(
        self,
        warning_max_cm: Optional[float] = None,
        danger_max_cm: Optional[float] = None,
        alarm_on_unknown_face: Optional[bool] = None,
        buzzer_on_warning: Optional[bool] = None,
    ) -> None:
        with self._lock:
            new_warn = self.warning_max_cm if warning_max_cm is None else float(warning_max_cm)
            new_danger = self.danger_max_cm if danger_max_cm is None else float(danger_max_cm)
            if new_danger >= new_warn:
                raise ValueError("Danger threshold must be strictly less than Warning threshold.")
            self.warning_max_cm = new_warn
            self.danger_max_cm = new_danger
            if alarm_on_unknown_face is not None:
                self.alarm_on_unknown_face = bool(alarm_on_unknown_face)
            if buzzer_on_warning is not None:
                self.buzzer_on_warning = bool(buzzer_on_warning)

    def evaluate(
        self,
        sensor_reading: UltrasonicReading,
        recognition: RecognitionSignal,
    ) -> dict[str, Any]:
        """Authoritative Virtual 8051 control loop tick."""
        now_iso = datetime.now().isoformat()

        with self._lock:
            prev_state = self.state
            self.cycle_count += 1
            self.last_eval_at = now_iso
            self.last_distance_cm = sensor_reading.distance_cm
            self.last_echo_us = sensor_reading.echo_time_us
            self.last_sensor_status = sensor_reading.status
            self.last_unknown_alert = recognition.unknown_count > 0
            self.last_authorised_name = (
                recognition.authorised_names[0] if recognition.authorised_names else None
            )

            buzzer_active = False
            buzzer_pattern: BuzzerPattern = "OFF"

            # Priority 1: Sensor fault MUST NEVER be interpreted as 0 cm or danger!
            if not sensor_reading.sensor_valid or sensor_reading.distance_cm is None:
                new_state: SecurityLevel = "SENSOR_ERROR"
                reason_code = "SENSOR_FAULT"
                reason_text = sensor_reading.error_reason or "HC-SR04 fault — check sensor"
                lcd_l1 = "SENSOR FAILURE"
                lcd_l2 = "CHECK SENSOR"
                backlight = "orange"
                p2 = 0x08  # bit3 = SENSOR_ERROR LED
                p3 = 0x00
            else:
                d = sensor_reading.distance_cm
                d_str = f"{int(round(d)):03d} CM"

                # Priority 2: Confirmed ultrasonic DANGER (0–danger_max_cm, default 0–50 cm)
                if d <= self.danger_max_cm:
                    new_state = "DANGER"
                    reason_code = "PROXIMITY_DANGER"
                    reason_text = f"Object at {d:.1f} cm (≤ {self.danger_max_cm:.0f} cm) — alarm active"
                    lcd_l1 = "DANGER DETECTED"
                    lcd_l2 = "ALARM ACTIVE"
                    backlight = "red"
                    buzzer_active = True
                    buzzer_pattern = "DANGER_CONTINUOUS"
                    p2 = 0x04  # bit2 = DANGER LED
                    p3 = 0x80  # bit7 = BUZZER ON
                # Priority 3: Unknown face escalation ONLY if operator enabled policy
                elif recognition.unknown_count > 0 and self.alarm_on_unknown_face:
                    new_state = "DANGER"
                    reason_code = "UNKNOWN_POLICY_ESCALATION"
                    reason_text = "Unrecognised person escalated per operator policy"
                    lcd_l1 = "UNKNOWN PERSON"
                    lcd_l2 = "ALARM ACTIVE"
                    backlight = "red"
                    buzzer_active = True
                    buzzer_pattern = "DANGER_CONTINUOUS"
                    p2 = 0x04
                    p3 = 0xC0
                # Priority 4: Ultrasonic WARNING (51–100 cm default)
                elif d <= self.warning_max_cm:
                    new_state = "WARNING"
                    reason_code = (
                        "PROXIMITY_AND_UNKNOWN" if recognition.unknown_count > 0 else "PROXIMITY_WARNING"
                    )
                    reason_text = (
                        f"Person nearby at {d:.1f} cm + unrecognised face — verify identity"
                        if recognition.unknown_count > 0
                        else f"Object detected at {d:.1f} cm (warning zone)"
                    )
                    lcd_l1 = "UNKNOWN PERSON" if recognition.unknown_count > 0 else "PERSON NEARBY"
                    lcd_l2 = "VERIFY IDENTITY" if recognition.unknown_count > 0 else f"DIST: {d_str}"
                    backlight = "amber"
                    if self.buzzer_on_warning:
                        buzzer_active = True
                        buzzer_pattern = "WARNING_PULSE"
                    p2 = 0x02  # bit1 = WARNING LED
                    p3 = (0x80 if buzzer_active else 0x00) | (0x40 if recognition.unknown_count > 0 else 0x00)
                # Priority 5: Unknown person while ultrasonic is clear -> WARNING (NO buzzer by default!)
                elif recognition.unknown_count > 0:
                    new_state = "WARNING"
                    reason_code = "UNKNOWN_IDENTITY"
                    reason_text = "Unrecognised face detected — verification required (buzzer stays OFF)"
                    lcd_l1 = "UNKNOWN PERSON"
                    lcd_l2 = "VERIFY IDENTITY"
                    backlight = "amber"
                    if self.buzzer_on_warning:
                        buzzer_active = True
                        buzzer_pattern = "WARNING_PULSE"
                    p2 = 0x02
                    p3 = 0x40 | (0x80 if buzzer_active else 0x00)
                # Priority 6: SAFE
                else:
                    new_state = "SAFE"
                    reason_code = "CLEAR"
                    if recognition.authorised_names:
                        auth_name = recognition.authorised_names[0][:14].upper()
                        reason_text = f"Authorised person present ({recognition.authorised_names[0]}) — distance {d:.1f} cm"
                        lcd_l1 = "AUTHORISED OK"
                        lcd_l2 = auth_name
                    else:
                        reason_text = f"Perimeter clear — distance {d:.1f} cm"
                        lcd_l1 = "CHIMERA X"
                        lcd_l2 = "STATUS: SAFE"
                    backlight = "green"
                    p2 = 0x01  # bit0 = SAFE LED
                    p3 = 0x00

            # Virtual port snapshots
            self.ports["P0"] = ord(lcd_l1[0]) if lcd_l1 else 0x20
            self.ports["P1"] = (0x01 if sensor_reading.trig_active else 0x00) | (
                0x02 if sensor_reading.echo_active else 0x00
            )
            self.ports["P2"] = p2
            self.ports["P3"] = p3

            if new_state != prev_state and new_state in ("WARNING", "DANGER", "SENSOR_ERROR"):
                self.event_counter += 1

            self.state = new_state
            self.reason_code = reason_code
            self.reason_text = reason_text

        # Update attached virtual outputs
        self.lcd.render(lcd_l1, lcd_l2, backlight=backlight)
        self.buzzer.apply(buzzer_active, buzzer_pattern)
        return self.get_state()

    def test_buzzer(self) -> dict[str, Any]:
        """Trigger a short active-buzzer test pulse through the controller."""
        self.buzzer.trigger_test_pulse(duration_seconds=1.1)
        return self.get_state()

    def reset(self) -> None:
        with self._lock:
            self.cycle_count = 0
            self.event_counter = 0
            self.state = "SAFE"
            self.reason_code = "CLEAR"
            self.reason_text = "Simulation reset — monitoring active"
            self.started_at = datetime.now().isoformat()
            self.last_eval_at = self.started_at
            self.last_unknown_alert = False
            self.last_authorised_name = None
        self.buzzer.reset()
        self.lcd.render("CHIMERA X", "STATUS: SAFE", backlight="green")

    def get_state(self) -> dict[str, Any]:
        with self._lock:
            return {
                "banner": "VIRTUAL 8051 — SIMULATION MODE",
                "mode": "VIRTUAL",
                "mcu_model": "Nuvoton W78E052D (Emulated)",
                "cpu_status": self.cpu_status,
                "clock_mhz": self.clock_mhz,
                "cycle_count": self.cycle_count,
                "state": self.state,
                "reason_code": self.reason_code,
                "reason_text": self.reason_text,
                "event_counter": self.event_counter,
                "started_at": self.started_at,
                "last_eval_at": self.last_eval_at,
                "distance_cm": self.last_distance_cm,
                "echo_time_us": self.last_echo_us,
                "sensor_status": self.last_sensor_status,
                "unknown_face_alert": self.last_unknown_alert,
                "authorised_person": self.last_authorised_name,
                "thresholds": {
                    "danger_max_cm": self.danger_max_cm,
                    "warning_max_cm": self.warning_max_cm,
                    "alarm_on_unknown_face": self.alarm_on_unknown_face,
                    "buzzer_on_warning": self.buzzer_on_warning,
                },
                "ports": {
                    "P0": f"0x{self.ports['P0']:02X}",
                    "P1": f"0x{self.ports['P1']:02X}",
                    "P2": f"0x{self.ports['P2']:02X}",
                    "P3": f"0x{self.ports['P3']:02X}",
                    "bits": {
                        "safe_led": bool(self.ports["P2"] & 0x01),
                        "warning_led": bool(self.ports["P2"] & 0x02),
                        "danger_led": bool(self.ports["P2"] & 0x04),
                        "sensor_error_led": bool(self.ports["P2"] & 0x08),
                        "ultrasonic_trig": bool(self.ports["P1"] & 0x01),
                        "ultrasonic_echo": bool(self.ports["P1"] & 0x02),
                        "buzzer_out": bool(self.ports["P3"] & 0x80),
                        "unknown_face_flag": bool(self.ports["P3"] & 0x40),
                    },
                },
                "lcd": self.lcd.get_state(),
                "buzzer": self.buzzer.get_state(),
                "pin_note": "Logical virtual ports only — physical I2C PRO-2 pin mapping not asserted.",
            }
