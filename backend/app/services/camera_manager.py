"""Explicit ESP32-CAM configuration and reachability manager.

Camera module confirmed on hardware: RHYX V21-45 (not OV2640).
Note: RHYX V21-45 outputs raw RGB565 / YUV422 (no onboard hardware JPEG encoder),
so ESP32-CAM firmware typically serves lower-resolution software-encoded JPEG
frames over /capture and/or port 81 /stream.
No unknown camera IP address is hardcoded.
"""

from __future__ import annotations

from datetime import datetime
from typing import Any, Optional
from urllib.parse import urlparse

import httpx

from app.models.schemas import CameraSettings, ComponentStatus


def normalize_camera_urls(settings: CameraSettings) -> CameraSettings:
    """Derive standard CameraWebServer endpoints (port 80 control/capture, port 81 stream)."""
    base = settings.base_url.strip().rstrip("/")
    stream = settings.stream_url.strip()
    capture = settings.capture_url.strip()
    status = settings.status_url.strip()

    if base:
        if not base.startswith(("http://", "https://")):
            base = f"http://{base}"
        parsed = urlparse(base)
        host = parsed.hostname or ""
        scheme = parsed.scheme or "http"
        port = parsed.port

        base_origin = f"{scheme}://{host}:{port}" if port else f"{scheme}://{host}"
        if not stream:
            stream = f"{scheme}://{host}:81/stream"
        if not capture:
            capture = f"{base_origin}/capture"
        if not status:
            status = f"{base_origin}/status"

    return CameraSettings(
        base_url=base,
        stream_url=stream,
        capture_url=capture,
        status_url=status,
        camera_module=settings.camera_module or "RHYX V21-45",
        refresh_interval_ms=settings.refresh_interval_ms,
        auto_reconnect=settings.auto_reconnect,
        fit_mode=settings.fit_mode,
    )


