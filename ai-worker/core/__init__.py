"""Core AI vision, tracking, biometric, and compliance modules."""

__all__ = ["FaceEmbeddingEngine", "face_engine"]


def __getattr__(name: str):
    if name in ("FaceEmbeddingEngine", "face_engine"):
        from .face_recognizer import FaceEmbeddingEngine, face_engine
        return FaceEmbeddingEngine if name == "FaceEmbeddingEngine" else face_engine
    raise AttributeError(f"module {__name__!r} has no attribute {name!r}")
