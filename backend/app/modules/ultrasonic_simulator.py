"""HC-SR04 Ultrasonic Distance Sensor Simulator.

Implements the physical HC-SR04 time-of-flight relationship:
    Distance (cm) = Echo time (microseconds) / 58

Never converts a failed/disconnected/timed-out reading to 0 cm.
"""

from __future__ import annotations

import random
import threading
import time
from collections import deque
from datetime import datetime
from typing import Any, Literal, Optional

from app.modules.hardware_abstraction import SensorInterface, UltrasonicReading

SensorPreset = Literal["SAFE", "WARNING", "DANGER", "DISCONNECTED", "RANDOM"]


class UltrasonicSimulator(SensorInterface):
    """Virtual HC-SR04 sensor supporting manual slider, presets, and auto-simulation."""

    MIN_CM = 2.0
    MAX_CM = 400.0
    US_PER_CM = 58.0

    def __init__(self) -> None:
        self._lock = threading.Lock()
        self.manual_distance_cm: float = 165.0
        self.sensor_connected: bool = True
        self.force_timeout: bool = False
        self.auto_mode: bool = False
        self.interval_ms: int = 1000
        self.trig_pulse_count: int = 0
        self._last_reading: Optional[UltrasonicReading] = None
        self.history: deque[dict[str, Any]] = deque(maxlen=150)
        self._last_auto_tick: float = 0.0
        self._auto_phase: float = 0.0

    def set_distance(self, distance_cm: float) -> UltrasonicReading:
        with self._lock:
            self.sensor_connected = True
            self.force_timeout = False
            self.manual_distance_cm = max(self.MIN_CM, min(self.MAX_CM, round(float(distance_cm), 1)))
        return self.read()

    def apply_preset(self, preset: SensorPreset) -> UltrasonicReading:
        with self._lock:
            if preset == "SAFE":
                self.sensor_connected = True
                self.force_timeout = False
                self.manual_distance_cm = 180.0
            elif preset == "WARNING":
                self.sensor_connected = True
                self.force_timeout = False
                self.manual_distance_cm = 75.0
            elif preset == "DANGER":
                self.sensor_connected = True
                self.force_timeout = False
                self.manual_distance_cm = 30.0
            elif preset == "DISCONNECTED":
                self.sensor_connected = False
                self.force_timeout = True
            elif preset == "RANDOM":
                self.sensor_connected = True
                self.force_timeout = False
                self.manual_distance_cm = round(random.uniform(12.0, 260.0), 1)
        return self.read()

    def set_connected(self, connected: bool) -> UltrasonicReading:
        with self._lock:
            self.sensor_connected = connected
            self.force_timeout = not connected
        return self.read()

    def set_auto_mode(self, enabled: bool, interval_ms: Optional[int] = None) -> None:
        with self._lock:
            self.auto_mode = enabled
            if interval_ms is not None:
                self.interval_ms = max(250, min(10000, int(interval_ms)))

    def maybe_step_auto(self) -> bool:
        """Advance simulated reading smoothly when auto_mode is enabled."""
        import math

        now = time.time()
        with self._lock:
            if not self.auto_mode or not self.sensor_connected:
                return False
            if (now - self._last_auto_tick) < (self.interval_ms / 1000.0):
                return False
            self._last_auto_tick = now
            self._auto_phase += 0.32
            # Smooth sweep across SAFE (>100), WARNING (51-100), and DANGER (<=50)
            wave = 110.0 + 92.0 * math.sin(self._auto_phase) + random.uniform(-2.5, 2.5)
            self.manual_distance_cm = round(max(self.MIN_CM, min(320.0, wave)), 1)
            return True

    def read(self) -> UltrasonicReading:
        ts = datetime.now().isoformat()
        with self._lock:
            self.trig_pulse_count += 1
            if not self.sensor_connected:
                reading = UltrasonicReading(
                    distance_cm=None,
                    echo_time_us=None,
                    trig_active=True,
                    echo_active=False,
                    sensor_valid=False,
                    status="DISCONNECTED",
                    error_reason="Virtual HC-SR04 disconnected (echo pin floating/LOW).",
                    source="SIMULATION",
                    timestamp=ts,
                )
            elif self.force_timeout:
                reading = UltrasonicReading(
                    distance_cm=None,
                    echo_time_us=None,
                    trig_active=True,
                    echo_active=False,
                    sensor_valid=False,
                    status="TIMEOUT",
                    error_reason="Echo pulse exceeded timeout (> 23,200 us / 400 cm).",
                    source="SIMULATION",
                    timestamp=ts,
                )
            else:
                dist = round(self.manual_distance_cm, 1)
                if dist < self.MIN_CM or dist > self.MAX_CM:
                    reading = UltrasonicReading(
                        distance_cm=None,
                        echo_time_us=None,
                        trig_active=True,
                        echo_active=False,
                        sensor_valid=False,
                        status="OUT_OF_RANGE",
                        error_reason=f"Reading {dist} cm outside HC-SR04 range (2–400 cm).",
                        source="SIMULATION",
                        timestamp=ts,
                    )
                else:
                    # Exact HC-SR04 formula: Distance (cm) = Echo time (us) / 58
                    echo_us = int(round(dist * self.US_PER_CM))
                    computed_dist = round(echo_us / self.US_PER_CM, 1)
                    reading = UltrasonicReading(
                        distance_cm=computed_dist,
                        echo_time_us=echo_us,
                        trig_active=True,
                        echo_active=True,
                        sensor_valid=True,
                        status="OK",
                        error_reason=None,
                        source="SIMULATION",
                        timestamp=ts,
                    )

            self._last_reading = reading
            self.history.append(
                {
                    "time": ts[11:19],
                    "timestamp": ts,
                    "distance_cm": reading.distance_cm,
                    "echo_time_us": reading.echo_time_us,
                    "sensor_valid": reading.sensor_valid,
                    "status": reading.status,
                }
            )
            return reading

    def reset(self) -> UltrasonicReading:
        with self._lock:
            self.manual_distance_cm = 165.0
            self.sensor_connected = True
            self.force_timeout = False
            self.auto_mode = False
            self.trig_pulse_count = 0
            self.history.clear()
        return self.read()

    def get_state(self) -> dict[str, Any]:
        last = self._last_reading
        with self._lock:
            return {
                "sensor_type": "HC-SR04 (VIRTUAL)",
                "connected": self.sensor_connected,
                "auto_mode": self.auto_mode,
                "interval_ms": self.interval_ms,
                "manual_distance_cm": self.manual_distance_cm,
                "trig_pulse_count": self.trig_pulse_count,
                "formula": "Distance (cm) = Echo time (us) / 58",
                "reading": {
                    "distance_cm": last.distance_cm if last else None,
                    "echo_time_us": last.echo_time_us if last else None,
                    "trig_active": last.trig_active if last else False,
                    "echo_active": last.echo_active if last else False,
                    "sensor_valid": last.sensor_valid if last else False,
                    "status": last.status if last else "DISCONNECTED",
                    "error_reason": last.error_reason if last else None,
                    "source": last.source if last else "SIMULATION",
                    "timestamp": last.timestamp if last else "",
                },
                "history": list(self.history)[-60:],
            }
