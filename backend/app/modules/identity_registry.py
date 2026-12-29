"""Authorised Identity Registry module (4-person local gallery).

Stages the four owner-supplied reference photographs as unnamed PENDING_NAME
slots until the owner enters real names and confirms consent.
Never invents names. Never uploads biometric images to any cloud service.
"""

from __future__ import annotations

import logging
import shutil
import uuid
from pathlib import Path
from typing import Any, Optional

from app.models.schemas import FaceRecognitionSettings
from app.modules import database as db_mod
from app.modules.database import VirtualDatabase
from app.modules.face_recognition import FaceEngine, GalleryEntry

logger = logging.getLogger("chimera_x.registry")


class IdentityRegistry:
    """Manages local authorised identities, multi-photo embeddings, and gallery cache."""

    def __init__(self, db: VirtualDatabase, engine: FaceEngine) -> None:
        self.db = db
        self.engine = engine
        self._gallery_cache: list[GalleryEntry] = []
        self.seed_four_pending_slots()
        self.reload_gallery()

    def seed_four_pending_slots(self) -> None:
        if self.db.list_identities():
            return
        if not self.engine.ready or not db_mod.PENDING_REFS_DIR.exists():
            return
        refs = sorted(db_mod.PENDING_REFS_DIR.glob("ref_slot_*.jpg"))[:4]
        cfg = FaceRecognitionSettings(similarity_threshold=0.44)
        for idx, ref_path in enumerate(refs, start=1):
            try:
                raw = ref_path.read_bytes()
                face, err, _ = self.engine.extract_single_enrollment_face(raw, cfg)
                ident = self.db.create_identity(
                    display_name=f"Person {idx} (Unnamed)",
                    short_code=f"AUTH-{idx:02d}",
                    status="PENDING_NAME",
                    consent_confirmed=False,
                    notes="Reference photo loaded. Enter real name, confirm consent, and activate.",
                )
                ident_id = ident["id"]
                if face is not None and face.embedding is not None:
                    fname = f"id_{ident_id}_{uuid.uuid4().hex[:8]}.jpg"
                    shutil.copyfile(ref_path, db_mod.IDENTITIES_DIR / fname)
                    self.db.add_embedding(
                        identity_id=ident_id,
                        image_filename=fname,
                        embedding_blob=self.engine.embedding_to_bytes(face.embedding),
                        det_confidence=face.det_confidence,
                        blur_score=face.blur_score,
                        quality_score=face.quality_score,
                        face_width=face.bbox[2],
                        face_height=face.bbox[3],
                    )
                    logger.info("Staged unnamed identity slot %d (quality=%.2f)", idx, face.quality_score)
                else:
                    logger.warning("Pending ref %s rejected: %s", ref_path.name, err)
            except Exception as exc:
                logger.warning("Failed staging slot %d: %s", idx, exc)

    def reload_gallery(self) -> int:
        rows = self.db.get_active_gallery_rows()
        self._gallery_cache = [
            GalleryEntry(
                identity_id=r["identity_id"],
                display_name=r["display_name"],
                short_code=r["short_code"],
                embedding=self.engine.bytes_to_embedding(r["embedding_blob"]),
            )
            for r in rows
        ]
        return len(self._gallery_cache)

    def get_gallery(self) -> list[GalleryEntry]:
        return list(self._gallery_cache)

    def enroll_photo(
        self,
        identity_id: int,
        raw_bytes: bytes,
        ext: str,
        cfg: FaceRecognitionSettings,
    ) -> tuple[Optional[dict[str, Any]], Optional[str]]:
        if not self.db.get_identity(identity_id):
            return None, "Identity not found."
        if not self.engine.ready:
            return None, self.engine.init_error or "Face engine not ready."
        face, err, _ = self.engine.extract_single_enrollment_face(raw_bytes, cfg)
        if err or face is None or face.embedding is None:
            return None, err or "No usable face found."
        fname = f"id_{identity_id}_{uuid.uuid4().hex[:8]}{ext}"
        (db_mod.IDENTITIES_DIR / fname).write_bytes(raw_bytes)
        rec = self.db.add_embedding(
            identity_id=identity_id,
            image_filename=fname,
            embedding_blob=self.engine.embedding_to_bytes(face.embedding),
            det_confidence=face.det_confidence,
            blur_score=face.blur_score,
            quality_score=face.quality_score,
            face_width=face.bbox[2],
            face_height=face.bbox[3],
        )
        self.reload_gallery()
        return rec, None

    def delete_identity_and_files(self, identity_id: int) -> int:
        files = self.db.delete_identity(identity_id)
        for name in files:
            p = (db_mod.IDENTITIES_DIR / Path(name).name).resolve()
            if p.parent == db_mod.IDENTITIES_DIR.resolve() and p.exists():
                try:
                    p.unlink()
                except Exception:
                    pass
        self.reload_gallery()
        return len(files)

    def delete_photo_and_file(self, identity_id: int, embedding_id: int) -> bool:
        fname = self.db.delete_embedding(identity_id, embedding_id)
        if not fname:
            return False
        p = (db_mod.IDENTITIES_DIR / Path(fname).name).resolve()
        if p.parent == db_mod.IDENTITIES_DIR.resolve() and p.exists():
            try:
                p.unlink()
            except Exception:
                pass
        self.reload_gallery()
        return True
