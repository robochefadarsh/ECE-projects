"""REST API routes for CHIMERA X (Hardware Telemetry + Identity Registry + People Activity Log)."""

from __future__ import annotations

import csv
import io
import random
import uuid
from pathlib import Path
from typing import Optional

from fastapi import APIRouter, File, HTTPException, Query, Request, UploadFile
from fastapi.responses import FileResponse, Response, StreamingResponse
from pydantic import BaseModel

from app.database.db import IDENTITIES_DIR, SNAPSHOTS_DIR
from app.models.schemas import (
    CameraConfigRequest,
    EventSource,
    IdentityCreateRequest,
    IdentityStatus,
    IdentityUpdateRequest,
    ModeUpdateRequest,
    SerialConnectRequest,
    SerialSimulateFrameRequest,
    SerialSimulatePresetRequest,
    SystemSettings,
    VisitorEventSource,
    VisitorReviewRequest,
)
from app.services.hub import ChimeraXHub

router = APIRouter(prefix="/api", tags=["chimera-x"])

ALLOWED_IMAGE_EXTS = {".jpg", ".jpeg", ".png", ".webp"}


def _hub(request: Request) -> ChimeraXHub:
    return request.app.state.hub


class CameraClientStatePayload(BaseModel):
    state: str
    error: Optional[str] = None


@router.get("/health")
async def health() -> dict[str, str]:
    return {"status": "ok", "service": "chimera-x-backend"}


@router.get("/status")
async def get_status(request: Request) -> dict:
    return _hub(request).get_status_snapshot()


@router.post("/mode")
async def set_mode(payload: ModeUpdateRequest, request: Request) -> dict:
    if not payload.confirm:
        raise HTTPException(status_code=400, detail="Explicit confirmation is required to switch modes.")
    return await _hub(request).set_mode(payload.mode)


# -------------------- MC8051 Hardware Event Routes --------------------


@router.get("/events")
async def list_events(
    request: Request,
    threat_level: Optional[str] = Query(default="ALL"),
    search: Optional[str] = Query(default=None),
    sort: str = Query(default="desc"),
    limit: int = Query(default=200, ge=1, le=1000),
    offset: int = Query(default=0, ge=0),
    include_simulated: bool = Query(default=True),
) -> dict:
    hub = _hub(request)
    result = hub.db.get_events(
        mode=hub.mode.value,
        threat_level=threat_level,
        search=search,
        sort=sort,
        limit=limit,
        offset=offset,
        include_simulated=include_simulated,
    )
    return {
        "mode": hub.mode.value,
        "total": result["total"],
        "events": [e.model_dump(mode="json") for e in result["events"]],
    }


@router.delete("/events")
async def clear_events(request: Request) -> dict:
    hub = _hub(request)
    deleted = hub.db.clear_events_for_mode(hub.mode.value)
    if hub.mode.value == "DEMO":
        hub._recent_demo_history.clear()
        hub._min_dist[hub.mode] = None
        hub._max_dist[hub.mode] = None
    else:
        hub._recent_real_history.clear()
        hub._min_dist[hub.mode] = None
        hub._max_dist[hub.mode] = None
    await hub.broadcast({"type": "events_cleared", "status": hub.get_status_snapshot()})
    return {"mode": hub.mode.value, "deleted_count": deleted}


@router.get("/events/export")
async def export_events_csv(
    request: Request,
    threat_level: Optional[str] = Query(default="ALL"),
    search: Optional[str] = Query(default=None),
    sort: str = Query(default="desc"),
) -> StreamingResponse:
    hub = _hub(request)
    result = hub.db.get_events(
        mode=hub.mode.value,
        threat_level=threat_level,
        search=search,
        sort=sort,
        limit=5000,
        offset=0,
    )

    output = io.StringIO()
    writer = csv.writer(output)
    writer.writerow(
        [
            "Event ID",
            "Date",
            "Time",
            "Distance (cm)",
            "Threat Level",
            "Alarm Active",
            "Sensor Valid",
            "Event Source",
            "Camera State",
            "HW Event Count",
            "Note",
        ]
    )
    for ev in result["events"]:
        writer.writerow(
            [
                ev.id,
                ev.date,
                ev.time,
                ev.distance_cm if ev.distance_cm is not None else "INVALID",
                ev.threat_level.value,
                "YES" if ev.alarm_active else "NO",
                "YES" if ev.sensor_valid else "NO",
                ev.source.value,
                ev.camera_state.value,
                ev.event_count_hw if ev.event_count_hw is not None else "",
                ev.note or "",
            ]
        )

    output.seek(0)
    filename = f"chimera_x_hw_events_{hub.mode.value.lower()}.csv"
    return StreamingResponse(
        iter([output.getvalue()]),
        media_type="text/csv",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )


