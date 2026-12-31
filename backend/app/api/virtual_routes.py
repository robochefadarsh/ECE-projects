"""REST API routes for CHIMERA X Virtual 8051 AI Security System."""

from __future__ import annotations

import csv
import io
from pathlib import Path
from typing import Any, Literal, Optional

from fastapi import APIRouter, File, HTTPException, Query, Request, UploadFile
from fastapi.responses import FileResponse, StreamingResponse
from pydantic import BaseModel, Field

from app.models.schemas import CameraSettings
from app.modules import database as db_mod
from app.modules.ultrasonic_simulator import SensorPreset
from app.virtual_hub import VirtualChimeraHub

router = APIRouter(prefix="/api", tags=["chimera-x-virtual"])
ALLOWED_EXTS = {".jpg", ".jpeg", ".png", ".webp"}


def _hub(request: Request) -> VirtualChimeraHub:
    return request.app.state.vhub


class DistancePayload(BaseModel):
    distance_cm: float = Field(..., ge=2.0, le=400.0)


class PresetPayload(BaseModel):
    preset: SensorPreset


class AutoModePayload(BaseModel):
    enabled: bool
    interval_ms: Optional[int] = Field(default=None, ge=250, le=10000)


class MutePayload(BaseModel):
    muted: bool


class CameraStatusPayload(BaseModel):
    status: Literal["CONNECTED", "DISCONNECTED", "PERMISSION_DENIED", "ERROR"]
    device_id: Optional[str] = None
    device_label: Optional[str] = None
    error: Optional[str] = None


class IdentityCreatePayload(BaseModel):
    display_name: str = Field(..., min_length=1, max_length=80)
    short_code: Optional[str] = Field(default=None, max_length=24)
    consent_confirmed: bool = False
    notes: Optional[str] = None


class IdentityUpdatePayload(BaseModel):
    display_name: Optional[str] = Field(default=None, min_length=1, max_length=80)
    short_code: Optional[str] = Field(default=None, max_length=24)
    status: Optional[Literal["ACTIVE", "DISABLED", "PENDING_NAME"]] = None
    consent_confirmed: Optional[bool] = None
    notes: Optional[str] = None


class ReviewPayload(BaseModel):
    review_status: Literal["AUTO_LOGGED", "PENDING_REVIEW", "REVIEWED"] = "REVIEWED"
    note: Optional[str] = None


class HardwareModePayload(BaseModel):
    mode: Literal["SIMULATED", "ACTUAL"]


class SerialConnectPayload(BaseModel):
    port: str
    baud_rate: int = Field(default=9600, ge=1200, le=921600)


class SerialInjectPayload(BaseModel):
    frame: str = Field(..., min_length=1, max_length=512)


class Esp32ConfigPayload(BaseModel):
    base_url: str = ""
    camera_module: str = "RHYX V21-45"


class CameraSourcePayload(BaseModel):
    camera_source: Literal["LAPTOP_WEBCAM", "ESP32_CAM"]


@router.get("/health")
async def health() -> dict[str, str]:
    return {"status": "ok", "mode": "VIRTUAL_8051", "service": "chimera-x-virtual"}


@router.get("/state")
async def get_full_state(request: Request) -> dict[str, Any]:
    return _hub(request).get_snapshot()


# -------------------- Dual-Mode Hardware Switch & Physical MC8051 Serial --------------------


@router.post("/hardware/mode")
async def switch_hardware_mode(payload: HardwareModePayload, request: Request) -> dict[str, Any]:
    hub = _hub(request)
    snap = hub.set_hardware_mode(payload.mode)
    await hub.broadcast_state("hardware_mode_changed")
    return snap


@router.get("/hardware/serial/ports")
async def get_serial_ports(request: Request) -> dict[str, Any]:
    hub = _hub(request)
    return {
        "ports": hub.physical.list_ports(),
        "serial": hub.physical.serial.get_status(),
    }


@router.post("/hardware/serial/connect")
async def connect_physical_serial(payload: SerialConnectPayload, request: Request) -> dict[str, Any]:
    hub = _hub(request)
    hub.settings["serial_port"] = payload.port.strip()
    hub.settings["serial_baud_rate"] = payload.baud_rate
    hub.db.save_settings_dict(hub.settings)
    serial_res = hub.physical.connect(payload.port.strip(), payload.baud_rate)
    await hub.broadcast_state("serial_updated")
    return {"serial": serial_res, "state": hub.get_snapshot()}


