import time
from typing import Dict, Any, Optional, List
from utils.logger import logger

class TrackedWorkerState:
    """
    Maintains persistent state for a single tracked worker across video frames.
    Smooths gear detections over a temporal window and caches biometric identification.
    """

    def __init__(self, track_id: int):
        self.track_id = track_id
        self.first_seen = time.time()
        self.last_seen = time.time()
        
        # Biometric identity cache (so we don't re-run ArcFace on every single frame)
        self.employee_id: Optional[str] = None
        self.employee_name: Optional[str] = None
        self.face_confidence: float = 0.0
        self.is_identified: bool = False
        self.last_face_check_time: float = 0.0
        self.face_check_interval: float = 1.5
        
        # Temporal smoothing for detected gear
        self.recent_gear_history: List[List[str]] = []
        self.last_violation_timestamp: float = 0.0

    def can_attempt_face_check(self) -> bool:
        """Throttles ArcFace checks so face embedding is not re-computed 30 times a second."""
        if self.is_identified:
            return False
        now = time.time()
        if (now - self.last_face_check_time) >= self.face_check_interval:
            self.last_face_check_time = now
            return True
        return False

    def update_seen(self):
        self.last_seen = time.time()

    def set_identity(self, employee_id: str, employee_name: Optional[str] = None, confidence: float = 0.0):
        self.employee_id = employee_id
        self.employee_name = employee_name or employee_id
        self.face_confidence = confidence
        self.is_identified = True

    def add_gear_observation(self, gear_list: List[str], max_history: int = 7):
        self.recent_gear_history.append(gear_list)
        if len(self.recent_gear_history) > max_history:
            self.recent_gear_history.pop(0)

    def get_smoothed_gear(self, threshold_ratio: float = 0.35) -> List[str]:
        """
        Returns PPE items that were observed in at least `threshold_ratio` of recent frames.
        Eliminates single-frame blinks or detection noise with anti-flicker temporal smoothing.
        """
        if not self.recent_gear_history:
            return []

        counts: Dict[str, int] = {}
        total_frames = len(self.recent_gear_history)

        for frame_gear in self.recent_gear_history:
            for item in set(frame_gear):
                counts[item] = counts.get(item, 0) + 1

        smoothed = [
            item for item, count in counts.items()
            if (count / total_frames) >= threshold_ratio
        ]
        return smoothed


class WorkerTrackerManager:
    """
    Global manager for active tracks in a video monitoring session.
    Cleans up stale tracks after workers leave camera field of view.
    """

    def __init__(self, track_ttl_seconds: float = 10.0):
        self.active_tracks: Dict[int, TrackedWorkerState] = {}
        self.track_ttl_seconds = track_ttl_seconds

    def get_or_create(self, track_id: Optional[int]) -> TrackedWorkerState:
        if track_id is None:
            # Ephemeral fallback track
            return TrackedWorkerState(track_id=-1)

        if track_id not in self.active_tracks:
            self.active_tracks[track_id] = TrackedWorkerState(track_id=track_id)

        track = self.active_tracks[track_id]
        track.update_seen()
        return track

    def cleanup_stale_tracks(self):
        """Remove tracks not seen within TTL window."""
        now = time.time()
        stale_ids = [
            tid for tid, t in self.active_tracks.items()
            if (now - t.last_seen) > self.track_ttl_seconds
        ]
        for tid in stale_ids:
            del self.active_tracks[tid]
