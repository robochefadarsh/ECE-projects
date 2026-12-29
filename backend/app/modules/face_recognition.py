"""Local Face Recognition module exporting the verified YuNet + SFace engine."""

from app.services.face_engine import (  # noqa: F401
    CV2_AVAILABLE,
    SFACE_PATH,
    YUNET_PATH,
    DetectedFace,
    FaceEngine,
    GalleryEntry,
    MatchResult,
)

__all__ = [
    "CV2_AVAILABLE",
    "YUNET_PATH",
    "SFACE_PATH",
    "DetectedFace",
    "FaceEngine",
    "GalleryEntry",
    "MatchResult",
]
