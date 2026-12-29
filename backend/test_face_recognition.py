"""Comprehensive real-engine tests for CHIMERA X Face Recognition & Visitor Logging.

Tests against the ACTUAL YuNet + SFace ONNX models and the 4 owner-supplied
reference photos in backend/data/pending_references/.
Uses an isolated temporary SQLite DB and temp media dirs so no fake rows leak
into the production database.
"""

from __future__ import annotations

import shutil
import sys
import tempfile
from pathlib import Path

import cv2
import numpy as np

BACKEND_DIR = Path(__file__).resolve().parent
sys.path.insert(0, str(BACKEND_DIR))

from app.database import db as db_mod
from app.database.db import DatabaseManager, PENDING_REFS_DIR
from app.models.schemas import (
    CameraSettings,
    FaceRecognitionSettings,
    IdentityStatus,
    ReviewStatus,
    VisitorEventSource,
)
from app.services.camera_manager import CameraManager
from app.services.face_engine import FaceEngine, GalleryEntry
from app.services import recognition_service as rec_mod
from app.services.recognition_service import RecognitionService


def main() -> None:
    engine = FaceEngine()
    info = engine.get_model_info()
    assert info["ready"], f"Models not ready: {info}"
    print(f"PASS: Loaded models ({info['detector_model']}, {info['recognizer_model']})")

    cfg = FaceRecognitionSettings()
    refs = sorted(PENDING_REFS_DIR.glob("ref_slot_*.jpg"))
    assert len(refs) == 4, f"Expected 4 pending owner reference photos, found {len(refs)}"

    # 1. Extract real embeddings for all 4 supplied photos
    extracted = []
    for p in refs:
        raw = p.read_bytes()
        face, err, frame = engine.extract_single_enrollment_face(raw, cfg)
        assert err is None and face is not None and face.embedding is not None, f"{p.name}: {err}"
        extracted.append((p, raw, face, frame))
        print(
            f"PASS: Extracted {p.name} | det={face.det_confidence:.3f} "
            f"| blur={face.blur_score:.1f} | size={face.bbox[2]}x{face.bbox[3]} | q={face.quality_score:.3f}"
        )

    # 2. Verify all 4 supplied people are pairwise distinct under SFace cosine similarity
    max_cross = -1.0
    for i in range(4):
        for j in range(i + 1, 4):
            sim = engine.cosine_similarity(extracted[i][2].embedding, extracted[j][2].embedding)
            max_cross = max(max_cross, sim)
            print(f"  Pairwise cos({refs[i].name}, {refs[j].name}) = {sim:.3f}")
            assert sim < cfg.similarity_threshold, (
                f"Cross-identity similarity {sim:.3f} exceeded threshold {cfg.similarity_threshold}!"
            )
    print(f"PASS: All 4 reference photos are distinct (max cross-similarity = {max_cross:.3f} < {cfg.similarity_threshold})")

    # 3. Low-quality rejection tests (blurred & tiny)
    sample_frame = extracted[0][3]
    blurred = cv2.GaussianBlur(sample_frame, (81, 81), 30)
    blur_faces = engine.detect_and_embed(blurred, cfg, for_enrollment=False)
    assert all(not f.quality_ok for f in blur_faces), "Severely blurred face should be rejected!"
    print(f"PASS: Blurred face rejected (detected={len(blur_faces)}, all rejected)")

    tiny = cv2.resize(sample_frame, (96, 160))
    tiny_faces = engine.detect_and_embed(tiny, cfg, for_enrollment=False)
    assert all(not f.quality_ok for f in tiny_faces), "Tiny face should be rejected!"
    print(f"PASS: Tiny face rejected (detected={len(tiny_faces)}, all rejected)")

    # 4. Ambiguity margin guard test (two identical embeddings from different IDs -> AMBIGUOUS!)
    ambig_gallery = [
        GalleryEntry(identity_id=101, display_name="Alpha", short_code="A", embedding=extracted[0][2].embedding),
        GalleryEntry(identity_id=102, display_name="Beta", short_code="B", embedding=extracted[0][2].embedding),
    ]
    ambig_res = engine.match_embedding(extracted[0][2].embedding, ambig_gallery, cfg)
    assert not ambig_res.matched and ambig_res.ambiguous, f"Expected ambiguous rejection, got {ambig_res}"
    print(f"PASS: Ambiguous close match rejected -> {ambig_res.status_label}")

    # 5. Isolated DB + RecognitionService full workflow (enroll 3, hold out 4th as unrecognised!)
    with tempfile.TemporaryDirectory() as td:
        tmp_db_path = Path(td) / "test_chimera.db"
        orig_id_dir, orig_snap_dir = rec_mod.IDENTITIES_DIR, rec_mod.SNAPSHOTS_DIR
        db_mod.IDENTITIES_DIR = Path(td) / "identities"
        db_mod.SNAPSHOTS_DIR = Path(td) / "snapshots"
        rec_mod.IDENTITIES_DIR = db_mod.IDENTITIES_DIR
        rec_mod.SNAPSHOTS_DIR = db_mod.SNAPSHOTS_DIR
        try:
            db = DatabaseManager(db_path=tmp_db_path)
            cam = CameraManager(CameraSettings())  # unconfigured -> disconnected
            emitted = []
            rec = RecognitionService(
                db=db,
                camera=cam,
                engine=engine,
                get_settings=lambda: cfg,
                on_event=lambda e: emitted.append(e),
            )

            # Camera-disconnection check
            start_res = rec.start()
            assert not start_res["running"] and start_res["engine_status"] == "DISCONNECTED"
            print("PASS: Camera-disconnection handled honestly (refused fake start)")

            # Register persons 1..3 as ACTIVE (with consent)
            created_ids = []
            for idx in range(3):
                ident = db.create_identity(
                    display_name=f"Test Subject {idx + 1}",
                    short_code=f"TS-{idx + 1}",
                    status=IdentityStatus.ACTIVE,
                    consent_confirmed=True,
                )
                created_ids.append(ident["id"])
                p, raw, face, _ = extracted[idx]
                fname = f"id_{ident['id']}_test.jpg"
                (db_mod.IDENTITIES_DIR / fname).write_bytes(raw)
                db.add_face_embedding(
                    identity_id=ident["id"],
                    image_filename=fname,
                    embedding_blob=engine.embedding_to_bytes(face.embedding),
                    det_confidence=face.det_confidence,
                    blur_score=face.blur_score,
                    quality_score=face.quality_score,
                    face_width=face.bbox[2],
                    face_height=face.bbox[3],
                )
            assert rec.reload_gallery() == 3

            # Match enrolled person 1 (twice within cooldown -> MUST deduplicate into 1 visit!)
            r1 = rec.process_frame(extracted[0][3], event_source=VisitorEventSource.MANUAL_TEST)
            assert r1["events"] and r1["events"][0]["category"] == "AUTHORISED"
            r2 = rec.process_frame(extracted[0][3], event_source=VisitorEventSource.MANUAL_TEST)
            assert r2["events"] and r2["events"][0]["id"] == r1["events"][0]["id"]
            assert r2["events"][0]["frame_count"] == 2
            print(f"PASS: Recognised enrolled identity & prevented duplicate event (frame_count=2, id={r2['events'][0]['id']})")

            # Unrecognised 4th person (not enrolled) -> UNRECOGNISED — VERIFICATION REQUIRED
            r3 = rec.process_frame(extracted[3][3], event_source=VisitorEventSource.MANUAL_TEST)
            assert r3["events"] and r3["events"][0]["category"] == "UNRECOGNISED"
            assert r3["events"][0]["status_label"] == "UNRECOGNISED — VERIFICATION REQUIRED"
            assert r3["events"][0]["review_status"] == "PENDING_REVIEW"
            unrec_id = r3["events"][0]["id"]
            print(f"PASS: Unrecognised face flagged -> {r3['events'][0]['status_label']}")

            # Review alert
            reviewed = db.review_visitor_event(unrec_id, ReviewStatus.REVIEWED, "Checked by operator")
            assert reviewed is not None and reviewed["review_status"] == "REVIEWED"
            print("PASS: Alert marked as REVIEWED")

            # Persistence across DB reconnect (simulated restart)
            db2 = DatabaseManager(db_path=tmp_db_path)
            visits = db2.list_visitor_events()
            assert visits["total"] == 2
            print(f"PASS: Visitor events persisted across DB restart (total={visits['total']})")

            # Delete identity + verify embeddings & files gone
            del_files = db2.delete_identity(created_ids[0])
            rec.remove_identity_files(del_files)
            assert len(del_files) == 1
            assert not (rec_mod.IDENTITIES_DIR / del_files[0]).exists()
            assert db2.get_identity(created_ids[0]) is None
            print("PASS: Identity deletion cascaded to SQLite embeddings and local photo file")
        finally:
            db_mod.IDENTITIES_DIR, db_mod.SNAPSHOTS_DIR = orig_id_dir, orig_snap_dir
            rec_mod.IDENTITIES_DIR, rec_mod.SNAPSHOTS_DIR = orig_id_dir, orig_snap_dir

    print("\nALL FACE RECOGNITION & VISITOR LOGGING TESTS PASSED!")


if __name__ == "__main__":
    main()
