import cv2
import time
import asyncio
import threading
import numpy as np
from fastapi import APIRouter, HTTPException, Header, Query, Request
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, Field
from typing import List, Optional, Dict, Any, Generator, AsyncGenerator
from services.stream_manager import stream_manager
from services.supabase_uploader import supabase_uploader
from services.backend_client import backend_client
from core.ppe_detector import ppe_detector
from core.rule_engine import rule_engine
from core.tracker import WorkerTrackerManager
from core.employee_registry import biometric_registry
from utils.visualizer import visualizer
from utils.logger import logger
from config import settings

router = APIRouter(prefix="/api/v1/stream", tags=["Live Camera Stream Monitoring"])

class StreamStartRequest(BaseModel):
    session_id: str = Field(..., description="Unique monitoring session UUID from backend")
    camera_id: str = Field(..., description="Camera UUID or hardware identifier")
    rtsp_url: str = Field(..., description="RTSP URL, webcam index ('0'), or video path")
    zone_id: Optional[str] = Field(None, description="Monitored zone UUID")
    required_ppe: Optional[List[str]] = Field(default_factory=list, description="Mandatory PPE checklist for this zone")
    frame_interval_seconds: Optional[float] = Field(0.5, description="Inference frequency (seconds per frame)")

class StreamStartResponse(BaseModel):
    success: bool
    message: str
    session_id: str

class StreamStopRequest(BaseModel):
    session_id: str = Field(..., description="Session UUID to stop")

class StreamStopResponse(BaseModel):
    success: bool
    message: str

@router.post("/start", response_model=StreamStartResponse)
async def start_stream(
    payload: StreamStartRequest,
    x_api_key: Optional[str] = Header(None, alias="X-API-Key")
):
    """
    Initializes a background AI detection thread for an RTSP camera or webcam.
    Called by backend when an admin starts a Monitoring Session.
    """
    if settings.AI_SERVICE_API_KEY and x_api_key != settings.AI_SERVICE_API_KEY:
        raise HTTPException(status_code=401, detail="Invalid or missing X-API-Key")

    logger.info(
        f"Starting monitoring stream for camera {payload.camera_id} "
        f"(Session: {payload.session_id}, Zone: {payload.zone_id})"
    )

    try:
        stream_manager.start_stream(
            session_id=payload.session_id,
            camera_id=payload.camera_id,
            rtsp_url=payload.rtsp_url,
            zone_id=payload.zone_id,
            required_ppe=payload.required_ppe,
            frame_interval_seconds=payload.frame_interval_seconds or 0.5
        )
        return StreamStartResponse(
            success=True,
            message=f"Stream monitoring successfully initialized for camera {payload.camera_id}",
            session_id=payload.session_id
        )
    except Exception as e:
        logger.error(f"Failed to start stream processor: {e}")
        raise HTTPException(status_code=500, detail=f"Failed to start camera stream: {str(e)}")

@router.post("/stop")
async def stop_stream(
    payload: StreamStopRequest,
    x_api_key: Optional[str] = Header(None, alias="X-API-Key")
):
    """
    Terminates the background AI capture loop for a given monitoring session.
    """
    if settings.AI_SERVICE_API_KEY and x_api_key != settings.AI_SERVICE_API_KEY:
        raise HTTPException(status_code=401, detail="Invalid or missing X-API-Key")

    logger.info(f"Received stop signal for session: {payload.session_id}")
    _stop_active_preview()

    if payload.session_id in ("all", "preview", "*"):
        stream_manager.stop_all()
        stopped = True
    else:
        stopped = stream_manager.stop_stream(payload.session_id)
        if not stopped and len(stream_manager.active_processors) > 0:
            stream_manager.stop_all()
            stopped = True

    return StreamStopResponse(
        success=True,
        message="Stream capture thread gracefully terminated and camera hardware released"
    )

