import time
import requests
import numpy as np
from typing import List, Dict, Any, Optional
from core.face_recognizer import face_engine
from utils.logger import logger
from config import settings

class EmployeeBiometricRegistry:
    """
    In-memory vector store of enrolled employee ArcFace embeddings.
    Allows sub-millisecond facial identification on live camera frames.
    """

    def __init__(self, match_threshold: Optional[float] = None):
        self.enrolled_workers: List[Dict[str, Any]] = []
        self.match_threshold = (
            match_threshold if match_threshold is not None else settings.FACE_MATCH_THRESHOLD
        )
        self.last_sync_time = 0.0

    @staticmethod
    def _parse_raw_embedding(raw_emb: Any) -> Optional[np.ndarray]:
        """Safely parses raw vector from list, numpy array, or Postgres string format into normalized unit vector."""
        if raw_emb is None:
            return None
        if isinstance(raw_emb, str):
            try:
                cleaned = raw_emb.strip("[] \n\r")
                if not cleaned:
                    return None
                raw_emb = [float(x) for x in cleaned.split(",") if x.strip()]
            except Exception:
                return None
        if isinstance(raw_emb, (list, tuple, np.ndarray)) and len(raw_emb) == 512:
            arr = np.array(raw_emb, dtype=np.float32)
            norm = np.linalg.norm(arr)
            if norm > 0:
                arr = arr / norm
            return arr
        return None

    def sync_from_backend(self, token: Optional[str] = None) -> int:
        """
        Fetches all registered worker embeddings from Fastify backend (GET /api/face/embeddings).
        Falls back to direct Supabase query if backend is starting up.
        """
        url = f"{settings.BACKEND_URL.rstrip('/')}/face/embeddings"
        headers = {"Content-Type": "application/json"}
        if settings.AI_SERVICE_API_KEY:
            headers["X-API-Key"] = settings.AI_SERVICE_API_KEY
        if token:
            headers["Authorization"] = f"Bearer {token}"

        parsed = []
        sync_ok = False

        try:
            res = requests.get(url, headers=headers, timeout=25)
            if res.status_code == 200:
                sync_ok = True
                data = res.json()
                items = data.get("data", []) if isinstance(data, dict) else (data if isinstance(data, list) else [])
                
                for item in items:
                    vec = self._parse_raw_embedding(item.get("embedding"))
                    if vec is not None:
                        parsed.append({
                            "employee_id": item.get("employeeId") or item.get("employee_id"),
                            "name": (item.get("employeeName") or item.get("name") or "Worker").strip(),
                            "designation": item.get("designation"),
                            "department": item.get("departmentName") or item.get("department_name"),
                            "embedding_np": vec
                        })
        except Exception as e:
            logger.warning(f"Backend HTTP face vector sync unavailable: {e}")

        # If backend didn't return any vectors, try direct Supabase query if credentials exist
        if not parsed and settings.SUPABASE_URL and settings.SUPABASE_SERVICE_ROLE_KEY:
            try:
                from supabase import create_client
                sb = create_client(settings.SUPABASE_URL, settings.SUPABASE_SERVICE_ROLE_KEY)
                res = sb.table('face_embeddings').select('id, employee_id, embedding, employees(id, name, designation, department_name)').execute()
                sync_ok = True
                for r in (res.data or []):
                    emp = r.get("employees") or {}
                    vec = self._parse_raw_embedding(r.get("embedding"))
                    if vec is not None:
                        parsed.append({
                            "employee_id": r.get("employee_id"),
                            "name": emp.get("name") or "Worker",
                            "designation": emp.get("designation"),
                            "department": emp.get("department_name"),
                            "embedding_np": vec
                        })
            except Exception as sb_err:
                logger.debug(f"Direct Supabase vector query skipped: {sb_err}")

        self.last_sync_time = time.time()
        if sync_ok:
            self.enrolled_workers = parsed
            logger.info(f"Synchronized {len(self.enrolled_workers)} enrolled biometric face embeddings into AI memory.")
        elif parsed:
            self.enrolled_workers = parsed
            logger.info(f"Synchronized {len(self.enrolled_workers)} enrolled biometric face embeddings into AI memory.")
        else:
            logger.warning("No face vectors could be synchronized into memory.")

        return len(self.enrolled_workers)

    def match_vector(self, query_embedding: List[float]) -> Optional[Dict[str, Any]]:
        """
        Finds the highest matching employee vector using cosine similarity.
        """
        if not self.enrolled_workers:
            return None

        q_vec = np.array(query_embedding, dtype=np.float32)
        q_norm = np.linalg.norm(q_vec)
        if q_norm == 0:
            return None
        q_vec = q_vec / q_norm

        best_match = None
        best_score = -1.0

        for worker in self.enrolled_workers:
            db_vec = worker["embedding_np"]
            # Cosine similarity dot product of normalized vectors
            sim = float(np.dot(q_vec, db_vec))
            if sim > best_score:
                best_score = sim
                best_match = worker

        if best_match and best_score >= self.match_threshold:
            return {
                "employee_id": best_match["employee_id"],
                "name": best_match["name"],
                "similarity": round(best_score, 4),
                "is_registered": True
            }

        return None

    def identify_crop(self, face_bgr: np.ndarray) -> Optional[Dict[str, Any]]:
        """
        Extracts ArcFace vector from live camera face crop and returns matching employee if found.
        """
        if face_bgr is None or face_bgr.size == 0:
            return None

        # Auto-sync on-demand if no workers enrolled yet or last sync was > 60s ago
        now = time.time()
        if (not self.enrolled_workers and (now - self.last_sync_time) > 10) or ((now - self.last_sync_time) > 60):
            self.sync_from_backend()

        emb_result = face_engine.extract_embedding(face_bgr)
        if not emb_result.get("face_detected") or not emb_result.get("embedding"):
            return None

        return self.match_vector(emb_result["embedding"])

    def identify_faces_in_frame(
        self,
        frame: np.ndarray,
        detected_persons: List[Dict[str, Any]],
        tracker_manager: Any
    ):
        """
        Runs full-frame ArcFace biometric detection and matches detected faces
        to tracked workers in the camera frame.
        """
        if frame is None or frame.size == 0 or not detected_persons:
            return

        # Auto-sync on-demand if no workers enrolled yet or last sync was > 60s ago
        now = time.time()
        if (not self.enrolled_workers and (now - self.last_sync_time) > 10) or ((now - self.last_sync_time) > 60):
            self.sync_from_backend()

        if not self.enrolled_workers:
            return

        # Check if any tracked person needs face identification
        eligible_tracks = []
        for p in detected_persons:
            track_id = p.get("track_id")
            if track_id is not None:
                worker_state = tracker_manager.get_or_create(track_id)
                if not worker_state.is_identified and worker_state.can_attempt_face_check():
                    eligible_tracks.append((p, worker_state))

        if not eligible_tracks:
            return

        # Detect all faces in full frame with RetinaFace
        faces = face_engine.detect_faces(frame)
        if not faces:
            return

        for face in faces:
            fx1, fy1, fx2, fy2 = face.bbox
            fcx, fcy = (fx1 + fx2) / 2.0, (fy1 + fy2) / 2.0
            emb = [float(x) for x in face.normed_embedding]
            match = self.match_vector(emb)

            # Match face to person bounding box
            for p, worker_state in eligible_tracks:
                if worker_state.is_identified:
                    continue
                px1, py1, px2, py2 = p["box"]
                # Face center inside person box (with 25px tolerance)
                if (px1 - 25) <= fcx <= (px2 + 25) and (py1 - 25) <= fcy <= (py2 + 25):
                    if match:
                        worker_state.set_identity(
                            employee_id=match["employee_id"],
                            employee_name=match["name"],
                            confidence=match["similarity"]
                        )
                        logger.info(f"👤 Identified Track #{worker_state.track_id} as: {match['name']} ({match['similarity']:.2f})")

# Global singleton employee registry
biometric_registry = EmployeeBiometricRegistry()