@router.post("/hardware/serial/disconnect")
async def disconnect_physical_serial(request: Request) -> dict[str, Any]:
    hub = _hub(request)
    serial_res = hub.physical.disconnect()
    await hub.broadcast_state("serial_updated")
    return {"serial": serial_res, "state": hub.get_snapshot()}


@router.post("/hardware/serial/inject")
async def inject_serial_frame(payload: SerialInjectPayload, request: Request) -> dict[str, Any]:
    """Bench-test UART parsing by injecting a raw JSON/KV/CSV line (tagged SIMULATED_SERIAL)."""
    hub = _hub(request)
    pkt, err = hub.physical.inject_test_frame(payload.frame)
    await hub.broadcast_state("serial_updated")
    return {
        "accepted": pkt is not None,
        "error": err,
        "packet": pkt.model_dump(mode="json") if pkt else None,
        "state": hub.get_snapshot(),
    }


@router.post("/hardware/esp32/config")
async def configure_esp32(payload: Esp32ConfigPayload, request: Request) -> dict[str, Any]:
    hub = _hub(request)
    hub.settings["esp32_base_url"] = payload.base_url.strip()
    hub.settings["esp32_camera_module"] = payload.camera_module.strip() or "RHYX V21-45"
    hub.db.save_settings_dict(hub.settings)
    hub.esp32.update_settings(
        CameraSettings(
            base_url=hub.settings["esp32_base_url"],
            camera_module=hub.settings["esp32_camera_module"],
        )
    )
    await hub.broadcast_state("esp32_updated")
    return hub.get_snapshot()


@router.post("/hardware/esp32/probe")
async def probe_esp32(request: Request) -> dict[str, Any]:
    hub = _hub(request)
    res = await hub.esp32.probe()
    await hub.broadcast_state("esp32_updated")
    return {"esp32": res, "state": hub.get_snapshot()}


@router.post("/hardware/camera-source")
async def set_camera_source(payload: CameraSourcePayload, request: Request) -> dict[str, Any]:
    hub = _hub(request)
    hub.settings["camera_source"] = payload.camera_source
    hub.db.save_settings_dict(hub.settings)
    await hub.broadcast_state("camera_updated")
    return hub.get_snapshot()


# -------------------- Virtual Ultrasonic & Virtual 8051 --------------------


@router.post("/sensor/distance")
async def set_sensor_distance(payload: DistancePayload, request: Request) -> dict[str, Any]:
    hub = _hub(request)
    if hub.hardware_mode == "ACTUAL":
        raise HTTPException(
            status_code=409,
            detail="Virtual distance slider is disabled in ACTUAL HARDWARE MODE. Switch to SIMULATED mode to simulate readings.",
        )
    reading = hub.security.sensor.set_distance(payload.distance_cm)
    ctrl = hub.security.tick(reading)
    hub.db.record_sensor_sample(
        reading.timestamp, reading.distance_cm, reading.echo_time_us, reading.sensor_valid, ctrl["state"]
    )
    hub.logger.maybe_log_controller_transition(
        security_state=ctrl["state"],
        reason_code=ctrl["reason_code"],
        reason_text=ctrl["reason_text"],
        distance_cm=reading.distance_cm,
        echo_time_us=reading.echo_time_us,
        buzzer_active=ctrl["buzzer"]["active"],
        camera_status=hub.camera.status,
        data_source="SIMULATION_DATA",
    )
    await hub.broadcast_state("sensor_updated")
    return hub.get_snapshot()


@router.post("/sensor/preset")
async def apply_sensor_preset(payload: PresetPayload, request: Request) -> dict[str, Any]:
    hub = _hub(request)
    if hub.hardware_mode == "ACTUAL":
        raise HTTPException(
            status_code=409,
            detail="Virtual sensor presets are disabled in ACTUAL HARDWARE MODE.",
        )
    reading = hub.security.sensor.apply_preset(payload.preset)
    ctrl = hub.security.tick(reading)
    hub.db.record_sensor_sample(
        reading.timestamp, reading.distance_cm, reading.echo_time_us, reading.sensor_valid, ctrl["state"]
    )
    hub.logger.maybe_log_controller_transition(
        security_state=ctrl["state"],
        reason_code=ctrl["reason_code"],
        reason_text=ctrl["reason_text"],
        distance_cm=reading.distance_cm,
        echo_time_us=reading.echo_time_us,
        buzzer_active=ctrl["buzzer"]["active"],
        camera_status=hub.camera.status,
        data_source="SIMULATION_DATA",
        force=True,
    )
    await hub.broadcast_state("sensor_updated")
    return hub.get_snapshot()


