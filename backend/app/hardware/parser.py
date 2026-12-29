"""Modular UART frame parser for CHIMERA X MC8051 telemetry.

Supports:
1. Proposed JSON format:
   {"device":"MC8051","distance_cm":85,"state":"WARNING","alarm":0,"event_count":4,"sensor_valid":true}
2. Compact key-value format (RAM-friendly for W78E052D):
   DIST:85,STATE:WARNING,ALARM:0,EVT:4,VALID:1
3. Compact CSV format:
   CX,85,W,0,4,1   (S=SAFE, W=WARNING, D=DANGER, E=SENSOR_ERROR)

Strict validation rules:
- Rejects malformed or incomplete messages.
- Never treats missing distance or failed echo as 0 cm.
- Never overrides the authoritative security state reported by MC8051.
"""

from __future__ import annotations

import json
import math
from datetime import datetime
from typing import Optional, Tuple

from app.models.schemas import EventSource, SecurityState, TelemetryPacket

STATE_MAP = {
    "SAFE": SecurityState.SAFE,
    "S": SecurityState.SAFE,
    "WARNING": SecurityState.WARNING,
    "WARN": SecurityState.WARNING,
    "W": SecurityState.WARNING,
    "DANGER": SecurityState.DANGER,
    "ALARM": SecurityState.DANGER,
    "D": SecurityState.DANGER,
    "SENSOR_ERROR": SecurityState.SENSOR_ERROR,
    "ERROR": SecurityState.SENSOR_ERROR,
    "ERR": SecurityState.SENSOR_ERROR,
    "INVALID": SecurityState.SENSOR_ERROR,
    "E": SecurityState.SENSOR_ERROR,
}

# HC-SR04 datasheet operating range: 2 cm to 400 cm
HC_SR04_MIN_CM = 2.0
HC_SR04_MAX_CM = 400.0


def _parse_bool(val: object) -> Optional[bool]:
    if isinstance(val, bool):
        return val
    if isinstance(val, (int, float)):
        if val == 1:
            return True
        if val == 0:
            return False
        return None
    if isinstance(val, str):
        norm = val.strip().upper()
        if norm in ("1", "TRUE", "YES", "ON", "VALID"):
            return True
        if norm in ("0", "FALSE", "NO", "OFF", "INVALID"):
            return False
    return None


def _parse_distance(val: object) -> Tuple[Optional[float], bool]:
    """Return (distance_cm, is_present_and_finite).

    If missing/null/empty/ERR -> (None, False).
    """
    if val is None:
        return None, False
    if isinstance(val, str):
        norm = val.strip().upper()
        if norm in ("", "NULL", "NONE", "NAN", "ERR", "TIMEOUT", "-1"):
            return None, False
    try:
        num = float(val)  # type: ignore[arg-type]
    except (ValueError, TypeError):
        return None, False
    if not math.isfinite(num) or num < 0:
        return None, False
    return round(num, 2), True


def parse_mc8051_frame(
    raw_frame: str,
    source: EventSource = EventSource.HARDWARE,
) -> Tuple[Optional[TelemetryPacket], Optional[str]]:
    """Parse one line of UART telemetry from the MC8051.

    Returns (packet, error_reason). Exactly one of them is non-None.
    """
    if not isinstance(raw_frame, str):
        return None, "Frame is not a string."

    cleaned = raw_frame.strip()
    if not cleaned:
        return None, "Empty frame."

    # Format 1: JSON
    if cleaned.startswith("{") and cleaned.endswith("}"):
        return _parse_json_frame(cleaned, source)

    # Format 2: Compact CSV (CX,<dist>,<state>,<alarm>,<event_count>,<valid>)
    if cleaned.upper().startswith("CX,"):
        return _parse_csv_frame(cleaned, source)

    # Format 3: Key-value pairs (DIST:85,STATE:WARNING,ALARM:0,EVT:4,VALID:1)
    if ":" in cleaned and "," in cleaned:
        return _parse_kv_frame(cleaned, source)

    return None, "Unrecognized frame format. Expected JSON, CSV (CX,...), or KV (DIST:...,STATE:...)."