@router.get("/analytics")
async def get_analytics(
    request: Request,
    history_limit: int = Query(default=120, ge=10, le=500),
) -> dict:
    hub = _hub(request)
    return hub.db.get_analytics(mode=hub.mode.value, history_limit=history_limit)


@router.get("/diagnostics")
async def get_diagnostics(request: Request) -> dict:
    return _hub(request).get_diagnostics()


@router.get("/settings")
async def get_settings(request: Request) -> dict:
    return _hub(request).settings.model_dump(mode="json")


@router.put("/settings")
async def update_settings(payload: SystemSettings, request: Request) -> dict:
    hub = _hub(request)
    saved = hub.update_settings(payload)
    await hub.broadcast({"type": "settings_updated", "status": hub.get_status_snapshot()})
    return saved.model_dump(mode="json")


# -------------------- Camera Endpoints --------------------


@router.get("/camera/status")
async def camera_status(request: Request) -> dict:
    return _hub(request).camera.get_status()


@router.post("/camera/config")
async def update_camera_config(payload: CameraConfigRequest, request: Request) -> dict:
    hub = _hub(request)
    current = hub.settings.camera.model_copy(
        update={k: v for k, v in payload.model_dump().items() if v is not None}
    )
    if payload.base_url is not None:
        if payload.stream_url is None:
            current.stream_url = ""
        if payload.capture_url is None:
            current.capture_url = ""
        if payload.status_url is None:
            current.status_url = ""

    hub.camera.update_settings(current)
    hub.settings.camera = hub.camera.settings
    hub.db.save_settings(hub.settings)
    await hub.broadcast({"type": "camera_updated", "status": hub.get_status_snapshot()})
    return hub.camera.get_status()


@router.post("/camera/probe")
async def probe_camera(request: Request) -> dict:
    hub = _hub(request)
    result = await hub.camera.probe()
    await hub.broadcast({"type": "camera_updated", "status": hub.get_status_snapshot()})
    return result


@router.post("/camera/client-state")
async def report_camera_client_state(
    payload: CameraClientStatePayload, request: Request
) -> dict:
    hub = _hub(request)
    result = hub.camera.report_client_stream_state(payload.state, payload.error)
    await hub.broadcast({"type": "camera_updated", "status": hub.get_status_snapshot()})
    return result


# -------------------- Serial Bridge Endpoints --------------------


@router.get("/serial/ports")
async def list_serial_ports(request: Request) -> dict:
    return {
        "ports": _hub(request).serial.list_ports(),
        "status": _hub(request).serial.get_status(),
    }


@router.post("/serial/connect")
async def connect_serial(payload: SerialConnectRequest, request: Request) -> dict:
    hub = _hub(request)
    result = hub.serial.connect(port=payload.port, baud_rate=payload.baud_rate)
    await hub.broadcast({"type": "serial_updated", "status": hub.get_status_snapshot()})
    return result


@router.post("/serial/disconnect")
async def disconnect_serial(request: Request) -> dict:
    hub = _hub(request)
    result = hub.serial.disconnect()
    await hub.broadcast({"type": "serial_updated", "status": hub.get_status_snapshot()})
    return result


@router.post("/serial/simulate/frame")
async def simulate_serial_frame(
    payload: SerialSimulateFrameRequest, request: Request
) -> dict:
    hub = _hub(request)
    packet, error = hub.serial.process_raw_frame(
        payload.frame, source=EventSource.SIMULATED_SERIAL
    )
    if error or packet is None:
        return {"accepted": False, "error": error, "serial": hub.serial.get_status()}
    return {
        "accepted": True,
        "packet": packet.model_dump(mode="json"),
        "serial": hub.serial.get_status(),
    }