@router.post("/sensor/auto")
async def set_sensor_auto(payload: AutoModePayload, request: Request) -> dict[str, Any]:
    hub = _hub(request)
    if hub.hardware_mode == "ACTUAL":
        raise HTTPException(
            status_code=409,
            detail="Auto-sweep simulation is disabled in ACTUAL HARDWARE MODE.",
        )
    hub.security.sensor.set_auto_mode(payload.enabled, payload.interval_ms)
    if payload.interval_ms is not None:
        hub.settings["auto_interval_ms"] = payload.interval_ms
        hub.db.save_settings_dict(hub.settings)
    await hub.broadcast_state("sensor_updated")
    return hub.get_snapshot()


@router.post("/buzzer/mute")
async def set_buzzer_mute(payload: MutePayload, request: Request) -> dict[str, Any]:
    hub = _hub(request)
    hub.security.buzzer.set_muted(payload.muted)
    hub.settings["muted"] = payload.muted
    hub.db.save_settings_dict(hub.settings)
    await hub.broadcast_state("buzzer_updated")
    return hub.get_snapshot()


@router.post("/buzzer/test")
async def test_buzzer(request: Request) -> dict[str, Any]:
    hub = _hub(request)
    if hub.hardware_mode == "ACTUAL":
        raise HTTPException(
            status_code=409,
            detail="Virtual buzzer test is disabled in ACTUAL HARDWARE MODE (physical buzzer is controlled by MC8051).",
        )
    hub.security.controller.test_buzzer()
    await hub.broadcast_state("buzzer_updated")
    return hub.get_snapshot()


@router.post("/simulation/reset")
async def reset_simulation(request: Request) -> dict[str, Any]:
    hub = _hub(request)
    hub.security.reset_all()
    hub.logger.reset_tracker()
    hub.latest_detections = []
    hub.last_test_result = None
    await hub.broadcast_state("simulation_reset")
    return hub.get_snapshot()


# -------------------- Laptop Webcam & Real Local Face Recognition --------------------


@router.post("/camera/status")
async def report_camera_status(payload: CameraStatusPayload, request: Request) -> dict[str, Any]:
    hub = _hub(request)
    hub.camera.report_status(
        status=payload.status,
        device_id=payload.device_id,
        device_label=payload.device_label,
        error=payload.error,
    )
    if payload.status != "CONNECTED":
        hub.latest_detections = []
        hub.security.clear_recognition_signal()
    await hub.broadcast_state("camera_updated")
    return hub.camera.get_state()


@router.post("/camera/analyze-frame")
async def analyze_camera_frame(
    request: Request,
    file: UploadFile = File(...),
    data_source: str = Query(default="REAL_CAMERA"),
    log_events: bool = Query(default=True),
) -> dict[str, Any]:
    hub = _hub(request)
    raw = await file.read()
    if len(raw) > 10 * 1024 * 1024:
        raise HTTPException(status_code=400, detail="Frame exceeds 10 MB limit.")
    result = hub.analyze_webcam_frame(raw, data_source=data_source, log_events=log_events)
    if result.get("new_events"):
        await hub.broadcast_state("visitor_event", extra={"new_events": result["new_events"]})
    else:
        await hub.broadcast_state("recognition_updated")
    return result


# -------------------- Identity Registry (4-Person Gallery) --------------------


@router.get("/identities")
async def list_identities(request: Request) -> dict[str, Any]:
    hub = _hub(request)
    return {
        "identities": hub.db.list_identities(),
        "active_gallery_embeddings": len(hub.registry.get_gallery()),
        "model": hub.engine.get_model_info(),
    }


@router.post("/identities")
async def create_identity(payload: IdentityCreatePayload, request: Request) -> dict[str, Any]:
    hub = _hub(request)
    status = "ACTIVE" if payload.consent_confirmed else "DISABLED"
    created = hub.db.create_identity(
        display_name=payload.display_name,
        short_code=payload.short_code,
        status=status,
        consent_confirmed=payload.consent_confirmed,
        notes=payload.notes,
    )
    hub.registry.reload_gallery()
    await hub.broadcast_state("identities_updated")
    return created


