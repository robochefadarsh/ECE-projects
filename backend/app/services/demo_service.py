"""Explicit DEMO MODE telemetry generator.

Never enabled automatically when hardware disconnects.
All packets emitted here are clearly tagged with EventSource.DEMO.
"""

from __future__ import annotations

import asyncio
import math
import random
from datetime import datetime
from typing import Callable, Optional

from app.models.schemas import EventSource, SecurityState, TelemetryPacket


class DemoGenerator:
    """Produces deterministic, realistic oscillating proximity readings for presentations."""

    def __init__(self, on_packet: Callable[[TelemetryPacket], None]) -> None:
        self._on_packet = on_packet
        self._task: Optional[asyncio.Task[None]] = None
        self._running = False
        self._tick = 0
        self._event_counter = 0
        self._last_state: SecurityState = SecurityState.SAFE

    @property
    def is_running(self) -> bool:
        return self._running

    async def start(self) -> None:
        if self._running:
            return
        self._running = True
        self._task = asyncio.create_task(self._loop())

    async def stop(self) -> None:
        self._running = False
        if self._task:
            self._task.cancel()
            try:
                await self._task
            except asyncio.CancelledError:
                pass
            self._task = None

    def seed_initial_history(self, count: int = 18) -> None:
        """Emit a short historical sequence so Analytics & History immediately demonstrate DEMO mode."""
        now_epoch = datetime.now().timestamp()
        for i in range(count, 0, -1):
            phase = (self._tick + (count - i)) * 0.42
            packet = self._make_packet(phase, timestamp=datetime.fromtimestamp(now_epoch - i * 4).isoformat())
            self._on_packet(packet)
        self._tick += count

    def _make_packet(self, phase: float, timestamp: Optional[str] = None) -> TelemetryPacket:
        # Occasional simulated ultrasonic timeout (1 in ~24 ticks)
        if self._tick > 0 and self._tick % 24 == 0:
            state = SecurityState.SENSOR_ERROR
            self._last_state = state
            return TelemetryPacket(
                device="MC8051 (DEMO)",
                distance_cm=None,
                state=state,
                alarm=False,
                event_count=self._event_counter,
                sensor_valid=False,
                firmware_version="DEMO-SIM-1.0",
                lcd_status="ECHO TIMEOUT",
                buzzer_status="OFF",
                uptime_seconds=self._tick * 2,
                source=EventSource.DEMO,
                raw_frame='{"device":"MC8051","distance_cm":null,"state":"SENSOR_ERROR","alarm":0,"event_count":'
                + str(self._event_counter)
                + ',"sensor_valid":false}',
                timestamp=timestamp or datetime.now().isoformat(),
                stale=False,
            )

        # Smooth wave from ~18 cm (DANGER) up to ~165 cm (SAFE)
        raw_dist = 92.0 + 74.0 * math.sin(phase) + random.uniform(-3.0, 3.0)
        distance_cm = round(max(6.0, min(260.0, raw_dist)), 1)

        # Apply simple hysteresis matching MC8051 firmware concept
        if self._last_state == SecurityState.DANGER:
            if distance_cm > 33.0:
                state = SecurityState.WARNING if distance_cm <= 100.0 else SecurityState.SAFE
            else:
                state = SecurityState.DANGER
        elif self._last_state == SecurityState.WARNING:
            if distance_cm < 30.0:
                state = SecurityState.DANGER
            elif distance_cm > 103.0:
                state = SecurityState.SAFE
            else:
                state = SecurityState.WARNING
        else:
            if distance_cm < 30.0:
                state = SecurityState.DANGER
            elif distance_cm <= 100.0:
                state = SecurityState.WARNING
            else:
                state = SecurityState.SAFE

        if state in (SecurityState.WARNING, SecurityState.DANGER) and self._last_state != state:
            self._event_counter += 1

        self._last_state = state
        alarm = state == SecurityState.DANGER
        raw_json = (
            f'{{"device":"MC8051","distance_cm":{distance_cm},'
            f'"state":"{state.value}","alarm":{1 if alarm else 0},'
            f'"event_count":{self._event_counter},"sensor_valid":true}}'
        )

        return TelemetryPacket(
            device="MC8051 (DEMO)",
            distance_cm=distance_cm,
            state=state,
            alarm=alarm,
            event_count=self._event_counter,
            sensor_valid=True,
            firmware_version="DEMO-SIM-1.0",
            lcd_status=f"{state.value}: {int(distance_cm)}cm",
            buzzer_status="ON" if alarm else "OFF",
            uptime_seconds=self._tick * 2,
            source=EventSource.DEMO,
            raw_frame=raw_json,
            timestamp=timestamp or datetime.now().isoformat(),
            stale=False,
        )

    async def _loop(self) -> None:
        while self._running:
            packet = self._make_packet(self._tick * 0.36)
            self._tick += 1
            self._on_packet(packet)
            await asyncio.sleep(1.8)