@router.post("/serial/simulate/preset")
async def simulate_serial_preset(
    payload: SerialSimulatePresetRequest, request: Request
) -> dict:
    hub = _hub(request)
    evt_num = hub.serial.frames_received + 1

    if payload.scenario == "MALFORMED":
        raw = "CORRUPT_UART_#$$!_TRUNCATED"
    elif payload.scenario == "SENSOR_ERROR":
        if payload.format == "csv":
            raw = f"CX,ERR,E,0,{evt_num},0"
        elif payload.format == "kv":
            raw = f"DIST:ERR,STATE:SENSOR_ERROR,ALARM:0,EVT:{evt_num},VALID:0"
        else:
            raw = f'{{"device":"MC8051","distance_cm":null,"state":"SENSOR_ERROR","alarm":0,"event_count":{evt_num},"sensor_valid":false}}'
    else:
        defaults = {
            "SAFE": round(random.uniform(115, 220), 1),
            "WARNING": round(random.uniform(38, 94), 1),
            "DANGER": round(random.uniform(8, 26), 1),
        }
        dist = payload.distance_cm if payload.distance_cm is not None else defaults[payload.scenario]
        alarm = 1 if payload.scenario == "DANGER" else 0
        short_code = payload.scenario[0]
        if payload.format == "csv":
            raw = f"CX,{dist},{short_code},{alarm},{evt_num},1"
        elif payload.format == "kv":
            raw = f"DIST:{dist},STATE:{payload.scenario},ALARM:{alarm},EVT:{evt_num},VALID:1"
        else:
            raw = (
                f'{{"device":"MC8051","distance_cm":{dist},'
                f'"state":"{payload.scenario}","alarm":{alarm},'
                f'"event_count":{evt_num},"sensor_valid":true}}'
            )

    packet, error = hub.serial.process_raw_frame(
        raw, source=EventSource.SIMULATED_SERIAL
    )
    return {
        "raw_frame": raw,
        "accepted": packet is not None,
        "error": error,
        "packet": packet.model_dump(mode="json") if packet else None,
        "serial": hub.serial.get_status(),
    }


# -------------------- Identity Registry Endpoints --------------------


@router.get("/identities")
async def list_identities(request: Request) -> dict:
    hub = _hub(request)
    return {
        "identities": hub.db.list_identities(),
        "active_gallery_embeddings": len(hub.recognition._gallery_cache),
        "model": hub.face_engine.get_model_info(),
    }


@router.post("/identities")
async def create_identity(payload: IdentityCreateRequest, request: Request) -> dict:
    hub = _hub(request)
    status = IdentityStatus.ACTIVE if payload.consent_confirmed else IdentityStatus.DISABLED
    ident = hub.db.create_identity(
        display_name=payload.display_name,
        short_code=payload.short_code,
        status=status,
        consent_confirmed=payload.consent_confirmed,
        notes=payload.notes,
    )
    hub.recognition.reload_gallery()
    await hub.broadcast({"type": "identities_updated", "status": hub.get_status_snapshot()})
    return ident


@router.patch("/identities/{identity_id}")
async def update_identity(
    identity_id: int, payload: IdentityUpdateRequest, request: Request
) -> dict:
    hub = _hub(request)
    existing = hub.db.get_identity(identity_id)
    if not existing:
        raise HTTPException(status_code=404, detail="Identity not found.")

    # Never allow activating without consent confirmed
    new_consent = (
        payload.consent_confirmed
        if payload.consent_confirmed is not None
        else existing["consent_confirmed"]
    )
    new_status = payload.status
    if new_status == IdentityStatus.ACTIVE and not new_consent:
        raise HTTPException(
            status_code=400,
            detail="Consent confirmation is required before activating an identity.",
        )

    updated = hub.db.update_identity(
        identity_id=identity_id,
        display_name=payload.display_name,
        short_code=payload.short_code,
        status=new_status,
        consent_confirmed=payload.consent_confirmed,
        notes=payload.notes,
    )
    hub.recognition.reload_gallery()
    await hub.broadcast({"type": "identities_updated", "status": hub.get_status_snapshot()})
    return updated or {}


