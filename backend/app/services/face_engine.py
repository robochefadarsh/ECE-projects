"""Local CPU face detection, quality validation, and embedding engine.

Uses OpenCV Zoo YuNet (face_detection_yunet_2023mar.onnx) +
SFace (face_recognition_sface_2021dec.onnx) via cv2.FaceDetectorYN /
cv2.FaceRecognizerSF.

Privacy guarantees:
- Runs 100% locally on CPU (zero cloud APIs, zero external uploads).
- Extracts ONLY 128-D geometric/appearance embeddings for consented identity matching.
- Never infers age, gender, race, ethnicity, emotion, or personality.
"""

from __future__ import annotations

import logging
import threading
from dataclasses import dataclass
from pathlib import Path
from typing import Any, Optional

import numpy as np

from app.models.schemas import FaceRecognitionSettings

logger = logging.getLogger("chimera_x.face_engine")

try:
    import cv2  # type: ignore

    CV2_AVAILABLE = True
except ImportError:
    cv2 = None  # type: ignore
    CV2_AVAILABLE = False

MODELS_DIR = Path(__file__).resolve().parent.parent.parent / "models"
YUNET_PATH = MODELS_DIR / "face_detection_yunet_2023mar.onnx"
SFACE_PATH = MODELS_DIR / "face_recognition_sface_2021dec.onnx"


@dataclass
class DetectedFace:
    bbox: tuple[int, int, int, int]  # (x, y, w, h)
    det_confidence: float
    blur_score: float
    quality_score: float
    quality_ok: bool
    reject_reason: Optional[str]
    embedding: Optional[np.ndarray]  # L2-normalized float32 (128,)


@dataclass
class GalleryEntry:
    identity_id: int
    display_name: str
    short_code: Optional[str]
    embedding: np.ndarray  # float32 (128,)


@dataclass
class MatchResult:
    matched: bool
    ambiguous: bool
    identity_id: Optional[int]
    display_name: str
    short_code: Optional[str]
    similarity_score: Optional[float]  # cosine similarity (NOT calibrated probability)
    second_best_score: Optional[float]
    status_label: str
    reason: Optional[str]