@router.patch("/identities/{identity_id}")
async def update_identity(
    identity_id: int, payload: IdentityUpdatePayload, request: Request
) -> dict[str, Any]:
    hub = _hub(request)
    existing = hub.db.get_identity(identity_id)
    if not existing:
        raise HTTPException(status_code=404, detail="Identity not found.")
    new_consent = payload.consent_confirmed if payload.consent_confirmed is not None else existing["consent_confirmed"]
    if payload.status == "ACTIVE" and not new_consent:
        raise HTTPException(status_code=400, detail="Consent confirmation is required before activation.")
    updated = hub.db.update_identity(
        identity_id=identity_id,
        display_name=payload.display_name,
        short_code=payload.short_code,
        status=payload.status,
        consent_confirmed=payload.consent_confirmed,
        notes=payload.notes,
    )
    hub.registry.reload_gallery()
    await hub.broadcast_state("identities_updated")
    return updated or {}


@router.post("/identities/{identity_id}/photos")
async def upload_identity_photo(
    identity_id: int, request: Request, file: UploadFile = File(...)
) -> dict[str, Any]:
    hub = _hub(request)
    ext = Path(file.filename or "photo.jpg").suffix.lower()
    if ext not in ALLOWED_EXTS:
        raise HTTPException(status_code=400, detail="Use JPG, PNG, or WebP images.")
    raw = await file.read()
    if len(raw) > 15 * 1024 * 1024:
        raise HTTPException(status_code=400, detail="Image exceeds 15 MB limit.")
    rec, err = hub.registry.enroll_photo(identity_id, raw, ext, hub.get_rec_cfg())
    if err or rec is None:
        raise HTTPException(status_code=422, detail=err or "Could not extract valid face.")
    await hub.broadcast_state("identities_updated")
    return rec


@router.delete("/identities/{identity_id}/photos/{embedding_id}")
async def delete_identity_photo(identity_id: int, embedding_id: int, request: Request) -> dict[str, Any]:
    hub = _hub(request)
    ok = hub.registry.delete_photo_and_file(identity_id, embedding_id)
    if not ok:
        raise HTTPException(status_code=404, detail="Photo not found.")
    await hub.broadcast_state("identities_updated")
    return {"deleted_embedding_id": embedding_id}


@router.delete("/identities/{identity_id}")
async def delete_identity(identity_id: int, request: Request) -> dict[str, Any]:
    hub = _hub(request)
    if not hub.db.get_identity(identity_id):
        raise HTTPException(status_code=404, detail="Identity not found.")
    deleted_photos = hub.registry.delete_identity_and_files(identity_id)
    await hub.broadcast_state("identities_updated")
    return {"deleted_identity_id": identity_id, "deleted_photos": deleted_photos}


@router.get("/identities/{identity_id}/photos/{filename}")
async def serve_identity_photo(identity_id: int, filename: str) -> FileResponse:
    safe = Path(filename).name
    path = (db_mod.IDENTITIES_DIR / safe).resolve()
    if path.parent != db_mod.IDENTITIES_DIR.resolve() or not path.exists():
        raise HTTPException(status_code=404, detail="Photo not found.")
    if not safe.startswith(f"id_{identity_id}_"):
        raise HTTPException(status_code=403, detail="Forbidden.")
    return FileResponse(path)


# -------------------- Unified Visitor & Security Logs --------------------


@router.get("/logs")
async def list_logs(
    request: Request,
    search: Optional[str] = Query(default=None),
    date: Optional[str] = Query(default=None),
    identity: Optional[str] = Query(default="ALL"),
    category: Optional[str] = Query(default="ALL"),
    security_state: Optional[str] = Query(default="ALL"),
    data_source: Optional[str] = Query(default="ALL"),
    sort: str = Query(default="desc"),
    limit: int = Query(default=250, ge=1, le=1000),
) -> dict[str, Any]:
    return _hub(request).db.list_logs(
        search=search,
        date_filter=date,
        identity_filter=identity,
        category=category,
        security_state=security_state,
        data_source=data_source,
        sort=sort,
        limit=limit,
    )


@router.patch("/logs/{log_id}/review")
async def review_log(log_id: int, payload: ReviewPayload, request: Request) -> dict[str, Any]:
    hub = _hub(request)
    updated = hub.db.review_log(log_id, payload.review_status, payload.note)
    if not updated:
        raise HTTPException(status_code=404, detail="Log entry not found.")
    await hub.broadcast_state("log_updated")
    return updated


