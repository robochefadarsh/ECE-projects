"""PySerial communication manager + testable simulated UART source."""

from __future__ import annotations

import logging
import threading
import time
from collections import deque
from datetime import datetime
from typing import Any, Callable, Optional

from app.hardware.parser import parse_mc8051_frame
from app.models.schemas import ComponentStatus, EventSource, TelemetryPacket

logger = logging.getLogger("chimera_x.serial")

try:
    import serial  # type: ignore
    import serial.tools.list_ports  # type: ignore

    PYSERIAL_AVAILABLE = True
except ImportError:
    serial = None  # type: ignore
    PYSERIAL_AVAILABLE = False


class SerialManager:
    """Manages non-blocking serial connection to the Nuvoton W78E052D board.

    Also supports explicit injection of raw UART lines for testing the parser
    and event pipeline without physical hardware attached.
    """

    def __init__(
        self,
        on_packet: Callable[[TelemetryPacket], None],
        stale_timeout_s: float = 6.0,
    ) -> None:
        self._on_packet = on_packet
        self.stale_timeout_s = stale_timeout_s

        self._lock = threading.Lock()
        self._serial_conn: Any = None
        self._thread: Optional[threading.Thread] = None
        self._stop_event = threading.Event()

        self.status: ComponentStatus = ComponentStatus.DISCONNECTED
        self.port: str = ""
        self.baud_rate: int = 9600
        self.last_error: Optional[str] = None
        self.last_rx_time: Optional[datetime] = None
        self.last_raw_frame: Optional[str] = None
        self.frames_received: int = 0
        self.frames_rejected: int = 0
        self.recent_logs: deque[dict[str, Any]] = deque(maxlen=40)

    def list_ports(self) -> list[dict[str, str]]:
        if not PYSERIAL_AVAILABLE:
            return []
        try:
            ports = serial.tools.list_ports.comports()
            return [
                {
                    "device": p.device,
                    "description": p.description or "Serial Port",
                    "hwid": p.hwid or "",
                }
                for p in ports
            ]
        except Exception as exc:
            logger.warning("Failed to list serial ports: %s", exc)
            return []

    def connect(self, port: str, baud_rate: int = 9600) -> dict[str, Any]:
        self.disconnect()

        if not PYSERIAL_AVAILABLE:
            with self._lock:
                self.status = ComponentStatus.ERROR
                self.last_error = "pyserial is not installed. Run: pip install pyserial"
            return self.get_status()

        if not port.strip():
            with self._lock:
                self.status = ComponentStatus.DISCONNECTED
                self.last_error = "No COM/serial port specified."
            return self.get_status()

        with self._lock:
            self.port = port.strip()
            self.baud_rate = baud_rate
            self.status = ComponentStatus.INITIALIZING
            self.last_error = None

        try:
            conn = serial.Serial(
                port=self.port,
                baudrate=self.baud_rate,
                timeout=1.0,
            )
            with self._lock:
                self._serial_conn = conn
                self.status = ComponentStatus.CONNECTED
                self._stop_event.clear()

            self._thread = threading.Thread(
                target=self._read_loop, name="mc8051-serial-reader", daemon=True
            )
            self._thread.start()
            self._append_log("INFO", f"Opened {self.port} @ {self.baud_rate} baud.")
        except Exception as exc:
            with self._lock:
                self._serial_conn = None
                self.status = ComponentStatus.ERROR
                self.last_error = f"Unable to open {self.port}: {exc}"
            self._append_log("ERROR", self.last_error)

        return self.get_status()

    def disconnect(self) -> dict[str, Any]:
        self._stop_event.set()
        conn = None
        with self._lock:
            conn = self._serial_conn
            self._serial_conn = None
        if conn is not None:
            try:
                conn.close()
            except Exception:
                pass
        if self._thread and self._thread.is_alive():
            self._thread.join(timeout=1.5)
        self._thread = None
        with self._lock:
            if self.status in (ComponentStatus.CONNECTED, ComponentStatus.INITIALIZING):
                self._append_log("INFO", f"Closed {self.port or 'serial port'}.")
            self.status = ComponentStatus.DISCONNECTED
        return self.get_status()

    def _read_loop(self) -> None:
        while not self._stop_event.is_set():
            conn = self._serial_conn
            if conn is None:
                break
            try:
                raw_bytes = conn.readline()
                if not raw_bytes:
                    continue
                line = raw_bytes.decode("utf-8", errors="replace").strip()
                if not line:
                    continue
                self.process_raw_frame(line, source=EventSource.HARDWARE)
            except Exception as exc:
                with self._lock:
                    self.status = ComponentStatus.ERROR
                    self.last_error = f"Serial read failure: {exc}"
                self._append_log("ERROR", self.last_error)
                break
            time.sleep(0.01)

    def process_raw_frame(
        self,
        raw_frame: str,
        source: EventSource = EventSource.HARDWARE,
    ) -> tuple[Optional[TelemetryPacket], Optional[str]]:
        packet, err = parse_mc8051_frame(raw_frame, source=source)
        now = datetime.now()

        with self._lock:
            self.last_raw_frame = raw_frame.strip()
            if err or packet is None:
                self.frames_rejected += 1
                self._append_log(
                    "REJECTED", f"[{source.value}] {raw_frame.strip()} -> {err}"
                )
                return None, err

            self.frames_received += 1
            self.last_rx_time = now
            self._append_log(
                "RX",
                f"[{source.value}] {packet.state.value} | "
                f"dist={packet.distance_cm if packet.distance_cm is not None else 'INVALID'} cm | "
                f"alarm={int(packet.alarm)}",
            )

        self._on_packet(packet)
        return packet, None

    def _append_log(self, level: str, message: str) -> None:
        self.recent_logs.appendleft(
            {
                "timestamp": datetime.now().strftime("%H:%M:%S"),
                "level": level,
                "message": message,
            }
        )

    def is_stale(self) -> bool:
        if self.last_rx_time is None:
            return True
        return (datetime.now() - self.last_rx_time).total_seconds() > self.stale_timeout_s

    def get_status(self) -> dict[str, Any]:
        with self._lock:
            stale = (
                True
                if self.last_rx_time is None
                else (datetime.now() - self.last_rx_time).total_seconds()
                > self.stale_timeout_s
            )
            return {
                "pyserial_available": PYSERIAL_AVAILABLE,
                "status": self.status.value,
                "port": self.port,
                "baud_rate": self.baud_rate,
                "last_error": self.last_error,
                "last_rx_time": self.last_rx_time.isoformat()
                if self.last_rx_time
                else None,
                "last_raw_frame": self.last_raw_frame,
                "frames_received": self.frames_received,
                "frames_rejected": self.frames_rejected,
                "is_stale": stale,
                "recent_logs": list(self.recent_logs),
            }
