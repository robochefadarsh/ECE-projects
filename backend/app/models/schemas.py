"""Pydantic data models and enums for CHIMERA X."""

from __future__ import annotations

from datetime import datetime
from enum import Enum
from typing import Any, Literal, Optional
from pydantic import BaseModel, Field, model_validator


class SecurityState(str, Enum):
    SAFE = "SAFE"
    WARNING = "WARNING"
    DANGER = "DANGER"
    SENSOR_ERROR = "SENSOR_ERROR"
    DISCONNECTED = "DISCONNECTED"


class ComponentStatus(str, Enum):
    CONNECTED = "CONNECTED"
    DISCONNECTED = "DISCONNECTED"
    INITIALIZING = "INITIALIZING"
    ERROR = "ERROR"
    UNKNOWN = "UNKNOWN"


class OperatingMode(str, Enum):
    REAL = "REAL"
    DEMO = "DEMO"


class EventSource(str, Enum):
    HARDWARE = "HARDWARE"
    SIMULATED_SERIAL = "SIMULATED_SERIAL"
    DEMO = "DEMO"


class IdentityStatus(str, Enum):
    ACTIVE = "ACTIVE"
    DISABLED = "DISABLED"
    PENDING_NAME = "PENDING_NAME"


class VisitorCategory(str, Enum):
    AUTHORISED = "AUTHORISED"
    UNRECOGNISED = "UNRECOGNISED"


class ReviewStatus(str, Enum):
    AUTO_LOGGED = "AUTO_LOGGED"
    PENDING_REVIEW = "PENDING_REVIEW"
    REVIEWED = "REVIEWED"


class VisitorEventSource(str, Enum):
    REAL_CAMERA = "REAL_CAMERA"
    MANUAL_TEST = "MANUAL_TEST"
    DEMO = "DEMO"


class TelemetryPacket(BaseModel):
    """Normalized telemetry record originating from MC8051 (or labeled demo/simulated source).

    NOTE: `state` is authoritative as reported by the MC8051 firmware.
    The backend never overrides a hardware-reported state.
    Missing or invalid distance is represented as `None` (never `0`).
    """

    device: str = "MC8051"
    distance_cm: Optional[float] = Field(default=None, ge=0.0, le=1000.0)
    state: SecurityState
    alarm: bool = False
    event_count: Optional[int] = Field(default=None, ge=0)
    sensor_valid: bool = False
    firmware_version: Optional[str] = None
    lcd_status: Optional[str] = None
    buzzer_status: Optional[str] = None
    uptime_seconds: Optional[int] = Field(default=None, ge=0)
    source: EventSource = EventSource.HARDWARE
    raw_frame: Optional[str] = None
    timestamp: str = Field(default_factory=lambda: datetime.now().isoformat())
    stale: bool = False


class SecurityEvent(BaseModel):
    """Stored historical hardware security event row."""

    id: int
    date: str
    time: str
    timestamp: str
    distance_cm: Optional[float] = None
    threat_level: SecurityState
    alarm_active: bool
    sensor_valid: bool
    source: EventSource
    camera_state: ComponentStatus
    event_count_hw: Optional[int] = None
    note: Optional[str] = None


class ThresholdSettings(BaseModel):
    warning_cm: float = Field(default=100.0, gt=5.0, le=400.0)
    danger_cm: float = Field(default=30.0, ge=2.0, lt=400.0)
    hysteresis_cm: float = Field(default=3.0, ge=0.0, le=20.0)
    applied_to_hardware: bool = False

    @model_validator(mode="after")
    def validate_ordering(self) -> "ThresholdSettings":
        if self.danger_cm >= self.warning_cm:
            raise ValueError("Danger threshold must be strictly less than Warning threshold.")
        return self


class CameraSettings(BaseModel):
    base_url: str = ""
    stream_url: str = ""
    capture_url: str = ""
    status_url: str = ""
    camera_module: str = "RHYX V21-45"
    refresh_interval_ms: int = Field(default=5000, ge=500, le=60000)
    auto_reconnect: bool = True
    fit_mode: Literal["contain", "cover"] = "contain"


