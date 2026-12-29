"""Virtual 16x2 Character LCD Simulator (HD44780-style).

Displays exactly two 16-character rows matching what the physical trainer-kit
16x2 LCD will show once integrated with the W78E052D.
"""

from __future__ import annotations

import threading
from datetime import datetime
from typing import Any

from app.modules.hardware_abstraction import DisplayInterface


def _pad16(text: str) -> str:
    clean = "".join(ch if 32 <= ord(ch) <= 126 else " " for ch in str(text))
    return clean[:16].ljust(16)


class LCDSimulator(DisplayInterface):
    """Stores and formats the two 16-character LCD rows and backlight color."""

    def __init__(self) -> None:
        self._lock = threading.Lock()
        self.line1: str = _pad16("CHIMERA X")
        self.line2: str = _pad16("STATUS: SAFE")
        self.backlight: str = "green"  # green | amber | red | orange
        self.updated_at: str = datetime.now().isoformat()

    def render(self, line1: str, line2: str, backlight: str = "green") -> None:
        with self._lock:
            self.line1 = _pad16(line1)
            self.line2 = _pad16(line2)
            self.backlight = backlight
            self.updated_at = datetime.now().isoformat()

    def get_state(self) -> dict[str, Any]:
        with self._lock:
            return {
                "display_type": "16x2 HD44780 LCD (VIRTUAL)",
                "line1": self.line1,
                "line2": self.line2,
                "backlight": self.backlight,
                "updated_at": self.updated_at,
                "mode": "SIMULATION",
            }