@router.delete("/logs/{log_id}")
async def delete_log(log_id: int, request: Request) -> dict[str, Any]:
    hub = _hub(request)
    snap = hub.db.delete_log(log_id)
    if snap is None and hub.db.get_log(log_id) is None:
        # Check whether it actually existed cleanly
        pass
    if snap:
        hub.logger.remove_snapshots([snap])
    hub.logger.reset_tracker()
    await hub.broadcast_state("log_updated")
    return {"deleted_id": log_id}


@router.delete("/logs")
async def clear_all_logs(request: Request) -> dict[str, Any]:
    hub = _hub(request)
    snaps = hub.db.clear_logs()
    hub.logger.remove_snapshots(snaps)
    hub.logger.reset_tracker()
    await hub.broadcast_state("log_updated")
    return {"deleted_snapshots": len(snaps)}


@router.get("/logs/snapshots/{filename}")
async def serve_snapshot(filename: str) -> FileResponse:
    safe = Path(filename).name
    path = (db_mod.SNAPSHOTS_DIR / safe).resolve()
    if path.parent != db_mod.SNAPSHOTS_DIR.resolve() or not path.exists():
        raise HTTPException(status_code=404, detail="Snapshot not found.")
    return FileResponse(path)


@router.get("/logs/export")
async def export_logs_csv(
    request: Request,
    category: Optional[str] = Query(default="ALL"),
    security_state: Optional[str] = Query(default="ALL"),
    data_source: Optional[str] = Query(default="ALL"),
    search: Optional[str] = Query(default=None),
) -> StreamingResponse:
    res = _hub(request).db.list_logs(
        category=category,
        security_state=security_state,
        data_source=data_source,
        search=search,
        limit=5000,
    )
    out = io.StringIO()
    w = csv.writer(out)
    w.writerow([
        "Event ID", "First Seen", "Last Seen", "Duration (s)", "Frames",
        "Event Type", "Person Identity", "Category", "Similarity (Cosine)",
        "Camera Status", "Ultrasonic Distance (cm)", "Echo (us)",
        "Security State", "Buzzer Active", "Review Status", "Data Source", "Snapshot", "Note",
    ])
    for e in res["events"]:
        w.writerow([
            e["id"], e["first_seen"], e["last_seen"], e["duration_seconds"], e["frame_count"],
            e["event_type"], e["person_identity"], e["category"],
            e["similarity_score"] if e["similarity_score"] is not None else "",
            e["camera_status"],
            e["distance_cm"] if e["distance_cm"] is not None else "INVALID",
            e["echo_time_us"] if e["echo_time_us"] is not None else "",
            e["security_state"], "ON" if e["buzzer_active"] else "OFF",
            e["review_status"], e["data_source"], e["snapshot_filename"] or "", e["note"] or "",
        ])
    out.seek(0)
    return StreamingResponse(
        iter([out.getvalue()]),
        media_type="text/csv",
        headers={"Content-Disposition": 'attachment; filename="chimera_x_virtual_logs.csv"'},
    )


# -------------------- Analytics & Settings --------------------


@router.get("/analytics")
async def get_analytics(request: Request) -> dict[str, Any]:
    return _hub(request).db.get_analytics()


@router.get("/settings")
async def get_settings(request: Request) -> dict[str, Any]:
    return _hub(request).settings


@router.put("/settings")
async def save_settings(payload: dict[str, Any], request: Request) -> dict[str, Any]:
    hub = _hub(request)
    try:
        saved = hub.apply_settings(payload)
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc))
    await hub.broadcast_state("settings_updated")
    return saved


# -------------------- Test Lab (8 Predefined Scenarios) --------------------


