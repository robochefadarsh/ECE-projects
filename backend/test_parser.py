"""Unit tests for the MC8051 UART telemetry parser and strict validation rules."""

from __future__ import annotations

import sys
from pathlib import Path

# Allow running directly from backend/
sys.path.insert(0, str(Path(__file__).resolve().parent))

from app.hardware.parser import parse_mc8051_frame
from app.models.schemas import EventSource, SecurityState


def test_json_valid_warning() -> None:
    pkt, err = parse_mc8051_frame(
        '{"device":"MC8051","distance_cm":85,"state":"WARNING","alarm":0,"event_count":4,"sensor_valid":true}',
        source=EventSource.HARDWARE,
    )
    assert err is None and pkt is not None
    assert pkt.distance_cm == 85.0
    assert pkt.state == SecurityState.WARNING
    assert pkt.alarm is False
    assert pkt.event_count == 4
    assert pkt.sensor_valid is True


def test_compact_csv_danger() -> None:
    pkt, err = parse_mc8051_frame("CX,18.5,D,1,9,1", source=EventSource.HARDWARE)
    assert err is None and pkt is not None
    assert pkt.state == SecurityState.DANGER
    assert pkt.alarm is True
    assert pkt.distance_cm == 18.5


def test_compact_kv_safe() -> None:
    pkt, err = parse_mc8051_frame(
        "DIST:142,STATE:SAFE,ALARM:0,EVT:2,VALID:1", source=EventSource.SIMULATED_SERIAL
    )
    assert err is None and pkt is not None
    assert pkt.state == SecurityState.SAFE
    assert pkt.distance_cm == 142.0
    assert pkt.source == EventSource.SIMULATED_SERIAL


def test_sensor_error_never_becomes_zero() -> None:
    pkt, err = parse_mc8051_frame(
        '{"device":"MC8051","distance_cm":null,"state":"SENSOR_ERROR","alarm":0,"event_count":5,"sensor_valid":false}'
    )
    assert err is None and pkt is not None
    assert pkt.state == SecurityState.SENSOR_ERROR
    assert pkt.distance_cm is None
    assert pkt.sensor_valid is False


def test_out_of_range_becomes_sensor_error() -> None:
    pkt, err = parse_mc8051_frame("CX,0,D,1,10,1")
    assert err is None and pkt is not None
    assert pkt.state == SecurityState.SENSOR_ERROR
    assert pkt.distance_cm is None
    assert pkt.sensor_valid is False


def test_malformed_rejected() -> None:
    pkt, err = parse_mc8051_frame("GARBAGE_BYTES_123")
    assert pkt is None and err is not None

    pkt2, err2 = parse_mc8051_frame('{"device":"MC8051","distance_cm":40}')
    assert pkt2 is None and err2 is not None

    pkt3, err3 = parse_mc8051_frame("")
    assert pkt3 is None and err3 is not None


if __name__ == "__main__":
    for name, fn in list(globals().items()):
        if name.startswith("test_") and callable(fn):
            fn()
            print(f"PASS: {name}")