@router.delete("/identities/{identity_id}")
async def delete_identity(identity_id: int, request: Request) -> dict:
    """Permanently delete identity, embeddings, and local reference photographs."""
    hub = _hub(request)
    existing = hub.db.get_identity(identity_id)
    if not existing:
        raise HTTPException(status_code=404, detail="Identity not found.")
    filenames = hub.db.delete_identity(identity_id)
    hub.recognition.remove_identity_files(filenames)
    hub.recognition.reload_gallery()
    await hub.broadcast({"type": "identities_updated", "status": hub.get_status_snapshot()})
    return {"deleted_identity_id": identity_id, "deleted_photos": len(filenames)}


@router.post("/identities/{identity_id}/photos")
async def upload_identity_photo(
    identity_id: int,
    request: Request,
    file: UploadFile = File(...),
) -> dict:
    """Upload a reference photograph, validate quality, extract 128-D SFace embedding, and store locally."""
    hub = _hub(request)
    if not hub.db.get_identity(identity_id):
        raise HTTPException(status_code=404, detail="Identity not found.")

    if not hub.face_engine.ready:
        raise HTTPException(
            status_code=503,
            detail=hub.face_engine.init_error or "Face recognition engine is not ready.",
        )

    ext = Path(file.filename or "photo.jpg").suffix.lower()
    if ext not in ALLOWED_IMAGE_EXTS:
        raise HTTPException(status_code=400, detail="Unsupported image format. Use JPG, PNG, or WebP.")

    raw_bytes = await file.read()
    if len(raw_bytes) > 15 * 1024 * 1024:
        raise HTTPException(status_code=400, detail="Image exceeds 15 MB limit.")

    face, err, _ = hub.face_engine.extract_single_enrollment_face(
        raw_bytes, hub.settings.face_recognition
    )
    if err or face is None or face.embedding is None:
        raise HTTPException(status_code=422, detail=err or "Could not extract usable face embedding.")

    filename = f"id_{identity_id}_{uuid.uuid4().hex[:8]}{ext}"
    dest = IDENTITIES_DIR / filename
    dest.write_bytes(raw_bytes)

    emb_record = hub.db.add_face_embedding(
        identity_id=identity_id,
        image_filename=filename,
        embedding_blob=hub.face_engine.embedding_to_bytes(face.embedding),
        det_confidence=face.det_confidence,
        blur_score=face.blur_score,
        quality_score=face.quality_score,
        face_width=face.bbox[2],
        face_height=face.bbox[3],
        quality_status="GOOD",
    )
    hub.recognition.reload_gallery()
    await hub.broadcast({"type": "identities_updated", "status": hub.get_status_snapshot()})
    return emb_record


@router.delete("/identities/{identity_id}/photos/{embedding_id}")
async def delete_identity_photo(
    identity_id: int, embedding_id: int, request: Request
) -> dict:
    hub = _hub(request)
    filename = hub.db.delete_embedding(identity_id, embedding_id)
    if not filename:
        raise HTTPException(status_code=404, detail="Reference photo not found.")
    hub.recognition.remove_identity_files([filename])
    hub.recognition.reload_gallery()
    await hub.broadcast({"type": "identities_updated", "status": hub.get_status_snapshot()})
    return {"deleted_embedding_id": embedding_id}


@router.get("/identities/{identity_id}/photos/{filename}")
async def serve_identity_photo(identity_id: int, filename: str) -> FileResponse:
    safe_name = Path(filename).name
    path = (IDENTITIES_DIR / safe_name).resolve()
    if path.parent != IDENTITIES_DIR.resolve() or not path.exists():
        raise HTTPException(status_code=404, detail="Photo not found.")
    if not safe_name.startswith(f"id_{identity_id}_"):
        raise HTTPException(status_code=403, detail="Forbidden.")
    return FileResponse(path)


# -------------------- Face Recognition Control & Test Routes --------------------


@router.get("/recognition/status")
async def recognition_status(request: Request) -> dict:
    return _hub(request).recognition.get_status()


