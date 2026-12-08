import os
import sys

if sys.platform == "win32":
    os.environ["OPENCV_VIDEOIO_PRIORITY_MSMF"] = "0"
os.environ.setdefault("YOLO_CONFIG_DIR", os.path.join(os.path.dirname(os.path.abspath(__file__)), ".ultralytics"))

from contextlib import asynccontextmanager
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from routes.face_routes import router as face_router
from routes.stream_routes import router as stream_router
from services.stream_manager import stream_manager
from core.employee_registry import biometric_registry
from utils.logger import logger
from config import settings

@asynccontextmanager
async def lifespan(app: FastAPI):
    logger.info("=" * 60)
    logger.info("SafeGuard AI Worker is initializing...")
    logger.info(f"Host: {settings.AI_WORKER_HOST}:{settings.AI_WORKER_PORT}")
    logger.info(f"Biometric Model: {settings.FACE_MODEL_NAME}")
    logger.info("PPE Vision Engine & ByteTrack: Ready")
    # Synchronize enrolled face embeddings from database
    biometric_registry.sync_from_backend()
    logger.info(f"API Documentation available at: http://localhost:{settings.AI_WORKER_PORT}/docs")
    logger.info("Server is running and listening for requests (Press Ctrl+C to stop)")
    logger.info("=" * 60)
    yield
    logger.info("SafeGuard AI Worker is shutting down gracefully...")
    stream_manager.stop_all()

app = FastAPI(
    title="SafeGuard AI - PPE Compliance & Biometric Worker Service",
    description="Microservice for InsightFace ArcFace Biometrics & YOLOv8 PPE Compliance",
    version="1.0.0",
    lifespan=lifespan
)

# Enable CORS
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# Include Routers
app.include_router(face_router)
app.include_router(stream_router)

@app.get("/health", tags=["System"])
def health_check():
    return {
        "status": "healthy",
        "service": "safeguard-ai-worker",
        "face_model": settings.FACE_MODEL_NAME,
        "active_streams": len(stream_manager.active_processors),
        "gpu_enabled": settings.USE_GPU
    }




if __name__ == "__main__":
    import uvicorn

    uvicorn.run(
        app,
        host=settings.AI_WORKER_HOST,
        port=settings.AI_WORKER_PORT,
        reload=False
    )

    # Exclude virtual environment and binary model weights from hot-reload watcher
    reload_excludes = [
        venv_dir,
        win_venv_dir,
        models_dir,
        ".venv",
        ".venv-win",
        "venv",
        "models",
        "*.pt",
        "*.pyc",
        "__pycache__"
    ]

    uvicorn.run(
        "main:app",
        host=settings.AI_WORKER_HOST,
        port=settings.AI_WORKER_PORT,
        reload=True,
        reload_dirs=[ai_worker_dir],
        reload_excludes=reload_excludes
    )