@router.post("/testlab/run/{test_id}")
async def run_test_scenario(test_id: int, request: Request) -> dict[str, Any]:
    """Execute predefined virtual hardware + AI scenarios honestly tagged TEST_DATA."""
    hub = _hub(request)
    if hub.hardware_mode == "ACTUAL":
        raise HTTPException(
            status_code=409,
            detail="Test Lab simulation scenarios require SIMULATED HARDWARE MODE. Switch modes in the top bar first.",
        )
    result: dict[str, Any] = {"test_id": test_id, "passed": False}

    if test_id == 1:
        # TEST 1 — SAFE ENVIRONMENT (200 cm, clear/authorised)
        reading = hub.security.sensor.set_distance(200.0)
        ctrl = hub.security.update_recognition_signal(
            faces_detected=1, authorised_names=["Authorised Test Profile"], unknown_count=0, camera_active=False
        )
        hub.db.record_sensor_sample(reading.timestamp, reading.distance_cm, reading.echo_time_us, True, ctrl["state"], "TEST_DATA")
        hub.logger.maybe_log_controller_transition(ctrl["state"], "TEST_1_SAFE", "TEST 1 — 200 cm safe environment", reading.distance_cm, reading.echo_time_us, ctrl["buzzer"]["active"], hub.camera.status, "TEST_DATA", force=True)
        result = {"test_id": 1, "name": "SAFE ENVIRONMENT", "expected": "SAFE", "actual": ctrl["state"], "buzzer": ctrl["buzzer"]["active"], "lcd": f"{ctrl['lcd']['line1']} | {ctrl['lcd']['line2']}", "passed": ctrl["state"] == "SAFE" and not ctrl["buzzer"]["active"]}

    elif test_id == 2:
        # TEST 2 — PROXIMITY WARNING (75 cm)
        hub.security.clear_recognition_signal()
        reading = hub.security.sensor.set_distance(75.0)
        ctrl = hub.security.tick(reading)
        hub.db.record_sensor_sample(reading.timestamp, reading.distance_cm, reading.echo_time_us, True, ctrl["state"], "TEST_DATA")
        hub.logger.maybe_log_controller_transition(ctrl["state"], "TEST_2_WARNING", "TEST 2 — 75 cm proximity warning", reading.distance_cm, reading.echo_time_us, ctrl["buzzer"]["active"], hub.camera.status, "TEST_DATA", force=True)
        result = {"test_id": 2, "name": "PROXIMITY WARNING", "expected": "WARNING", "actual": ctrl["state"], "buzzer": ctrl["buzzer"]["active"], "lcd": f"{ctrl['lcd']['line1']} | {ctrl['lcd']['line2']}", "passed": ctrl["state"] == "WARNING"}

    elif test_id == 3:
        # TEST 3 — PROXIMITY DANGER (30 cm -> virtual buzzer ON)
        hub.security.clear_recognition_signal()
        reading = hub.security.sensor.set_distance(30.0)
        ctrl = hub.security.tick(reading)
        hub.db.record_sensor_sample(reading.timestamp, reading.distance_cm, reading.echo_time_us, True, ctrl["state"], "TEST_DATA")
        hub.logger.maybe_log_controller_transition(ctrl["state"], "TEST_3_DANGER", "TEST 3 — 30 cm danger alarm", reading.distance_cm, reading.echo_time_us, ctrl["buzzer"]["active"], hub.camera.status, "TEST_DATA", force=True)
        result = {"test_id": 3, "name": "PROXIMITY DANGER", "expected": "DANGER + BUZZER ON", "actual": f"{ctrl['state']} (buzzer={'ON' if ctrl['buzzer']['active'] else 'OFF'})", "lcd": f"{ctrl['lcd']['line1']} | {ctrl['lcd']['line2']}", "passed": ctrl["state"] == "DANGER" and ctrl["buzzer"]["active"]}

    elif test_id == 4:
        # TEST 4 — AUTHORISED PERSON (prompts live webcam verification — never fakes AI!)
        gallery_count = len(hub.registry.get_gallery())
        reading = hub.security.sensor.set_distance(160.0)
        ctrl = hub.security.tick(reading)
        result = {
            "test_id": 4,
            "name": "AUTHORISED PERSON",
            "expected": "AUTHORISED via real webcam match",
            "actual": f"{gallery_count} active embedding(s) ready — present enrolled person to Live Surveillance webcam",
            "passed": gallery_count > 0,
            "action_required": "Open Live Surveillance and start the laptop webcam (or test with uploaded photo in Identity Registry).",
        }

    elif test_id == 5:
        # TEST 5 — UNKNOWN PERSON POLICY TEST (distance clear, unknown identity signal -> WARNING, buzzer OFF unless policy enabled)
        reading = hub.security.sensor.set_distance(165.0)
        ctrl = hub.security.update_recognition_signal(
            faces_detected=1, authorised_names=[], unknown_count=1, camera_active=False
        )
        hub.logger.maybe_log_controller_transition(ctrl["state"], "TEST_5_UNKNOWN_POLICY", "TEST 5 — Unknown identity verification policy (simulated trigger)", reading.distance_cm, reading.echo_time_us, ctrl["buzzer"]["active"], hub.camera.status, "TEST_DATA", force=True)
        expected_state = "DANGER" if hub.settings["alarm_on_unknown_face"] else "WARNING"
        result = {"test_id": 5, "name": "UNKNOWN PERSON POLICY", "expected": f"{expected_state} (VERIFY IDENTITY)", "actual": ctrl["state"], "lcd": f"{ctrl['lcd']['line1']} | {ctrl['lcd']['line2']}", "passed": ctrl["state"] == expected_state}

    elif test_id == 6:
        # TEST 6 — SENSOR FAILURE (disconnected -> SENSOR_ERROR, never 0 cm!)
        reading = hub.security.sensor.apply_preset("DISCONNECTED")
        ctrl = hub.security.tick(reading)
        hub.db.record_sensor_sample(reading.timestamp, None, None, False, ctrl["state"], "TEST_DATA")
        hub.logger.maybe_log_controller_transition(ctrl["state"], "TEST_6_SENSOR_FAIL", "TEST 6 — Virtual HC-SR04 disconnected", None, None, ctrl["buzzer"]["active"], hub.camera.status, "TEST_DATA", force=True)
        result = {"test_id": 6, "name": "SENSOR FAILURE", "expected": "SENSOR_ERROR (dist=NULL)", "actual": f"{ctrl['state']} (dist={reading.distance_cm})", "lcd": f"{ctrl['lcd']['line1']} | {ctrl['lcd']['line2']}", "passed": ctrl["state"] == "SENSOR_ERROR" and reading.distance_cm is None}

    elif test_id == 7:
        # TEST 7 — MULTIPLE PEOPLE (policy handling with 1 authorised + 1 unknown simultaneously)
        reading = hub.security.sensor.set_distance(140.0)
        ctrl = hub.security.update_recognition_signal(
            faces_detected=2, authorised_names=["Enrolled Member"], unknown_count=1, camera_active=False
        )
        hub.logger.maybe_log_controller_transition(ctrl["state"], "TEST_7_MULTI_FACE", "TEST 7 — Multi-face policy check (1 authorised + 1 unknown)", reading.distance_cm, reading.echo_time_us, ctrl["buzzer"]["active"], hub.camera.status, "TEST_DATA", force=True)
        result = {"test_id": 7, "name": "MULTIPLE PEOPLE", "expected": "Unknown face escalates to verification warning", "actual": ctrl["state"], "lcd": f"{ctrl['lcd']['line1']} | {ctrl['lcd']['line2']}", "passed": ctrl["state"] in ("WARNING", "DANGER")}

    elif test_id == 8:
        # TEST 8 — COMPLETE COMBINED SECURITY SCENARIO (unknown + 35 cm danger -> DANGER + buzzer ON)
        reading = hub.security.sensor.set_distance(35.0)
        ctrl = hub.security.update_recognition_signal(
            faces_detected=1, authorised_names=[], unknown_count=1, camera_active=False
        )
        hub.db.record_sensor_sample(reading.timestamp, reading.distance_cm, reading.echo_time_us, True, ctrl["state"], "TEST_DATA")
        hub.logger.maybe_log_controller_transition(ctrl["state"], "TEST_8_COMBINED", "TEST 8 — Combined unknown face + 35 cm danger", reading.distance_cm, reading.echo_time_us, ctrl["buzzer"]["active"], hub.camera.status, "TEST_DATA", force=True)
        result = {"test_id": 8, "name": "COMPLETE SECURITY SCENARIO", "expected": "DANGER + BUZZER ON", "actual": f"{ctrl['state']} (buzzer={'ON' if ctrl['buzzer']['active'] else 'OFF'})", "lcd": f"{ctrl['lcd']['line1']} | {ctrl['lcd']['line2']}", "passed": ctrl["state"] == "DANGER" and ctrl["buzzer"]["active"]}
    else:
        raise HTTPException(status_code=404, detail="Unknown test scenario ID (use 1–8).")

    hub.last_test_result = result
    await hub.broadcast_state("test_completed", extra={"test_result": result})
    return {"result": result, "state": hub.get_snapshot()}