@router.post("/recognition/start")
async def start_recognition(request: Request) -> dict:
    hub = _hub(request)
    res = hub.recognition.start()
    await hub.broadcast({"type": "recognition_update", "recognition": res, "status": hub.get_status_snapshot()})
    return res


@router.post("/recognition/stop")
async def stop_recognition(request: Request) -> dict:
    hub = _hub(request)
    res = hub.recognition.stop()
    await hub.broadcast({"type": "recognition_update", "recognition": res, "status": hub.get_status_snapshot()})
    return res


@router.get("/recognition/latest-frame")
async def get_latest_annotated_frame(request: Request) -> Response:
    hub = _hub(request)
    jpg = hub.recognition.latest_annotated_jpeg
    if not jpg:
        raise HTTPException(status_code=404, detail="No processed frame available yet.")
    return Response(content=jpg, media_type="image/jpeg", headers={"Cache-Control": "no-store"})


@router.post("/recognition/analyze-image")
async def analyze_uploaded_image(
    request: Request,
    file: UploadFile = File(...),
    log_event: bool = Query(default=True),
) -> dict:
    """Run real YuNet + SFace recognition on an uploaded test photo (tagged MANUAL_TEST)."""
    hub = _hub(request)
    if not hub.face_engine.ready:
        raise HTTPException(
            status_code=503,
            detail=hub.face_engine.init_error or "Face recognition engine not ready.",
        )
    raw = await file.read()
    if len(raw) > 15 * 1024 * 1024:
        raise HTTPException(status_code=400, detail="Image exceeds 15 MB limit.")

    if log_event:
        return hub.recognition._process_jpeg_bytes(
            raw, event_source=VisitorEventSource.MANUAL_TEST, camera_id="MANUAL-UPLOAD-TEST"
        )

    # Dry-run inspection without logging
    frame = hub.face_engine.decode_image(raw)
    if frame is None:
        raise HTTPException(status_code=400, detail="Invalid image file.")
    cfg = hub.settings.face_recognition
    faces = hub.face_engine.detect_and_embed(frame, cfg, for_enrollment=False)
    gallery = list(hub.recognition._gallery_cache)
    results = []
    for f in faces:
        if not f.quality_ok or f.embedding is None:
            results.append({"quality_ok": False, "reject_reason": f.reject_reason, "det_confidence": f.det_confidence})
        else:
            m = hub.face_engine.match_embedding(f.embedding, gallery, cfg)
            results.append(
                {
                    "quality_ok": True,
                    "matched": m.matched,
                    "ambiguous": m.ambiguous,
                    "display_name": m.display_name,
                    "status_label": m.status_label,
                    "similarity_score": m.similarity_score,
                    "det_confidence": f.det_confidence,
                    "blur_score": f.blur_score,
                }
            )
    return {"ok": True, "faces_detected": len(faces), "detections": results}


# -------------------- People Activity Log (Visitor Events) Routes --------------------


@router.get("/visitors")
async def list_visitors(
    request: Request,
    category: Optional[str] = Query(default="ALL"),
    review_status: Optional[str] = Query(default="ALL"),
    event_source: Optional[str] = Query(default="ALL"),
    date: Optional[str] = Query(default=None),
    search: Optional[str] = Query(default=None),
    sort: str = Query(default="desc"),
    limit: int = Query(default=200, ge=1, le=1000),
    offset: int = Query(default=0, ge=0),
) -> dict:
    hub = _hub(request)
    res = hub.db.list_visitor_events(
        category=category,
        review_status=review_status,
        event_source=event_source,
        date_filter=date,
        search=search,
        sort=sort,
        limit=limit,
        offset=offset,
    )
    return {
        **res,
        "summary": hub.db.get_visitor_summary(include_demo=(hub.mode.value == "DEMO")),
    }


@router.get("/visitors/summary")
async def get_visitor_summary(request: Request) -> dict:
    hub = _hub(request)
    return hub.db.get_visitor_summary(include_demo=(hub.mode.value == "DEMO"))


