"""Security Policy Engine orchestrating ultrasonic + recognition -> Virtual 8051."""

from __future__ import annotations

import threading
import time
from typing import Any, Optional

from app.modules.buzzer_simulator import BuzzerSimulator
from app.modules.hardware_abstraction import RecognitionSignal, UltrasonicReading
from app.modules.lcd_simulator import LCDSimulator
from app.modules.ultrasonic_simulator import UltrasonicSimulator
from app.modules.virtual_8051 import Virtual8051Controller


class SecurityPolicyEngine:
    """Combines virtual HC-SR04 readings + live AI recognition signals and feeds Virtual 8051.

    Crucially, final security state (SAFE / WARNING / DANGER / SENSOR_ERROR),
    LCD messages, and buzzer outputs are computed strictly inside Virtual8051Controller.
    """

    def __init__(
        self,
        warning_max_cm: float = 100.0,
        danger_max_cm: float = 50.0,
        alarm_on_unknown_face: bool = False,
        buzzer_on_warning: bool = False,
    ) -> None:
        self._lock = threading.Lock()
        self.sensor = UltrasonicSimulator()
        self.lcd = LCDSimulator()
        self.buzzer = BuzzerSimulator()
        self.controller = Virtual8051Controller(
            lcd=self.lcd,
            buzzer=self.buzzer,
            warning_max_cm=warning_max_cm,
            danger_max_cm=danger_max_cm,
            alarm_on_unknown_face=alarm_on_unknown_face,
            buzzer_on_warning=buzzer_on_warning,
        )
        self._last_recognition = RecognitionSignal()
        self._recognition_expires_at: float = 0.0
        # Initial boot tick
        self.tick()

    def update_recognition_signal(
        self,
        faces_detected: int,
        authorised_names: list[str],
        unknown_count: int,
        quality_rejected_count: int = 0,
        ambiguous_count: int = 0,
        camera_active: bool = True,
        ttl_seconds: float = 6.0,
    ) -> dict[str, Any]:
        with self._lock:
            self._last_recognition = RecognitionSignal(
                faces_detected=faces_detected,
                authorised_names=list(authorised_names),
                unknown_count=unknown_count,
                quality_rejected_count=quality_rejected_count,
                ambiguous_count=ambiguous_count,
                camera_active=camera_active,
            )
            self._recognition_expires_at = time.time() + max(2.0, ttl_seconds)
        return self.tick()

    def clear_recognition_signal(self) -> dict[str, Any]:
        with self._lock:
            self._last_recognition = RecognitionSignal(camera_active=False)
            self._recognition_expires_at = 0.0
        return self.tick()

    def _active_recognition(self) -> RecognitionSignal:
        with self._lock:
            if time.time() > self._recognition_expires_at:
                return RecognitionSignal(camera_active=self._last_recognition.camera_active)
            return self._last_recognition

    def tick(self, reading_override: Optional[UltrasonicReading] = None) -> dict[str, Any]:
        reading = reading_override if reading_override is not None else self.sensor.read()
        rec = self._active_recognition()
        return self.controller.evaluate(reading, rec)

    def reset_all(self) -> dict[str, Any]:
        self.sensor.reset()
        self.controller.reset()
        with self._lock:
            self._last_recognition = RecognitionSignal()
            self._recognition_expires_at = 0.0
        return self.tick()

    def get_snapshot(self) -> dict[str, Any]:
        return {
            "controller": self.controller.get_state(),
            "sensor": self.sensor.get_state(),
            "lcd": self.lcd.get_state(),
            "buzzer": self.buzzer.get_state(),
        }