class CameraManager:
    """Tracks ESP32-CAM (RHYX V21-45) configuration, last connection time, and reachability."""

    def __init__(self, initial_settings: CameraSettings) -> None:
        self.settings: CameraSettings = normalize_camera_urls(initial_settings)
        self.status: ComponentStatus = (
            ComponentStatus.UNKNOWN
            if not (self.settings.stream_url or self.settings.base_url)
            else ComponentStatus.DISCONNECTED
        )
        self.wifi_status: ComponentStatus = ComponentStatus.UNKNOWN
        self.last_successful_connection: Optional[str] = None
        self.last_checked_at: Optional[str] = None
        self.last_error: Optional[str] = None
        self.camera_metadata: dict[str, Any] = {}

    def update_settings(self, settings: CameraSettings) -> CameraSettings:
        self.settings = normalize_camera_urls(settings)
        if not (self.settings.stream_url or self.settings.base_url):
            self.status = ComponentStatus.UNKNOWN
            self.wifi_status = ComponentStatus.UNKNOWN
            self.last_error = "Camera URL is not configured yet."
        else:
            self.status = ComponentStatus.DISCONNECTED
            self.last_error = None
        return self.settings

    def configured_ip(self) -> Optional[str]:
        target = self.settings.base_url or self.settings.stream_url
        if not target:
            return None
        try:
            return urlparse(target).hostname
        except Exception:
            return None

    async def probe(self) -> dict[str, Any]:
        """Attempt lightweight HTTP probe against /status, /capture, or /stream."""
        self.last_checked_at = datetime.now().isoformat()

        if not self.settings.base_url and not self.settings.stream_url:
            self.status = ComponentStatus.UNKNOWN
            self.wifi_status = ComponentStatus.UNKNOWN
            self.last_error = "No ESP32-CAM address configured. Enter the IP printed in Arduino Serial Monitor."
            return self.get_status()

        self.status = ComponentStatus.INITIALIZING
        status_url = self.settings.status_url
        capture_url = self.settings.capture_url
        stream_url = self.settings.stream_url

        try:
            async with httpx.AsyncClient(timeout=4.0) as client:
                if status_url:
                    try:
                        resp = await client.get(status_url)
                        if resp.status_code == 200:
                            self.status = ComponentStatus.CONNECTED
                            self.wifi_status = ComponentStatus.CONNECTED
                            self.last_successful_connection = datetime.now().isoformat()
                            self.last_error = None
                            try:
                                self.camera_metadata = resp.json()
                            except Exception:
                                self.camera_metadata = {"raw_status": resp.text[:200]}
                            return self.get_status()
                    except Exception:
                        pass

                if capture_url:
                    try:
                        cap = await client.get(capture_url)
                        if cap.status_code == 200 and cap.content[:2] == b"\xff\xd8":
                            self.status = ComponentStatus.CONNECTED
                            self.wifi_status = ComponentStatus.CONNECTED
                            self.last_successful_connection = datetime.now().isoformat()
                            self.last_error = None
                            self.camera_metadata["capture_content_type"] = cap.headers.get("content-type", "")
                            return self.get_status()
                    except Exception:
                        pass

                if stream_url:
                    async with client.stream("GET", stream_url) as stream_resp:
                        if stream_resp.status_code == 200:
                            self.status = ComponentStatus.CONNECTED
                            self.wifi_status = ComponentStatus.CONNECTED
                            self.last_successful_connection = datetime.now().isoformat()
                            self.last_error = None
                            self.camera_metadata["stream_content_type"] = stream_resp.headers.get("content-type", "")
                            return self.get_status()
                        else:
                            self.status = ComponentStatus.ERROR
                            self.last_error = f"Camera responded with HTTP {stream_resp.status_code}."
                            return self.get_status()

            self.status = ComponentStatus.DISCONNECTED
            self.wifi_status = ComponentStatus.UNKNOWN
            self.last_error = "Camera endpoints returned an unexpected response."
        except httpx.TimeoutException:
            self.status = ComponentStatus.DISCONNECTED
            self.wifi_status = ComponentStatus.UNKNOWN
            self.last_error = (
                "Connection timed out. Verify ESP32-CAM (RHYX V21-45) is powered (5V/1A+) and on the same Wi-Fi."
            )
        except Exception as exc:
            self.status = ComponentStatus.DISCONNECTED
            self.wifi_status = ComponentStatus.UNKNOWN
            self.last_error = f"Unreachable: {exc}"

        return self.get_status()

    def report_client_stream_state(self, state: str, error: Optional[str] = None) -> dict[str, Any]:
        """Allow browser video element to update real-time load state when direct LAN streaming is used."""
        norm = state.upper()
        self.last_checked_at = datetime.now().isoformat()
        if norm == "CONNECTED":
            self.status = ComponentStatus.CONNECTED
            self.wifi_status = ComponentStatus.CONNECTED
            self.last_successful_connection = self.last_checked_at
            self.last_error = None
        elif norm == "ERROR":
            self.status = ComponentStatus.ERROR
            self.last_error = error or "Browser failed to load stream (check IP, RHYX V21-45 JPEG encoding, CORS, or mixed content)."
        elif norm == "DISCONNECTED":
            self.status = ComponentStatus.DISCONNECTED
            self.last_error = error
        return self.get_status()

    def get_status(self) -> dict[str, Any]:
        return {
            "status": self.status.value,
            "wifi_status": self.wifi_status.value,
            "configured": bool(self.settings.stream_url or self.settings.base_url or self.settings.capture_url),
            "configured_ip": self.configured_ip(),
            "camera_module": self.settings.camera_module,
            "base_url": self.settings.base_url,
            "stream_url": self.settings.stream_url,
            "capture_url": self.settings.capture_url,
            "status_url": self.settings.status_url,
            "refresh_interval_ms": self.settings.refresh_interval_ms,
            "auto_reconnect": self.settings.auto_reconnect,
            "fit_mode": self.settings.fit_mode,
            "last_successful_connection": self.last_successful_connection,
            "last_checked_at": self.last_checked_at,
            "last_error": self.last_error,
            "metadata": self.camera_metadata,
        }
