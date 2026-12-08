import os
os.environ.setdefault("YOLO_CONFIG_DIR", os.path.join(os.path.dirname(__file__), "..", ".ultralytics"))
import cv2
import numpy as np
from typing import List, Dict, Any, Tuple, Optional
from ultralytics import YOLO
from utils.logger import logger
from config import settings

# Standardized PPE class names used across backend & zone rules
PPE_CLASSES = {
    "hardhat": "Hardhat",
    "helmet": "Hardhat",
    "head_protection": "Hardhat",
    
    "vest": "High-Vis Vest",
    "high-vis vest": "High-Vis Vest",
    "safety_vest": "High-Vis Vest",
    "safety vest": "High-Vis Vest",
    "jacket": "High-Vis Vest",
    
    "goggles": "Safety Goggles",
    "glasses": "Safety Goggles",
    "safety_glasses": "Safety Goggles",
    
    "gloves": "Protective Gloves",
    "protective_gloves": "Protective Gloves",
    
    "boots": "Safety Boots",
    "safety_boots": "Safety Boots",
    "shoes": "Safety Boots",
    
    "mask": "Mask",
    "face_mask": "Mask",
    "dust_mask": "Mask"
}

# Negative class detections from fine-tuned PPE models
NEGATIVE_PPE_CLASSES = {
    "no-hardhat": "Hardhat",
    "no hardhat": "Hardhat",
    "no-helmet": "Hardhat",
    "no-safety vest": "High-Vis Vest",
    "no-safety_vest": "High-Vis Vest",
    "no-vest": "High-Vis Vest",
    "no vest": "High-Vis Vest",
    "no-mask": "Mask",
}

