import os
from pydantic_settings import BaseSettings
from typing import Optional

ENV_PATH = os.path.join(os.path.dirname(__file__), ".env")

class Settings(BaseSettings):
    AI_WORKER_PORT: int = 8000
    AI_WORKER_HOST: str = "0.0.0.0"
    AI_SERVICE_API_KEY: Optional[str] = None
    
    FACE_MODEL_NAME: str = "buffalo_l"
    FACE_DETECTION_CONFIDENCE: float = 0.60
    FACE_MATCH_THRESHOLD: float = 0.58
    PPE_MODEL_PATH: str = "models/ppe_yolov8n.pt"
    PPE_CONFIDENCE_THRESHOLD: float = 0.50
    USE_GPU: bool = False
    
    BACKEND_URL: str = "http://localhost:5000/api"
    
    # Supabase Cloud Storage
    SUPABASE_URL: Optional[str] = None
    SUPABASE_SERVICE_ROLE_KEY: Optional[str] = None
    SUPABASE_VIOLATIONS_BUCKET: str = "violation-snapshots"
    
    # Violation Engine
    VIOLATION_COOLDOWN_SECONDS: float = 15.0
    
    class Config:
        env_file = (ENV_PATH, ".env")
        extra = "ignore"

settings = Settings()