class FaceEngine:
    """Thread-safe local YuNet + SFace recognition engine."""

    def __init__(
        self,
        yunet_path: Path = YUNET_PATH,
        sface_path: Path = SFACE_PATH,
    ) -> None:
        self.yunet_path = yunet_path
        self.sface_path = sface_path
        self._lock = threading.Lock()
        self._detector: Any = None
        self._recognizer: Any = None
        self.ready: bool = False
        self.init_error: Optional[str] = None
        self._load_models()

    def _load_models(self) -> None:
        if not CV2_AVAILABLE:
            self.init_error = "opencv-python is not installed. Run: pip install opencv-python"
            return
        if not self.yunet_path.exists() or self.yunet_path.stat().st_size < 10_000:
            self.init_error = f"YuNet model missing or incomplete at {self.yunet_path}"
            return
        if not self.sface_path.exists() or self.sface_path.stat().st_size < 1_000_000:
            self.init_error = f"SFace model missing or incomplete at {self.sface_path}"
            return
        try:
            self._detector = cv2.FaceDetectorYN.create(
                model=str(self.yunet_path),
                config="",
                input_size=(320, 320),
                score_threshold=0.5,
                nms_threshold=0.3,
                top_k=5000,
            )
            self._recognizer = cv2.FaceRecognizerSF.create(
                model=str(self.sface_path),
                config="",
            )
            self.ready = True
            self.init_error = None
            logger.info("Loaded local YuNet + SFace ONNX models successfully.")
        except Exception as exc:
            self.ready = False
            self.init_error = f"Failed to initialize YuNet/SFace models: {exc}"
            logger.error(self.init_error)

    def get_model_info(self) -> dict[str, Any]:
        return {
            "opencv_available": CV2_AVAILABLE,
            "ready": self.ready,
            "detector_model": self.yunet_path.name,
            "detector_present": self.yunet_path.exists(),
            "recognizer_model": self.sface_path.name,
            "recognizer_present": self.sface_path.exists(),
            "embedding_dim": 128,
            "metric": "cosine_similarity",
            "local_only": True,
            "error": self.init_error,
        }

    def decode_image(self, image_bytes: bytes) -> Optional[np.ndarray]:
        if not CV2_AVAILABLE or not image_bytes:
            return None
        arr = np.frombuffer(image_bytes, dtype=np.uint8)
        frame = cv2.imdecode(arr, cv2.IMREAD_COLOR)
        return frame

    def encode_jpeg(self, frame: np.ndarray, quality: int = 85) -> bytes:
        ok, buf = cv2.imencode(".jpg", frame, [int(cv2.IMWRITE_JPEG_QUALITY), quality])
        if not ok:
            return b""
        return buf.tobytes()

    def _compute_blur_variance(self, face_crop: np.ndarray) -> float:
        if face_crop.size == 0:
            return 0.0
        gray = cv2.cvtColor(face_crop, cv2.COLOR_BGR2GRAY)
        return float(cv2.Laplacian(gray, cv2.CV_64F).var())

    def _assess_quality(
        self,
        frame: np.ndarray,
        row: np.ndarray,
        cfg: FaceRecognitionSettings,
        for_enrollment: bool = False,
    ) -> tuple[bool, Optional[str], float, float, tuple[int, int, int, int]]:
        h_img, w_img = frame.shape[:2]
        x, y, w, h = int(round(row[0])), int(round(row[1])), int(round(row[2])), int(round(row[3]))
        det_conf = float(row[14])

        # Clamp crop box to frame bounds
        x1 = max(0, x)
        y1 = max(0, y)
        x2 = min(w_img, x + w)
        y2 = min(h_img, y + h)
        crop_w = max(0, x2 - x1)
        crop_h = max(0, y2 - y1)

        # Partial obstruction / heavily clipped border check
        if w <= 0 or h <= 0 or (crop_w * crop_h) < 0.72 * (w * h):
            return False, "partially_out_of_frame", 0.0, 0.0, (x1, y1, crop_w, crop_h)

        # Confidence check
        min_conf = max(0.75, cfg.min_det_confidence) if for_enrollment else cfg.min_det_confidence
        if det_conf < min_conf:
            return False, "low_detection_confidence", 0.0, 0.0, (x1, y1, crop_w, crop_h)

        # Face size check
        min_sz = max(56, cfg.min_face_size_px) if for_enrollment else cfg.min_face_size_px
        if min(crop_w, crop_h) < min_sz:
            return False, "face_too_small", 0.0, 0.0, (x1, y1, crop_w, crop_h)

        # Landmark spread sanity check (rough check for severe occlusion/profile)
        le_x, le_y = float(row[4]), float(row[5])
        re_x, re_y = float(row[6]), float(row[7])
        eye_dist = float(np.hypot(re_x - le_x, re_y - le_y))
        if eye_dist < 0.14 * w:
            return False, "extreme_pose_or_occlusion", 0.0, 0.0, (x1, y1, crop_w, crop_h)

        # Sharpness / blur check (Laplacian variance)
        crop = frame[y1:y2, x1:x2]
        blur_var = self._compute_blur_variance(crop)
        min_blur = cfg.min_blur_variance * 0.7 if for_enrollment else cfg.min_blur_variance
        if blur_var < min_blur:
            return False, "image_too_blurry", blur_var, 0.15, (x1, y1, crop_w, crop_h)

        # Composite quality score in [0, 1] (for display/sorting only, not probability)
        size_factor = min(1.0, min(crop_w, crop_h) / 140.0)
        blur_factor = min(1.0, blur_var / 180.0)
        quality_score = round(0.45 * det_conf + 0.30 * blur_factor + 0.25 * size_factor, 3)

        return True, None, round(blur_var, 1), quality_score, (x1, y1, crop_w, crop_h)

    def detect_and_embed(
        self,
        frame: np.ndarray,
        cfg: FaceRecognitionSettings,
        for_enrollment: bool = False,
        max_dim: int = 960,
    ) -> list[DetectedFace]:
        """Detect faces in BGR frame, validate quality, and extract 128-D SFace embeddings."""
        if not self.ready or frame is None or frame.size == 0:
            return []

        # Downscale huge smartphone portrait photos while preserving coordinate scaling
        h_orig, w_orig = frame.shape[:2]
        scale = 1.0
        proc = frame
        if max(h_orig, w_orig) > max_dim:
            scale = max_dim / float(max(h_orig, w_orig))
            proc = cv2.resize(
                frame,
                (int(round(w_orig * scale)), int(round(h_orig * scale))),
                interpolation=cv2.INTER_AREA,
            )

        h_p, w_p = proc.shape[:2]
        with self._lock:
            self._detector.setInputSize((w_p, h_p))
            _, raw_faces = self._detector.detect(proc)

            if raw_faces is None or len(raw_faces) == 0:
                return []

            results: list[DetectedFace] = []
            for row in raw_faces:
                quality_ok, reject_reason, blur_score, q_score, bbox_p = self._assess_quality(
                    proc, row, cfg, for_enrollment=for_enrollment
                )
                det_conf = round(float(row[14]), 3)

                emb: Optional[np.ndarray] = None
                if quality_ok:
                    aligned = self._recognizer.alignCrop(proc, row)
                    feat = self._recognizer.feature(aligned)
                    vec = feat.flatten().astype(np.float32)
                    norm = float(np.linalg.norm(vec))
                    if norm > 1e-8:
                        emb = vec / norm
                    else:
                        quality_ok = False
                        reject_reason = "empty_embedding"

                # Map bbox back to original frame coordinates
                bx = int(round(bbox_p[0] / scale))
                by = int(round(bbox_p[1] / scale))
                bw = int(round(bbox_p[2] / scale))
                bh = int(round(bbox_p[3] / scale))

                results.append(
                    DetectedFace(
                        bbox=(bx, by, bw, bh),
                        det_confidence=det_conf,
                        blur_score=blur_score,
                        quality_score=q_score,
                        quality_ok=quality_ok,
                        reject_reason=reject_reason,
                        embedding=emb,
                    )
                )

            return results

    def extract_single_enrollment_face(
        self,
        image_bytes: bytes,
        cfg: FaceRecognitionSettings,
    ) -> tuple[Optional[DetectedFace], Optional[str], Optional[np.ndarray]]:
        """Decode photo and return the single clearest valid face for enrollment."""
        frame = self.decode_image(image_bytes)
        if frame is None:
            return None, "Could not decode image file (use JPG, PNG, or WebP).", None

        faces = self.detect_and_embed(frame, cfg, for_enrollment=True, max_dim=960)
        if not faces:
            return None, "No face detected in the uploaded image.", frame

        valid = [f for f in faces if f.quality_ok and f.embedding is not None]
        if not valid:
            first_reason = faces[0].reject_reason or "low_quality"
            return None, f"Face rejected due to quality check ({first_reason}).", frame

        # Pick largest / highest quality face
        best = max(valid, key=lambda f: (f.bbox[2] * f.bbox[3]) * max(0.2, f.quality_score))
        return best, None, frame

    @staticmethod
    def cosine_similarity(a: np.ndarray, b: np.ndarray) -> float:
        na = float(np.linalg.norm(a))
        nb = float(np.linalg.norm(b))
        if na < 1e-8 or nb < 1e-8:
            return 0.0
        return float(np.dot(a, b) / (na * nb))

    def match_embedding(
        self,
        embedding: np.ndarray,
        gallery: list[GalleryEntry],
        cfg: FaceRecognitionSettings,
    ) -> MatchResult:
        """Compare 128-D embedding against all active enrolled references.

        Groups multiple embeddings per identity (takes max similarity per identity).
        Applies configurable threshold AND ambiguity margin guard.
        """
        if not gallery:
            return MatchResult(
                matched=False,
                ambiguous=False,
                identity_id=None,
                display_name="UNRECOGNISED",
                short_code=None,
                similarity_score=None,
                second_best_score=None,
                status_label="UNRECOGNISED — VERIFICATION REQUIRED",
                reason="no_active_identities_enrolled",
            )

        best_per_identity: dict[int, tuple[float, GalleryEntry]] = {}
        for entry in gallery:
            score = self.cosine_similarity(embedding, entry.embedding)
            prev = best_per_identity.get(entry.identity_id)
            if prev is None or score > prev[0]:
                best_per_identity[entry.identity_id] = (score, entry)

        ranked = sorted(best_per_identity.values(), key=lambda item: item[0], reverse=True)
        best_score, best_entry = ranked[0]
        second_score = ranked[1][0] if len(ranked) > 1 else None

        if best_score < cfg.similarity_threshold:
            return MatchResult(
                matched=False,
                ambiguous=False,
                identity_id=None,
                display_name="UNRECOGNISED",
                short_code=None,
                similarity_score=round(best_score, 3),
                second_best_score=round(second_score, 3) if second_score is not None else None,
                status_label="UNRECOGNISED — VERIFICATION REQUIRED",
                reason="below_similarity_threshold",
            )

        if second_score is not None and (best_score - second_score) < cfg.ambiguity_margin:
            return MatchResult(
                matched=False,
                ambiguous=True,
                identity_id=None,
                display_name="UNRECOGNISED",
                short_code=None,
                similarity_score=round(best_score, 3),
                second_best_score=round(second_score, 3),
                status_label="UNRECOGNISED — VERIFICATION REQUIRED",
                reason="ambiguous_close_match",
            )

        return MatchResult(
            matched=True,
            ambiguous=False,
            identity_id=best_entry.identity_id,
            display_name=best_entry.display_name,
            short_code=best_entry.short_code,
            similarity_score=round(best_score, 3),
            second_best_score=round(second_score, 3) if second_score is not None else None,
            status_label="AUTHORISED",
            reason=None,
        )

    @staticmethod
    def embedding_to_bytes(emb: np.ndarray) -> bytes:
        return emb.astype(np.float32).tobytes()

    @staticmethod
    def bytes_to_embedding(blob: bytes) -> np.ndarray:
        return np.frombuffer(blob, dtype=np.float32).copy()

    def draw_annotations(
        self,
        frame: np.ndarray,
        detections: list[tuple[DetectedFace, Optional[MatchResult]]],
    ) -> np.ndarray:
        """Return a copy of frame with minimal SOC-style bounding box overlay."""
        out = frame.copy()
        for face, match in detections:
            x, y, w, h = face.bbox
            if not face.quality_ok:
                color = (0, 140, 255)  # orange-ish BGR
                label = f"LOW QUALITY ({face.reject_reason})"
            elif match and match.matched:
                color = (129, 185, 16)  # emerald BGR
                sim = f"{match.similarity_score:.2f}" if match.similarity_score is not None else ""
                label = f"{match.display_name} [sim {sim}]"
            else:
                color = (11, 158, 245)  # amber BGR
                label = "UNRECOGNISED — VERIFY"
            cv2.rectangle(out, (x, y), (x + w, y + h), color, 2)
            text_y = max(18, y - 8)
            cv2.putText(
                out,
                label,
                (x, text_y),
                cv2.FONT_HERSHEY_SIMPLEX,
                0.52,
                color,
                2,
                cv2.LINE_AA,
            )
        return out
