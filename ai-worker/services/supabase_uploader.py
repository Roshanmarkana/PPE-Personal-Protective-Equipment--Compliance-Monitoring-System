import time
import uuid
import os
from typing import Optional
from utils.logger import logger
from config import settings

class SupabaseUploader:
    """
    Asynchronous uploader for snapshot evidence images to Supabase Storage.
    """

    def __init__(self):
        self.client = None
        self._init_client()

    def _init_client(self):
        if settings.SUPABASE_URL and settings.SUPABASE_SERVICE_ROLE_KEY:
            try:
                from supabase import create_client
                self.client = create_client(
                    settings.SUPABASE_URL,
                    settings.SUPABASE_SERVICE_ROLE_KEY
                )
                logger.info("Supabase storage client initialized successfully.")
            except Exception as e:
                logger.warning(f"Failed to initialize Supabase client: {e}")
        else:
            logger.info("Supabase credentials not configured in AI Worker .env. Local snapshots will be saved.")

    def upload_violation_snapshot(
        self,
        image_bytes: bytes,
        session_id: str,
        prefix: str = "violation"
    ) -> Optional[str]:
        """
        Uploads JPEG byte buffer to Supabase Storage bucket 'violation-snapshots'.
        Returns public URL or relative storage path.
        """
        timestamp_str = time.strftime("%Y%m%d-%H%M%S")
        unique_suffix = str(uuid.uuid4())[:8]
        filename = f"{session_id}/{prefix}-{timestamp_str}-{unique_suffix}.jpg"

        if self.client:
            try:
                bucket = settings.SUPABASE_VIOLATIONS_BUCKET
                res = self.client.storage.from_(bucket).upload(
                    path=filename,
                    file=image_bytes,
                    file_options={"content-type": "image/jpeg", "upsert": "true"}
                )
                
                # Retrieve public URL
                public_url = self.client.storage.from_(bucket).get_public_url(filename)
                logger.info(f"Uploaded violation snapshot to Supabase: {public_url}")
                return public_url
            except Exception as e:
                logger.error(f"Failed to upload snapshot to Supabase: {e}")

        # Local fallback if Supabase not reachable / offline
        local_dir = os.path.join(os.path.dirname(__file__), "..", "snapshots", session_id)
        os.makedirs(local_dir, exist_ok=True)
        local_path = os.path.join(local_dir, f"{prefix}-{timestamp_str}-{unique_suffix}.jpg")
        try:
            with open(local_path, "wb") as f:
                f.write(image_bytes)
            logger.info(f"Saved snapshot locally at: {local_path}")
            return local_path
        except Exception as local_err:
            logger.error(f"Failed to save snapshot locally: {local_err}")
            return None

# Global singleton uploader instance
supabase_uploader = SupabaseUploader()