@router.post("/stop-all")
async def stop_all_streams(
    x_api_key: Optional[str] = Header(None, alias="X-API-Key")
):
    """
    Globally terminates ALL running camera streams, preview captures, and hardware locks.
    """
    if settings.AI_SERVICE_API_KEY and x_api_key != settings.AI_SERVICE_API_KEY:
        raise HTTPException(status_code=401, detail="Invalid or missing X-API-Key")

    logger.info("Received global stop-all signal - terminating all camera threads")
    _stop_active_preview()
    stream_manager.stop_all()
    return {
        "success": True,
        "message": "All camera streams and hardware captures terminated"
    }

@router.get("/active")
async def list_active_streams():
    """Returns the list of all currently running camera streams and frame statistics."""
    return {
        "active_streams_count": len(stream_manager.active_processors),
        "streams": stream_manager.get_active_streams()
    }

@router.get("/live/{session_id}")
@router.get("/{session_id}/live")
async def get_live_mjpeg_stream(session_id: str):
    """
    Streams live AI-annotated video frames (with green/red bounding boxes, names, and tags)
    in standard MJPEG format for direct HTML <img> embedding in React/Vue/Web frontends.
    """
    generator = stream_manager.get_stream_generator(session_id)
    if not generator:
        raise HTTPException(
            status_code=404,
            detail=f"Monitoring session '{session_id}' is not active or has been stopped."
        )

    return StreamingResponse(
        generator,
        media_type="multipart/x-mixed-replace; boundary=frame"
    )

from core.threaded_capture import ThreadedCamera

_active_preview_camera: Optional[ThreadedCamera] = None
_preview_stop_event = threading.Event()

def _stop_active_preview():
    global _active_preview_camera
    _preview_stop_event.set()
    if _active_preview_camera is not None:
        try:
            _active_preview_camera.release()
        except Exception as e:
            logger.warning(f"Error releasing preview camera: {e}")
        _active_preview_camera = None
    logger.info("Active preview camera explicitly released.")

def _dispatch_preview_violation(frame: np.ndarray, person_data: Dict[str, Any], eval_result: Dict[str, Any]):
    """Renders evidence snapshot, uploads to Supabase Storage, and registers violation in DB."""
    try:
        annotated_frame = visualizer.annotate_frame(frame, [person_data])
        jpeg_bytes = visualizer.encode_to_jpeg(annotated_frame, quality=85)

        snapshot_url = supabase_uploader.upload_violation_snapshot(
            image_bytes=jpeg_bytes,
            session_id="live-preview",
            prefix="violation"
        )

        emp_id = person_data.get("employee_id")
        backend_client.report_detection_event(
            session_id="live-preview",
            employee_id=emp_id,
            detected_ppe_items=person_data.get("detected_ppe", []),
            missing_ppe_items=eval_result.get("missing_ppe", []),
            snapshot_url=snapshot_url,
            confidence=person_data.get("confidence", 0.90),
            identification_method="face" if emp_id else "unknown"
        )
    except Exception as err:
        logger.error(f"Failed to dispatch preview violation: {err}")