class PPEDetector:
    """
    YOLOv8/YOLOv11 PPE Vision Engine.
    Detects workers and protective gear, mapping equipment to anatomical body regions (Head, Torso, Feet, Hands).
    """

    def __init__(self, model_path: Optional[str] = None):
        # Resolve configured PPE model path relative to ai-worker/ when not absolute
        ai_worker_dir = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
        raw_path = model_path or settings.PPE_MODEL_PATH
        if os.path.isabs(raw_path) or os.path.exists(raw_path):
            resolved_path = os.path.abspath(raw_path)
        else:
            resolved_path = os.path.abspath(os.path.join(ai_worker_dir, raw_path))

        if not os.path.isfile(resolved_path):
            msg = (
                f"YOLO PPE model weights not found at '{resolved_path}' (PPE_MODEL_PATH='{raw_path}'). "
                "Ensure 'ai-worker/models/ppe_yolov8n.pt' is present (if cloned from GitHub, run 'git lfs pull' "
                "or verify PPE_MODEL_PATH in ai-worker/.env)."
            )
            logger.error(msg)
            raise FileNotFoundError(msg)

        model_path = resolved_path
        logger.info(f"Loading YOLO PPE Vision Model from: {model_path}")
        self.model = YOLO(model_path)
        self.class_names = self.model.names
        class_values = [str(v).lower() for v in self.class_names.values()]
        self.has_ppe_classes = any(
            k in val for val in class_values for k in ("hardhat", "helmet", "vest", "mask", "goggles")
        )
        if not self.has_ppe_classes:
            logger.warning(
                "Loaded YOLO model appears to be generic COCO (no PPE classes); enabling high-vis vest HSV color fallback."
            )
        logger.info(f"YOLO Model loaded successfully with {len(self.class_names)} classes: {self.class_names}")

    def _calculate_iob(self, box_gear: List[float], box_region: List[float]) -> float:
        """
        Calculate Intersection over Box (IoB) = Intersection Area / Gear Area.
        Determines how much of the safety gear resides inside the anatomical body region.
        """
        gx1, gy1, gx2, gy2 = box_gear
        rx1, ry1, rx2, ry2 = box_region

        # Intersection rectangle coordinates
        ix1 = max(gx1, rx1)
        iy1 = max(gy1, ry1)
        ix2 = min(gx2, rx2)
        iy2 = min(gy2, ry2)

        intersection_w = max(0.0, ix2 - ix1)
        intersection_h = max(0.0, iy2 - iy1)
        intersection_area = intersection_w * intersection_h

        gear_area = max(1.0, (gx2 - gx1) * (gy2 - gy1))
        return intersection_area / gear_area

    def _get_anatomical_regions(self, person_box: List[float]) -> Dict[str, List[float]]:
        """
        Splits a person's bounding box into adaptive anatomical regions:
        - For close-up/bust webcam/phone shots (aspect ratio < 1.6):
          Head: top 55%, Torso: lower 65%
        - For full-body standing shots (aspect ratio >= 1.6):
          Head: top 28%, Torso: 20-70%, Feet: 72-100%
        """
        x1, y1, x2, y2 = person_box
        h = max(1.0, y2 - y1)
        w = max(1.0, x2 - x1)
        aspect_ratio = h / w

        if aspect_ratio < 1.6:
            # Bust / Upper body / Close-up webcam/phone shot
            return {
                "head": [x1, y1, x2, y1 + 0.55 * h],
                "torso": [x1, y1 + 0.35 * h, x2, y2],
                "feet": [x1, y1 + 0.80 * h, x2, y2],
                "hands": [max(0, x1 - 0.15 * w), y1 + 0.35 * h, x2 + 0.15 * w, y2]
            }
        else:
            # Full-body standing shot
            return {
                "head": [x1, y1, x2, y1 + 0.28 * h],
                "torso": [x1, y1 + 0.20 * h, x2, y1 + 0.70 * h],
                "feet": [x1, y1 + 0.72 * h, x2, y2],
                "hands": [max(0, x1 - 0.12 * w), y1 + 0.35 * h, x2 + 0.12 * w, y1 + 0.80 * h]
            }

    def _check_high_vis_vest_color(self, torso_crop: np.ndarray) -> bool:
        """
        Detects fluorescent yellow/green or safety orange pixels on the torso.
        Returns True if fluorescent safety color exceeds 12% of the torso area.
        """
        if torso_crop is None or torso_crop.size == 0:
            return False

        hsv = cv2.cvtColor(torso_crop, cv2.COLOR_BGR2HSV)
        
        # Fluorescent Neon Yellow / Lime (EN ISO 20471 standard)
        lower_neon = np.array([22, 60, 90], dtype=np.uint8)
        upper_neon = np.array([42, 255, 255], dtype=np.uint8)
        mask_neon = cv2.inRange(hsv, lower_neon, upper_neon)

        # Safety Orange (ANSI / EN 471)
        lower_orange = np.array([5, 110, 110], dtype=np.uint8)
        upper_orange = np.array([18, 255, 255], dtype=np.uint8)
        mask_orange = cv2.inRange(hsv, lower_orange, upper_orange)

        combined_mask = cv2.bitwise_or(mask_neon, mask_orange)
        ratio = cv2.countNonZero(combined_mask) / float(torso_crop.shape[0] * torso_crop.shape[1])
        return ratio >= 0.12

    @staticmethod
    def _suppress_and_merge_duplicate_persons(
        persons: List[Dict[str, Any]],
        iou_threshold: float = 0.35,
        min_area_overlap: float = 0.55
    ) -> List[Dict[str, Any]]:
        """
        Suppresses duplicate or ghost person detections that overlap the same worker.
        Merges bounding boxes so full body (head to torso) is encompassed.
        """
        if len(persons) <= 1:
            return persons

        # Sort candidate persons by confidence descending
        sorted_p = sorted(persons, key=lambda x: x["confidence"], reverse=True)
        selected: List[Dict[str, Any]] = []

        for cand in sorted_p:
            cx1, cy1, cx2, cy2 = cand["box"]
            cw = max(0.0, cx2 - cx1)
            ch = max(0.0, cy2 - cy1)
            c_area = cw * ch
            if c_area <= 0:
                continue

            is_duplicate = False
            for sel in selected:
                sx1, sy1, sx2, sy2 = sel["box"]
                sw = max(0.0, sx2 - sx1)
                sh = max(0.0, sy2 - sy1)
                s_area = sw * sh
                if s_area <= 0:
                    continue

                # Intersection
                ix1 = max(cx1, sx1)
                iy1 = max(cy1, sy1)
                ix2 = min(cx2, sx2)
                iy2 = min(cy2, sy2)
                iw = max(0.0, ix2 - ix1)
                ih = max(0.0, iy2 - iy1)
                inter_area = iw * ih

                if inter_area <= 0:
                    continue

                union_area = c_area + s_area - inter_area
                iou = inter_area / union_area if union_area > 0 else 0.0
                overlap_ratio = inter_area / min(c_area, s_area)

                if iou >= iou_threshold or overlap_ratio >= min_area_overlap:
                    is_duplicate = True
                    # Merge into the encompassing box so full person is covered
                    sel["box"] = [
                        min(sx1, cx1),
                        min(sy1, cy1),
                        max(sx2, cx2),
                        max(sy2, cy2)
                    ]
                    # Retain track ID if sel didn't have one
                    if not sel.get("track_id") and cand.get("track_id"):
                        sel["track_id"] = cand["track_id"]
                    break

            if not is_duplicate:
                selected.append(cand.copy())

        return selected

    def detect_and_associate(
        self,
        frame_bgr: np.ndarray,
        confidence_threshold: float = 0.50,
        track: bool = False
    ) -> List[Dict[str, Any]]:
        """
        Runs YOLO inference on a single frame, extracts detected persons & gear,
        and associates gear to each person using anatomical region IoB overlap.

        Returns a list of detected persons with their attached PPE items.
        """
        # Thresholds: High threshold for person (>=0.50) to eliminate background ghost boxes
        # Lower threshold for gear items (0.30) so safety gear is not missed
        person_min_conf = max(0.50, confidence_threshold)
        gear_min_conf = min(0.30, confidence_threshold)

        if track:
            # Multi-Object Tracking mode (ByteTrack) with optimized inference size
            results = self.model.track(
                frame_bgr,
                persist=True,
                tracker="bytetrack.yaml",
                conf=gear_min_conf,
                imgsz=416,
                verbose=False
            )
        else:
            results = self.model(
                frame_bgr,
                conf=gear_min_conf,
                imgsz=416,
                verbose=False
            )

        if not results or len(results) == 0:
            return []

        res = results[0]
        boxes = res.boxes

        if boxes is None or len(boxes) == 0:
            return []

        raw_persons = []
        gear_items = []
        negative_gear_items = []

        # 1. Parse all raw detections
        for i, box in enumerate(boxes):
            cls_id = int(box.cls[0])
            raw_cls_name = self.class_names.get(cls_id, "").lower()
            conf = float(box.conf[0])
            xyxy = box.xyxy[0].tolist()  # [x1, y1, x2, y2]
            
            # Extract tracking ID if available from ByteTrack
            track_id = int(box.id[0]) if box.id is not None else None

            if "person" in raw_cls_name or raw_cls_name == "person":
                pw = xyxy[2] - xyxy[0]
                ph = xyxy[3] - xyxy[1]
                # Filter out low-confidence hallucinations and unrealistic dimensions/aspect ratios
                if conf >= person_min_conf and pw >= 60 and ph >= 80:
                    aspect = ph / max(1.0, pw)
                    if 0.35 <= aspect <= 3.8:
                        raw_persons.append({
                            "track_id": track_id,
                            "box": xyxy,
                            "confidence": conf,
                            "raw_class": raw_cls_name
                        })
            elif raw_cls_name in PPE_CLASSES:
                if conf >= gear_min_conf:
                    standardized_name = PPE_CLASSES[raw_cls_name]
                    gear_items.append({
                        "name": standardized_name,
                        "box": xyxy,
                        "confidence": conf,
                        "raw_class": raw_cls_name
                    })
            elif raw_cls_name in NEGATIVE_PPE_CLASSES:
                if conf >= gear_min_conf:
                    negative_gear_items.append({
                        "name": NEGATIVE_PPE_CLASSES[raw_cls_name],
                        "box": xyxy,
                        "confidence": conf,
                        "raw_class": raw_cls_name
                    })

        # Suppress and merge duplicate / overlapping person boxes
        persons = self._suppress_and_merge_duplicate_persons(
            raw_persons,
            iou_threshold=0.35,
            min_area_overlap=0.55
        )

        # 2. Associate gear to detected persons
        output_persons = []
        h_frame, w_frame = frame_bgr.shape[:2]

        for p in persons:
            px1, py1, px2, py2 = [int(v) for v in p["box"]]
            px1, py1 = max(0, px1), max(0, py1)
            px2, py2 = min(w_frame, px2), min(h_frame, py2)

            regions = self._get_anatomical_regions(p["box"])
            detected_gear = []
            missing_gear_boxes = {}

            # Map explicit negative gear detections (e.g. NO-Hardhat, NO-Safety Vest)
            for ng in negative_gear_items:
                if self._calculate_iob(ng["box"], p["box"]) >= 0.20:
                    missing_gear_boxes[ng["name"]] = [round(float(v), 1) for v in ng["box"]]

            for g in gear_items:
                g_name = g["name"].lower()
                g_box = g["box"]

                # Target appropriate region based on gear type
                if any(k in g_name for k in ["hardhat", "helmet", "goggles", "mask"]):
                    iob = self._calculate_iob(g_box, regions["head"])
                elif any(k in g_name for k in ["vest", "jacket"]):
                    iob = self._calculate_iob(g_box, regions["torso"])
                elif any(k in g_name for k in ["boot", "shoe"]):
                    iob = self._calculate_iob(g_box, regions["feet"])
                elif any(k in g_name for k in ["glove"]):
                    iob = self._calculate_iob(g_box, regions["hands"])
                else:
                    iob = self._calculate_iob(g_box, p["box"])

                # If gear overlaps anatomical region or entire person box by at least 20%
                person_overlap = self._calculate_iob(g_box, p["box"])
                if iob >= 0.20 or person_overlap >= 0.25:
                    detected_gear.append({
                        "name": g["name"],
                        "confidence": round(g["confidence"], 3),
                        "box": [round(v, 1) for v in g_box],
                        "iob": round(max(iob, person_overlap), 2)
                    })

            # Crop head/face region for ArcFace biometric matcher
            box_h = py2 - py1
            box_w = px2 - px1
            face_ratio = 0.50 if box_h > 350 else 0.75
            hx1 = max(0, int(px1 - 0.05 * box_w))
            hy1 = max(0, int(py1))
            hx2 = min(w_frame, int(px2 + 0.05 * box_w))
            hy2 = min(h_frame, int(py1 + face_ratio * box_h))
            head_crop = frame_bgr[hy1:hy2, hx1:hx2] if (hy2 > hy1 and hx2 > hx1) else None

            # Heuristic fallback for High-Vis Vest if using a generic model without PPE classes
            if not self.has_ppe_classes and not any("vest" in d["name"].lower() for d in detected_gear):
                tx1, ty1, tx2, ty2 = [int(v) for v in regions["torso"]]
                tx1, ty1 = max(0, tx1), max(0, ty1)
                tx2, ty2 = min(w_frame, tx2), min(h_frame, ty2)
                torso_crop = frame_bgr[ty1:ty2, tx1:tx2] if (ty2 > ty1 and tx2 > tx1) else None
                if torso_crop is not None and self._check_high_vis_vest_color(torso_crop):
                    detected_gear.append({
                        "name": "High-Vis Vest",
                        "confidence": 0.72,
                        "box": [tx1, ty1, tx2, ty2],
                        "iob": 1.0
                    })

            output_persons.append({
                "track_id": p["track_id"],
                "box": [round(v, 1) for v in p["box"]],
                "confidence": round(p["confidence"], 3),
                "detected_ppe": [item["name"] for item in detected_gear],
                "ppe_details": detected_gear,
                "regions": regions,
                "missing_gear_boxes": missing_gear_boxes,
                "head_crop": head_crop
            })

        return output_persons

# Global singleton detector instance
ppe_detector = PPEDetector()