@router.get("/visitors/export")
async def export_visitors_csv(
    request: Request,
    category: Optional[str] = Query(default="ALL"),
    review_status: Optional[str] = Query(default="ALL"),
    event_source: Optional[str] = Query(default="ALL"),
    date: Optional[str] = Query(default=None),
    search: Optional[str] = Query(default=None),
    sort: str = Query(default="desc"),
) -> StreamingResponse:
    hub = _hub(request)
    res = hub.db.list_visitor_events(
        category=category,
        review_status=review_status,
        event_source=event_source,
        date_filter=date,
        search=search,
        sort=sort,
        limit=5000,
        offset=0,
    )

    out = io.StringIO()
    writer = csv.writer(out)
    writer.writerow(
        [
            "Visit ID",
            "First Seen",
            "Last Seen",
            "Duration (s)",
            "Frames",
            "Camera ID",
            "Person Identity",
            "Category",
            "Status Label",
            "Cosine Similarity (not prob.)",
            "Detection Confidence",
            "Quality Score",
            "Review Status",
            "Event Source",
            "Snapshot File",
            "Note",
        ]
    )
    for ev in res["events"]:
        writer.writerow(
            [
                ev["id"],
                ev["first_seen"],
                ev["last_seen"],
                ev["duration_seconds"],
                ev["frame_count"],
                ev["camera_id"],
                ev["person_name"],
                ev["category"],
                ev["status_label"],
                ev["similarity_score"] if ev["similarity_score"] is not None else "",
                ev["det_confidence"] if ev["det_confidence"] is not None else "",
                ev["quality_score"] if ev["quality_score"] is not None else "",
                ev["review_status"],
                ev["event_source"],
                ev["snapshot_filename"] or "",
                ev["note"] or "",
            ]
        )

    out.seek(0)
    return StreamingResponse(
        iter([out.getvalue()]),
        media_type="text/csv",
        headers={"Content-Disposition": 'attachment; filename="chimera_x_people_activity_log.csv"'},
    )


@router.patch("/visitors/{visit_id}/review")
async def review_visitor(
    visit_id: int, payload: VisitorReviewRequest, request: Request
) -> dict:
    hub = _hub(request)
    updated = hub.db.review_visitor_event(visit_id, payload.review_status, payload.note)
    if not updated:
        raise HTTPException(status_code=404, detail="Visitor event not found.")
    await hub.broadcast(
        {
            "type": "visitor_event_updated",
            "event": updated,
            "visitor_summary": hub.db.get_visitor_summary(include_demo=(hub.mode.value == "DEMO")),
        }
    )
    return updated


@router.delete("/visitors/{visit_id}")
async def delete_visitor(visit_id: int, request: Request) -> dict:
    hub = _hub(request)
    existing = hub.db.get_visitor_event(visit_id)
    if not existing:
        raise HTTPException(status_code=404, detail="Visitor event not found.")
    snap = hub.db.delete_visitor_event(visit_id)
    if snap:
        hub.recognition.remove_snapshot_files([snap])
    hub.recognition.reset_visit_tracker()
    await hub.broadcast(
        {
            "type": "visitor_event_deleted",
            "deleted_id": visit_id,
            "visitor_summary": hub.db.get_visitor_summary(include_demo=(hub.mode.value == "DEMO")),
        }
    )
    return {"deleted_id": visit_id}


@router.delete("/visitors")
async def clear_visitors(
    request: Request,
    event_source: Optional[str] = Query(default=None),
) -> dict:
    hub = _hub(request)
    snaps = hub.db.clear_visitor_events(event_source=event_source)
    hub.recognition.remove_snapshot_files(snaps)
    hub.recognition.reset_visit_tracker()
    await hub.broadcast(
        {
            "type": "visitor_events_cleared",
            "visitor_summary": hub.db.get_visitor_summary(include_demo=(hub.mode.value == "DEMO")),
        }
    )
    return {"deleted_snapshots": len(snaps)}


@router.get("/visitors/snapshots/{filename}")
async def serve_visitor_snapshot(filename: str) -> FileResponse:
    safe_name = Path(filename).name
    path = (SNAPSHOTS_DIR / safe_name).resolve()
    if path.parent != SNAPSHOTS_DIR.resolve() or not path.exists():
        raise HTTPException(status_code=404, detail="Snapshot not found.")
    return FileResponse(path)
