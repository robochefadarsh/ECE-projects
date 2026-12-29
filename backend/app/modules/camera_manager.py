"""Laptop Webcam Manager for CHIMERA X Virtual Prototype.

Uses the built-in laptop webcam (NO ESP32-CAM required).
Primary preview runs smoothly in the browser via `navigator.mediaDevices.getUserMedia`
and sends periodic JPEG frames to the Python backend for genuine local
YuNet + SFace face recognition. This module tracks webcam status, permissions,
device label, FPS/analysis timestamps, and disconnect errors cleanly.
"""

from __future__ import annotations

import threading
from datetime import datetime
from typing import Any, Optional


class LaptopCameraManager:
    """Tracks the laptop webcam connection, permission state, and active device."""

    def __init__(self) -> None:
        self._lock = threading.Lock()
        self.status: str = "DISCONNECTED"  # CONNECTED | DISCONNECTED | PERMISSION_DENIED | ERROR
        self.active_device_id: Optional[str] = None
        self.active_device_label: Optional[str] = None
        self.last_error: Optional[str] = None
        self.last_frame_at: Optional[str] = None
        self.frames_analyzed: int = 0
        self.source_mode: str = "LAPTOP_WEBCAM"

    def report_status(
        self,
        status: str,
        device_id: Optional[str] = None,
        device_label: Optional[str] = None,
        error: Optional[str] = None,
    ) -> dict[str, Any]:
        norm = status.upper()
        if norm not in ("CONNECTED", "DISCONNECTED", "PERMISSION_DENIED", "ERROR"):
            norm = "DISCONNECTED"
        with self._lock:
            self.status = norm
            if device_id is not None:
                self.active_device_id = device_id
            if device_label is not None:
                self.active_device_label = device_label
            self.last_error = error
        return self.get_state()

    def mark_frame_analyzed(self) -> None:
        with self._lock:
            self.status = "CONNECTED"
            self.last_frame_at = datetime.now().isoformat()
            self.frames_analyzed += 1
            self.last_error = None

    def get_state(self) -> dict[str, Any]:
        with self._lock:
            return {
                "source": self.source_mode,
                "status": self.status,
                "device_id": self.active_device_id,
                "device_label": self.active_device_label or "Laptop Built-in Webcam",
                "last_error": self.last_error,
                "last_frame_at": self.last_frame_at,
                "frames_analyzed": self.frames_analyzed,
                "note": "Real laptop webcam feed — NOT equivalent to ultrasonic distance measurement.",
            }
