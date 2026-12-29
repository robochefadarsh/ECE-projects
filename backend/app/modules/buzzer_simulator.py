"""Virtual 5V Active Buzzer Simulator.

Responds strictly to commands emitted by the Virtual 8051 controller module.
The frontend renders animated visual status and optional Web Audio tones
matching `pattern` and `active` — never overriding the controller.
"""

from __future__ import annotations

import threading
import time
from datetime import datetime
from typing import Any

from app.modules.hardware_abstraction import BuzzerInterface, BuzzerPattern


class BuzzerSimulator(BuzzerInterface):
    """Maintains active buzzer output state driven by the Virtual 8051."""

    def __init__(self) -> None:
        self._lock = threading.Lock()
        self.active: bool = False
        self.pattern: BuzzerPattern = "OFF"
        self.muted: bool = False
        self.test_until_ts: float = 0.0
        self.activation_count: int = 0
        self.last_activated_at: str | None = None

    def apply(self, active: bool, pattern: BuzzerPattern) -> None:
        now_ts = time.time()
        with self._lock:
            # Keep an explicit brief test pulse alive if triggered via controller HAL
            if now_ts < self.test_until_ts:
                self.active = True
                self.pattern = "TEST_BEEP"
                return

            if active and not self.active:
                self.activation_count += 1
                self.last_activated_at = datetime.now().isoformat()
            self.active = bool(active)
            self.pattern = pattern if active else "OFF"

    def trigger_test_pulse(self, duration_seconds: float = 1.2) -> None:
        with self._lock:
            self.test_until_ts = time.time() + max(0.3, min(4.0, duration_seconds))
            self.active = True
            self.pattern = "TEST_BEEP"
            self.activation_count += 1
            self.last_activated_at = datetime.now().isoformat()

    def set_muted(self, muted: bool) -> None:
        with self._lock:
            self.muted = bool(muted)

    def reset(self) -> None:
        with self._lock:
            self.active = False
            self.pattern = "OFF"
            self.test_until_ts = 0.0
            self.activation_count = 0
            self.last_activated_at = None

    def get_state(self) -> dict[str, Any]:
        with self._lock:
            return {
                "device": "5V Active Buzzer (VIRTUAL)",
                "active": self.active,
                "pattern": self.pattern,
                "muted": self.muted,
                "audible": bool(self.active and not self.muted),
                "activation_count": self.activation_count,
                "last_activated_at": self.last_activated_at,
                "controlled_by": "VIRTUAL_8051",
            }