class ConnectionSettings(BaseModel):
    serial_port: str = ""
    baud_rate: int = Field(default=9600, ge=1200, le=921600)
    reconnect_interval_s: float = Field(default=5.0, ge=1.0, le=60.0)
    stale_timeout_s: float = Field(default=6.0, ge=2.0, le=120.0)
    auto_connect_serial: bool = False


class DashboardSettings(BaseModel):
    time_format: Literal["12h", "24h"] = "24h"
    notifications_enabled: bool = True
    sound_alerts_enabled: bool = False
    event_retention_limit: int = Field(default=2000, ge=100, le=50000)
    compact_tables: bool = False


class FaceRecognitionSettings(BaseModel):
    similarity_threshold: float = Field(default=0.44, ge=0.20, le=0.90)
    ambiguity_margin: float = Field(default=0.06, ge=0.0, le=0.30)
    min_det_confidence: float = Field(default=0.72, ge=0.40, le=0.99)
    min_face_size_px: int = Field(default=48, ge=24, le=240)
    min_blur_variance: float = Field(default=35.0, ge=5.0, le=500.0)
    visit_cooldown_seconds: int = Field(default=15, ge=3, le=300)
    process_interval_ms: int = Field(default=450, ge=150, le=5000)
    save_authorised_snapshots: bool = False
    save_unrecognised_snapshots: bool = True
    snapshot_retention_days: int = Field(default=30, ge=1, le=365)
    event_retention_days: int = Field(default=90, ge=1, le=365)
    stream_mode: Literal["auto", "mjpeg", "capture"] = "auto"


class SystemSettings(BaseModel):
    thresholds: ThresholdSettings = Field(default_factory=ThresholdSettings)
    camera: CameraSettings = Field(default_factory=CameraSettings)
    connection: ConnectionSettings = Field(default_factory=ConnectionSettings)
    dashboard: DashboardSettings = Field(default_factory=DashboardSettings)
    face_recognition: FaceRecognitionSettings = Field(default_factory=FaceRecognitionSettings)


class ModeUpdateRequest(BaseModel):
    mode: OperatingMode
    confirm: bool = True


class SerialConnectRequest(BaseModel):
    port: str
    baud_rate: int = Field(default=9600, ge=1200, le=921600)


class SerialSimulateFrameRequest(BaseModel):
    frame: str = Field(..., min_length=1, max_length=512)


class SerialSimulatePresetRequest(BaseModel):
    scenario: Literal["SAFE", "WARNING", "DANGER", "SENSOR_ERROR", "MALFORMED"]
    distance_cm: Optional[float] = None
    format: Literal["json", "kv", "csv"] = "json"


class CameraConfigRequest(BaseModel):
    base_url: Optional[str] = None
    stream_url: Optional[str] = None
    capture_url: Optional[str] = None
    status_url: Optional[str] = None
    camera_module: Optional[str] = None
    refresh_interval_ms: Optional[int] = Field(default=None, ge=500, le=60000)
    auto_reconnect: Optional[bool] = None
    fit_mode: Optional[Literal["contain", "cover"]] = None


class IdentityCreateRequest(BaseModel):
    display_name: str = Field(..., min_length=1, max_length=80)
    short_code: Optional[str] = Field(default=None, max_length=24)
    consent_confirmed: bool = False
    notes: Optional[str] = Field(default=None, max_length=300)


class IdentityUpdateRequest(BaseModel):
    display_name: Optional[str] = Field(default=None, min_length=1, max_length=80)
    short_code: Optional[str] = Field(default=None, max_length=24)
    status: Optional[IdentityStatus] = None
    consent_confirmed: Optional[bool] = None
    notes: Optional[str] = Field(default=None, max_length=300)


class VisitorReviewRequest(BaseModel):
    review_status: ReviewStatus = ReviewStatus.REVIEWED
    note: Optional[str] = Field(default=None, max_length=300)