def _build_validated_packet(
    device: str,
    raw_distance: object,
    raw_state: object,
    raw_alarm: object,
    raw_event_count: object,
    raw_valid: object,
    source: EventSource,
    raw_frame: str,
    firmware_version: Optional[str] = None,
    lcd_status: Optional[str] = None,
    buzzer_status: Optional[str] = None,
    uptime_seconds: Optional[int] = None,
) -> Tuple[Optional[TelemetryPacket], Optional[str]]:
    if not isinstance(raw_state, str) or raw_state.strip().upper() not in STATE_MAP:
        return None, f"Invalid or missing security state: {raw_state!r}."
    state = STATE_MAP[raw_state.strip().upper()]

    sensor_valid = _parse_bool(raw_valid)
    if sensor_valid is None:
        return None, f"Invalid or missing sensor_valid flag: {raw_valid!r}."

    distance_cm, has_distance = _parse_distance(raw_distance)

    # Check HC-SR04 validity invariants (do NOT substitute 0 for missing distance)
    if not sensor_valid or state == SecurityState.SENSOR_ERROR:
        distance_cm = distance_cm if (has_distance and distance_cm is not None and distance_cm >= HC_SR04_MIN_CM) else None
        sensor_valid = False
        state = SecurityState.SENSOR_ERROR
    elif not has_distance or distance_cm is None:
        return None, "sensor_valid is true but distance_cm is missing or invalid."
    elif distance_cm < HC_SR04_MIN_CM or distance_cm > HC_SR04_MAX_CM:
        # Out of HC-SR04 physical range (2–400 cm) -> classify as SENSOR_ERROR without inventing 0
        sensor_valid = False
        distance_cm = None
        state = SecurityState.SENSOR_ERROR

    alarm = _parse_bool(raw_alarm)
    if alarm is None:
        return None, f"Invalid or missing alarm flag: {raw_alarm!r}."

    event_count: Optional[int] = None
    if raw_event_count is not None and str(raw_event_count).strip() != "":
        try:
            ec = int(raw_event_count)  # type: ignore[arg-type]
            if ec < 0:
                return None, "event_count cannot be negative."
            event_count = ec
        except (ValueError, TypeError):
            return None, f"Invalid event_count: {raw_event_count!r}."

    return (
        TelemetryPacket(
            device=device.strip() if device else "MC8051",
            distance_cm=distance_cm,
            state=state,
            alarm=alarm,
            event_count=event_count,
            sensor_valid=sensor_valid,
            firmware_version=firmware_version,
            lcd_status=lcd_status,
            buzzer_status=buzzer_status,
            uptime_seconds=uptime_seconds,
            source=source,
            raw_frame=raw_frame,
            timestamp=datetime.now().isoformat(),
            stale=False,
        ),
        None,
    )


def _parse_json_frame(
    cleaned: str, source: EventSource
) -> Tuple[Optional[TelemetryPacket], Optional[str]]:
    try:
        payload = json.loads(cleaned)
    except json.JSONDecodeError as exc:
        return None, f"Malformed JSON: {exc.msg}."

    if not isinstance(payload, dict):
        return None, "JSON telemetry payload must be an object."

    if "state" not in payload or "sensor_valid" not in payload or "alarm" not in payload:
        return None, "JSON payload missing required keys (state, alarm, sensor_valid)."

    uptime_val: Optional[int] = None
    if "uptime_s" in payload and payload["uptime_s"] is not None:
        try:
            u = int(payload["uptime_s"])
            if u >= 0:
                uptime_val = u
        except (ValueError, TypeError):
            uptime_val = None

    return _build_validated_packet(
        device=str(payload.get("device", "MC8051")),
        raw_distance=payload.get("distance_cm"),
        raw_state=payload.get("state"),
        raw_alarm=payload.get("alarm"),
        raw_event_count=payload.get("event_count"),
        raw_valid=payload.get("sensor_valid"),
        source=source,
        raw_frame=cleaned,
        firmware_version=str(payload["fw"]) if payload.get("fw") else None,
        lcd_status=str(payload["lcd"]) if payload.get("lcd") else None,
        buzzer_status=str(payload["buzzer"]) if payload.get("buzzer") else None,
        uptime_seconds=uptime_val,
    )


def _parse_csv_frame(
    cleaned: str, source: EventSource
) -> Tuple[Optional[TelemetryPacket], Optional[str]]:
    parts = [p.strip() for p in cleaned.split(",")]
    if len(parts) < 6:
        return None, "CSV frame requires 6 fields: CX,<dist>,<state>,<alarm>,<event_count>,<valid>."
    return _build_validated_packet(
        device="MC8051",
        raw_distance=parts[1],
        raw_state=parts[2],
        raw_alarm=parts[3],
        raw_event_count=parts[4],
        raw_valid=parts[5],
        source=source,
        raw_frame=cleaned,
    )


def _parse_kv_frame(
    cleaned: str, source: EventSource
) -> Tuple[Optional[TelemetryPacket], Optional[str]]:
    kv: dict[str, str] = {}
    for token in cleaned.split(","):
        if ":" not in token:
            continue
        k, v = token.split(":", 1)
        kv[k.strip().upper()] = v.strip()

    if "STATE" not in kv or "ALARM" not in kv or "VALID" not in kv:
        return None, "KV frame missing required keys (STATE, ALARM, VALID)."

    return _build_validated_packet(
        device=kv.get("DEV", "MC8051"),
        raw_distance=kv.get("DIST"),
        raw_state=kv.get("STATE"),
        raw_alarm=kv.get("ALARM"),
        raw_event_count=kv.get("EVT"),
        raw_valid=kv.get("VALID"),
        source=source,
        raw_frame=cleaned,
        firmware_version=kv.get("FW"),
        lcd_status=kv.get("LCD"),
        buzzer_status=kv.get("BUZZ"),
    )
