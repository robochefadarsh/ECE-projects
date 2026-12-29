"""Hardware Abstraction Layer (HAL) for CHIMERA X.

Allows the virtual W78E052D (8051), HC-SR04 ultrasonic sensor, 16x2 LCD, and
active buzzer to be replaced with physical serial hardware later without
changing the AI recognition engine, event logger, or React dashboard.

NOTE: No physical pin assignments are invented or hardcoded here.
Keep operating_mode = 'VIRTUAL' until real trainer-kit wiring is verified.
"""

from __future__ import annotations

from abc import ABC, abstractmethod
from dataclasses import dataclass, field
from typing import Any, Literal, Optional

HardwareMode = Literal["VIRTUAL", "PHYSICAL_SERIAL"]
SecurityLevel = Literal["SAFE", "WARNING", "DANGER", "SENSOR_ERROR"]
BuzzerPattern = Literal["OFF", "WARNING_PULSE", "DANGER_CONTINUOUS", "TEST_BEEP"]


@dataclass
class UltrasonicReading:
    distance_cm: Optional[float]  # None when sensor disconnected / timed out (NEVER 0!)
    echo_time_us: Optional[int]
    trig_active: bool
    echo_active: bool
    sensor_valid: bool
    status: Literal["OK", "TIMEOUT", "DISCONNECTED", "OUT_OF_RANGE"]
    error_reason: Optional[str] = None
    source: str = "SIMULATION"
    timestamp: str = ""


@dataclass
class RecognitionSignal:
    faces_detected: int = 0
    authorised_names: list[str] = field(default_factory=list)
    unknown_count: int = 0
    quality_rejected_count: int = 0
    ambiguous_count: int = 0
    latest_event_label: Optional[str] = None
    camera_active: bool = False


class SensorInterface(ABC):
    @abstractmethod
    def read(self) -> UltrasonicReading:
        ...


class DisplayInterface(ABC):
    @abstractmethod
    def render(self, line1: str, line2: str, backlight: str = "green") -> None:
        ...

    @abstractmethod
    def get_state(self) -> dict[str, Any]:
        ...


class BuzzerInterface(ABC):
    @abstractmethod
    def apply(self, active: bool, pattern: BuzzerPattern) -> None:
        ...

    @abstractmethod
    def get_state(self) -> dict[str, Any]:
        ...


class ControllerInterface(ABC):
    @abstractmethod
    def evaluate(
        self,
        sensor_reading: UltrasonicReading,
        recognition: RecognitionSignal,
    ) -> dict[str, Any]:
        ...

    @abstractmethod
    def get_state(self) -> dict[str, Any]:
        ...
