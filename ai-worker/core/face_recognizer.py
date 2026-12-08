import os
import cv2
import numpy as np
import requests
from io import BytesIO
from PIL import Image
import insightface
from insightface.app import FaceAnalysis
from utils.logger import logger
from config import settings

class FaceEmbeddingEngine:
    def __init__(self):
        self.app = None
        self._init_error = None
        self._initialize()

    def _initialize(self):
        try:
            providers = ['CPUExecutionProvider']
            if settings.USE_GPU:
                try:
                    import onnxruntime as ort
                    if 'CUDAExecutionProvider' in ort.get_available_providers():
                        providers = ['CUDAExecutionProvider', 'CPUExecutionProvider']
                        logger.info("GPU acceleration enabled (CUDAExecutionProvider found)")
                except Exception as e:
                    logger.warning(f"Could not initialize GPU provider, falling back to CPU: {e}")

            ctx_id = 0 if ('CUDAExecutionProvider' in providers) else -1
            
            # InsightFace resolves models from <root>/models/<FACE_MODEL_NAME>.
            # Prefer bundled ai-worker/models/<FACE_MODEL_NAME> when present; otherwise use ~/.insightface.
            ai_worker_dir = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
            local_pack_dir = os.path.join(ai_worker_dir, "models", settings.FACE_MODEL_NAME)
            if os.path.isdir(local_pack_dir) and any(f.endswith(".onnx") for f in os.listdir(local_pack_dir)):
                root_dir = ai_worker_dir
            else:
                root_dir = os.path.expanduser("~/.insightface")

            logger.info(f"Initializing InsightFace model pack: {settings.FACE_MODEL_NAME} from root '{root_dir}' with providers: {providers} (ctx_id={ctx_id})")
            self.app = FaceAnalysis(name=settings.FACE_MODEL_NAME, root=root_dir, providers=providers)
            self.app.prepare(ctx_id=ctx_id, det_size=(640, 640))
            logger.info("InsightFace ArcFace biometric engine successfully initialized.")
            self._init_error = None
        except Exception as e:
            self._init_error = str(e)
            logger.error(f"Failed to initialize InsightFace engine: {e}")

    def load_image_from_url(self, url: str) -> np.ndarray:
        """Download image from Supabase Storage or public URL and convert to BGR OpenCV format."""
        logger.info(f"Downloading face image from: {url}")
        response = requests.get(url, timeout=15)
        response.raise_for_status()
        
        image = Image.open(BytesIO(response.content)).convert('RGB')
        return cv2.cvtColor(np.array(image), cv2.COLOR_RGB2BGR)

    def load_image_from_bytes(self, raw_bytes: bytes) -> np.ndarray:
        """Decode raw image bytes into BGR OpenCV format."""
        image = Image.open(BytesIO(raw_bytes)).convert('RGB')
        return cv2.cvtColor(np.array(image), cv2.COLOR_RGB2BGR)

    def detect_faces(self, image_bgr: np.ndarray) -> list:
        """
        Runs face detection on an entire frame or sub-region and returns all detected faces.
        """
        if self.app is None:
            self._initialize()
        if self.app is None or image_bgr is None or image_bgr.size == 0:
            return []
        try:
            return self.app.get(image_bgr)
        except Exception as e:
            logger.warning(f"Face detection error: {e}")
            return []

    def extract_embedding(self, image_bgr: np.ndarray) -> dict:
        """
        Detects faces in the image and extracts the normalized 512-dimensional ArcFace vector.
        """
        if self.app is None:
            self._initialize()

        if self.app is None:
            return {
                "face_detected": False,
                "confidence": 0.0,
                "embedding": None,
                "message": f"Biometric engine unavailable: {self._init_error or 'Model pack could not be loaded'}"
            }

        faces = self.detect_faces(image_bgr)

        # Fallback for tight face crops: pad with border so RetinaFace has receptive context
        if (not faces or len(faces) == 0) and image_bgr is not None and image_bgr.size > 0:
            h, w = image_bgr.shape[:2]
            pad_h = max(35, int(h * 0.25))
            pad_w = max(35, int(w * 0.25))
            padded = cv2.copyMakeBorder(image_bgr, pad_h, pad_h, pad_w, pad_w, cv2.BORDER_CONSTANT, value=[0, 0, 0])
            faces = self.detect_faces(padded)
        
        if not faces or len(faces) == 0:
            logger.warning("No face detected in the provided image")
            return {
                "face_detected": False,
                "confidence": 0.0,
                "embedding": None,
                "message": "No face detected in the provided image. Please provide a clear frontal portrait."
            }

        # Select the primary (largest) face detected in case of background noise
        primary_face = max(
            faces,
            key=lambda f: (f.bbox[2] - f.bbox[0]) * (f.bbox[3] - f.bbox[1])
        )
        
        det_score = float(primary_face.det_score)
        if det_score < settings.FACE_DETECTION_CONFIDENCE:
            logger.warning(f"Detected face confidence {det_score:.3f} below threshold {settings.FACE_DETECTION_CONFIDENCE}")
            return {
                "face_detected": False,
                "confidence": det_score,
                "embedding": None,
                "message": f"Face detection confidence ({det_score:.2f}) is below threshold ({settings.FACE_DETECTION_CONFIDENCE})."
            }

        # primary_face.normed_embedding is 512-dim float32 vector with L2 norm = 1.0
        embedding_list = [float(x) for x in primary_face.normed_embedding]

        logger.info(f"Successfully generated 512-d embedding (confidence: {det_score:.3f})")
        return {
            "face_detected": True,
            "confidence": round(det_score, 4),
            "embedding": embedding_list,
            "message": "Face embedding generated successfully."
        }

    @staticmethod
    def compute_similarity(embedding1: list, embedding2: list) -> float:
        """Compute Cosine Similarity between two 512-dimensional vectors."""
        vec1 = np.array(embedding1, dtype=np.float32)
        vec2 = np.array(embedding2, dtype=np.float32)
        dot_product = np.dot(vec1, vec2)
        norm_product = np.linalg.norm(vec1) * np.linalg.norm(vec2)
        if norm_product == 0:
            return 0.0
        return float(dot_product / norm_product)

# Global singleton instance
face_engine = FaceEmbeddingEngine()