def _run_preview_inference(
    frame: np.ndarray,
    tracker_manager: WorkerTrackerManager,
    required_ppe: List[str],
    confidence_threshold: float,
) -> List[Dict[str, Any]]:
    detected_persons = ppe_detector.detect_and_associate(
        frame,
        confidence_threshold=confidence_threshold,
        track=True,
    )
    evaluated_list: List[Dict[str, Any]] = []

    biometric_registry.identify_faces_in_frame(frame, detected_persons, tracker_manager)

    for p in detected_persons:
        track_id = p["track_id"]
        worker_state = tracker_manager.get_or_create(track_id)

        if not worker_state.is_identified and worker_state.can_attempt_face_check() and p.get("head_crop") is not None:
            match = biometric_registry.identify_crop(p["head_crop"])
            if match:
                worker_state.set_identity(
                    employee_id=match["employee_id"],
                    employee_name=match["name"],
                    confidence=match["similarity"]
                )

        worker_state.add_gear_observation(p["detected_ppe"])
        smoothed = worker_state.get_smoothed_gear()

        eval_res = rule_engine.evaluate_compliance(
            worker_track=worker_state,
            detected_gear=smoothed,
            required_ppe=required_ppe,
            cooldown_seconds=settings.VIOLATION_COOLDOWN_SECONDS
        )

        p_annotated = {
            **p,
            "is_compliant": eval_res["is_compliant"],
            "missing_ppe": eval_res["missing_ppe"],
            "employee_id": worker_state.employee_id,
            "employee_name": worker_state.employee_name or (f"Worker #{track_id}" if track_id else "Worker")
        }
        evaluated_list.append(p_annotated)

        if eval_res.get("should_dispatch_alert"):
            frame_copy = frame.copy()
            person_copy = {k: v for k, v in p_annotated.items() if k != "head_crop"}
            eval_copy = dict(eval_res)
            threading.Thread(
                target=_dispatch_preview_violation,
                args=(frame_copy, person_copy, eval_copy),
                daemon=True,
            ).start()

    return evaluated_list


async def _generate_preview_mjpeg(
    request: Request,
    source_str: str,
    required_ppe: List[str],
    confidence_threshold: float,
) -> AsyncGenerator[bytes, None]:
    global _active_preview_camera
    _stop_active_preview()
    _preview_stop_event.clear()

    camera = ThreadedCamera(source_str)
    _active_preview_camera = camera
    if not camera.is_opened():
        return

    tracker_manager = WorkerTrackerManager()
    frame_count = 0
    cached_evaluated_list: List[Dict[str, Any]] = []
    
    try:
        while camera.is_opened():
            if _preview_stop_event.is_set() or await request.is_disconnected():
                logger.info("Preview stream stopped: client disconnected or stop event received.")
                break

            ret, frame = camera.read()
            if not ret or frame is None:
                await asyncio.sleep(0.01)
                continue

            frame_count += 1

            # Run AI inference off the asyncio event loop on every 2nd frame
            if frame_count % 2 == 1 or not cached_evaluated_list:
                if frame_count % 100 == 1:
                    tracker_manager.cleanup_stale_tracks()
                cached_evaluated_list = await asyncio.to_thread(
                    _run_preview_inference,
                    frame,
                    tracker_manager,
                    required_ppe,
                    confidence_threshold,
                )
            evaluated_list = cached_evaluated_list

            annotated_frame = visualizer.annotate_frame(frame, evaluated_list)
            jpeg_bytes = visualizer.encode_to_jpeg(annotated_frame, quality=60)

            yield (
                b'--frame\r\n'
                b'Content-Type: image/jpeg\r\n\r\n' + jpeg_bytes + b'\r\n'
            )
            await asyncio.sleep(0.02)  # ~30-40 FPS delivery
    finally:
        if camera:
            camera.release()
        if _active_preview_camera is camera:
            _active_preview_camera = None
        logger.info("Preview stream generator finished and hardware camera released.")

@router.get("/preview")
async def preview_stream(
    request: Request,
    source: str = Query("0", description="Camera source index ('0') or RTSP URL"),
    ppe: str = Query("Hardhat,High-Vis Vest", description="Comma-separated required PPE"),
    confidence: Optional[float] = Query(None, ge=0.1, le=0.99, description="Optional PPE detection confidence threshold")
):
    """
    Direct live preview stream with real-time AI bounding boxes for testing without creating a DB session.
    """
    required_items = [i.strip() for i in ppe.split(",") if i.strip()]
    conf_thresh = confidence if confidence is not None else settings.PPE_CONFIDENCE_THRESHOLD
    return StreamingResponse(
        _generate_preview_mjpeg(request, source, required_items, conf_thresh),
        media_type="multipart/x-mixed-replace; boundary=frame"
    )
