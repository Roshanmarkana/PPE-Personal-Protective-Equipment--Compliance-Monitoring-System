import sys
import cv2
import time
import threading
from typing import Optional, Tuple, Union
import numpy as np
from utils.logger import logger

class ThreadedCamera:
    """
    Dedicated high-speed, zero-buffer video stream grabber.
    Continuously runs `cap.read()` in a background thread, discarding stale queued frames
    so callers always receive the immediate real-time frame with zero buffer lag.
    """

    @staticmethod
    def _sanitize_src(src: Union[str, int]) -> Union[str, int]:
        if isinstance(src, int):
            return src
        s = str(src).strip()
        if s.isdigit():
            return int(s)

        # Handle nested protocols e.g. rtsp://http://...:554/live
        if s.lower().startswith("rtsp://http://") or s.lower().startswith("rtsp://https://"):
            s = s[7:]
            if s.endswith(":554/live"):
                s = s[:-9]
            return s

        # Handle rtsp://0:554/live or rtsp://1:554/live
        import re
        m = re.match(r"^rtsp://(\d+)(?::\d+)?(?:/.*)?$", s)
        if m:
            return int(m.group(1))

        return s

    def __init__(self, src: Union[str, int], width: int = 640, height: int = 480):
        self.src = self._sanitize_src(src)
        self.width = width
        self.height = height
        self.cap: Optional[cv2.VideoCapture] = None
        self.latest_frame: Optional[np.ndarray] = None
        self.stopped = False
        self.lock = threading.Lock()
        self.thread: Optional[threading.Thread] = None
        self._open()

    def _open(self):
        if isinstance(self.src, int):
            if sys.platform == "darwin":
                self.cap = cv2.VideoCapture(self.src, cv2.CAP_AVFOUNDATION)
            elif sys.platform == "win32":
                self.cap = cv2.VideoCapture(self.src, cv2.CAP_DSHOW)
            else:
                self.cap = cv2.VideoCapture(self.src)

            if not self.cap or not self.cap.isOpened():
                self.cap = cv2.VideoCapture(self.src)
        else:
            self.cap = cv2.VideoCapture(self.src)

        if self.cap and self.cap.isOpened():
            self.cap.set(cv2.CAP_PROP_BUFFERSIZE, 1)
            try:
                if self.width and self.height:
                    self.cap.set(cv2.CAP_PROP_FRAME_WIDTH, self.width)
                    self.cap.set(cv2.CAP_PROP_FRAME_HEIGHT, self.height)
            except Exception:
                pass

            ret, frame = self.cap.read()
            if ret and frame is not None:
                self.latest_frame = frame

            self.thread = threading.Thread(target=self._update, daemon=True)
            self.thread.start()
            logger.info(f"ThreadedCamera opened successfully for source: {self.src}")
        else:
            logger.warning(f"ThreadedCamera failed to open source: {self.src}")

    def _update(self):
        while not self.stopped:
            if not self.cap or not self.cap.isOpened():
                time.sleep(0.05)
                continue

            ret, frame = self.cap.read()
            if not ret or frame is None:
                time.sleep(0.01)
                continue

            with self.lock:
                self.latest_frame = frame

    def read(self) -> Tuple[bool, Optional[np.ndarray]]:
        """Returns the freshest captured frame without waiting on video buffers."""
        with self.lock:
            if self.latest_frame is None:
                return False, None
            return True, self.latest_frame.copy()

    def is_opened(self) -> bool:
        return self.cap is not None and self.cap.isOpened() and not self.stopped

    def release(self):
        self.stopped = True
        if self.thread and self.thread.is_alive():
            self.thread.join(timeout=1.0)
        if self.cap:
            try:
                self.cap.release()
            except Exception:
                pass
        logger.info(f"ThreadedCamera released for source: {self.src}")
