from fastapi import APIRouter, HTTPException, Header
from pydantic import BaseModel, ConfigDict, Field
from typing import List, Optional
import requests
from core.face_recognizer import face_engine
from utils.logger import logger
from config import settings

router = APIRouter(prefix="/api/v1/face", tags=["Biometric Enrollment"])

class FaceEmbedRequest(BaseModel):
    employee_id: str = Field(..., description="UUID of the employee being enrolled")
    image_url: Optional[str] = Field(None, description="Public / signed URL of the face portrait")
    image_base64: Optional[str] = Field(None, description="Optional raw base64 data uri of image")

class FaceEmbedResponse(BaseModel):
    model_config = ConfigDict(populate_by_name=True)

    success: bool
    faceDetected: bool = Field(..., serialization_alias="faceDetected")
    confidence: Optional[float] = 0.0
    embedding: Optional[List[float]] = None
    message: str

@router.post("/embed", response_model=FaceEmbedResponse)
async def generate_face_embedding(
    payload: FaceEmbedRequest,
    x_api_key: Optional[str] = Header(None, alias="X-API-Key")
):
    """
    Extracts 512-dimensional facial embedding vector from employee portrait photo using ArcFace.
    Called by backend during Employee Registration / Biometric Enrollment.
    """
    if settings.AI_SERVICE_API_KEY and x_api_key != settings.AI_SERVICE_API_KEY:
        raise HTTPException(status_code=401, detail="Invalid or missing X-API-Key")

    logger.info(f"Processing face embedding request for employee_id: {payload.employee_id}")

    if not payload.image_url and not payload.image_base64:
        raise HTTPException(
            status_code=400,
            detail="Either 'image_url' or 'image_base64' must be provided"
        )

    try:
        # 1. Load image
        if payload.image_url:
            img_bgr = face_engine.load_image_from_url(payload.image_url)
        elif payload.image_base64:
            import base64
            encoded_data = payload.image_base64.split(",")[-1]
            raw_bytes = base64.b64decode(encoded_data)
            img_bgr = face_engine.load_image_from_bytes(raw_bytes)

        # 2. Extract 512-d ArcFace embedding
        result = face_engine.extract_embedding(img_bgr)

        if not result["face_detected"]:
            return FaceEmbedResponse(
                success=False,
                faceDetected=False,
                confidence=result["confidence"],
                embedding=None,
                message=result["message"]
            )

        return FaceEmbedResponse(
            success=True,
            faceDetected=True,
            confidence=result["confidence"],
            embedding=result["embedding"],
            message=result["message"]
        )

    except requests.exceptions.RequestException as req_err:
        logger.error(f"Failed to fetch image from URL: {req_err}")
        raise HTTPException(status_code=422, detail=f"Could not retrieve image: {str(req_err)}")
    except Exception as e:
        logger.error(f"Face embedding extraction error: {str(e)}")
        raise HTTPException(status_code=500, detail=f"Internal face processing error: {str(e)}")

@router.post("/sync")
def sync_face_embeddings(
    x_api_key: Optional[str] = Header(None, alias="X-API-Key")
):
    """
    Manually triggers re-synchronization of all enrolled employee face embeddings from backend.
    """
    if settings.AI_SERVICE_API_KEY and x_api_key != settings.AI_SERVICE_API_KEY:
        raise HTTPException(status_code=401, detail="Invalid or missing X-API-Key")

    from core.employee_registry import biometric_registry
    count = biometric_registry.sync_from_backend()
    return {
        "success": True,
        "enrolled_workers_count": count,
        "message": f"Successfully synchronized {count} worker face embeddings into memory."
    }
