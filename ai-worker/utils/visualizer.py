import cv2
import numpy as np
from typing import List, Dict, Any, Optional

# Standard high-contrast BGR color palette
COLOR_GREEN = (46, 204, 113)    # Safe / Compliant
COLOR_RED = (41, 41, 231)       # Violation / Missing PPE
COLOR_ORANGE = (0, 165, 255)    # Warning
COLOR_DARK = (15, 23, 42)       # Slate Dark
COLOR_WHITE = (255, 255, 255)   # Text White

PPE_SYNONYMS = {
    "hardhat": "head_protection",
    "helmet": "head_protection",
    "head_protection": "head_protection",
    "hard_hat": "head_protection",
    "cap": "head_protection",

    "high-vis vest": "vest",
    "high-vis_vest": "vest",
    "safety vest": "vest",
    "safety_vest": "vest",
    "vest": "vest",
    "jacket": "vest",

    "mask": "mask",
    "face_mask": "mask",
    "dust_mask": "mask",

    "safety goggles": "eye_protection",
    "goggles": "eye_protection",
    "glasses": "eye_protection",
    "safety_glasses": "eye_protection",

    "protective gloves": "gloves",
    "gloves": "gloves",

    "safety boots": "foot_protection",
    "boots": "foot_protection",
    "shoes": "foot_protection"
}

def normalize_ppe_category(item_name: str) -> str:
    cleaned = item_name.strip().lower()
    return PPE_SYNONYMS.get(cleaned, cleaned)

class SnapshotVisualizer:
    """
    Renders clean person bounding boxes with employee identification,
    compliance status (SAFE / VIOLATION), and a bottom missing-gear summary.
    No extra inner bounding boxes are rendered for maximum visual clarity.
    """

    @staticmethod
    def draw_rounded_rectangle(
        img: np.ndarray,
        pt1: tuple,
        pt2: tuple,
        color: tuple,
        thickness: int = 2,
        corner_radius: int = 8
    ):
        """Draws aesthetic rounded corner bounding box."""
        x1, y1 = pt1
        x2, y2 = pt2
        
        corner_radius = min(corner_radius, abs(x2 - x1) // 4, abs(y2 - y1) // 4)
        if corner_radius <= 0:
            cv2.rectangle(img, (x1, y1), (x2, y2), color, thickness)
            return

        cv2.line(img, (x1 + corner_radius, y1), (x2 - corner_radius, y1), color, thickness)
        cv2.line(img, (x1 + corner_radius, y2), (x2 - corner_radius, y2), color, thickness)
        cv2.line(img, (x1, y1 + corner_radius), (x1, y2 - corner_radius), color, thickness)
        cv2.line(img, (x2, y1 + corner_radius), (x2, y2 - corner_radius), color, thickness)
        
        cv2.ellipse(img, (x1 + corner_radius, y1 + corner_radius), (corner_radius, corner_radius), 180, 0, 90, color, thickness)
        cv2.ellipse(img, (x2 - corner_radius, y1 + corner_radius), (corner_radius, corner_radius), 270, 0, 90, color, thickness)
        cv2.ellipse(img, (x1 + corner_radius, y2 - corner_radius), (corner_radius, corner_radius), 90, 0, 90, color, thickness)
        cv2.ellipse(img, (x2 - corner_radius, y2 - corner_radius), (corner_radius, corner_radius), 0, 0, 90, color, thickness)

    @classmethod
    def annotate_frame(
        cls,
        frame: np.ndarray,
        evaluated_persons: List[Dict[str, Any]],
        zone_id: Optional[str] = None
    ) -> np.ndarray:
        """
        Draws only the clean person bounding box with name, compliance tag, and status summary.
        All distracting inner bounding boxes are removed as requested.
        """
        annotated = frame.copy()
        h_img, w_img = frame.shape[:2]
        
        for person in evaluated_persons:
            p_box = [int(v) for v in person["box"]]
            px1, py1, px2, py2 = p_box
            px1, py1 = max(0, px1), max(0, py1)
            px2, py2 = min(w_img - 1, px2), min(h_img - 1, py2)
            
            is_compliant = person.get("is_compliant", True)
            missing_ppe = person.get("missing_ppe", [])
            compliance_status = person.get(
                "compliance_status",
                "SAFE" if is_compliant else "UNSAFE"
            )
            not_evaluated_ppe = person.get("not_evaluated_ppe", [])
            track_id = person.get("track_id")
            emp_name = person.get("employee_name") or (f"Worker #{track_id}" if track_id else "Worker")
            
            if compliance_status == "UNEVALUATED":
                box_color = (0, 165, 255)  # Orange
            elif compliance_status == "SAFE":
                box_color = COLOR_GREEN
            else:
                box_color = COLOR_RED
            
            # 1. Draw Single Person Bounding Box
            cls.draw_rounded_rectangle(annotated, (px1, py1), (px2, py2), box_color, thickness=2, corner_radius=8)

            # 2. Draw Top Tag Badge (Worker Name + SAFE / VIOLATION status)
            status_label = {
                "SAFE": "SAFE",
                "UNSAFE": "VIOLATION",
                "UNEVALUATED": "NOT EVALUATED"
            }.get(compliance_status, "NOT EVALUATED")

            badge_text = f"{emp_name} | {status_label}"
            (tw, th), _ = cv2.getTextSize(badge_text, cv2.FONT_HERSHEY_SIMPLEX, 0.55, 2)
            if py1 - th - 14 < 0:
                # If too close to top edge, render badge cleanly inside the top of the bounding box
                badge_y1 = py1
                badge_y2 = min(h_img - 1, py1 + th + 12)
                text_y = badge_y1 + th + 4
            else:
                badge_y1 = max(0, py1 - th - 12)
                badge_y2 = py1
                text_y = py1 - 6

            badge_x2 = min(w_img - 1, px1 + tw + 18)
            cv2.rectangle(annotated, (px1, badge_y1), (badge_x2, badge_y2), box_color, -1)
            cv2.putText(
                annotated,
                badge_text,
                (px1 + 8, text_y),
                cv2.FONT_HERSHEY_SIMPLEX,
                0.55,
                COLOR_WHITE,
                2,
                cv2.LINE_AA
            )

            # 3. Draw Bottom Summary Status Bar
            detected_gear = [g.lower() for g in person.get("detected_ppe", [])]
            unmatched_missing = [
                m for m in missing_ppe
                if not any(normalize_ppe_category(m) == normalize_ppe_category(d) for d in detected_gear)
            ]

            if compliance_status == "UNSAFE" and unmatched_missing:
                status_text = f"MISSING: {', '.join(unmatched_missing)}"
                bar_color = COLOR_RED

            elif compliance_status == "UNEVALUATED":
                status_text = (
                    f"NOT CHECKED: {', '.join(not_evaluated_ppe)}"
                    if not_evaluated_ppe
                    else "PPE NOT FULLY EVALUATED"
                )
                bar_color = (0, 165, 255)  # Orange

            elif compliance_status == "SAFE":
                status_text = "PPE VERIFIED [SAFE]"
                bar_color = COLOR_GREEN

            else:
                status_text = "PPE NOT FULLY EVALUATED"
                bar_color = (0, 165, 255)

            (sw, sh), _ = cv2.getTextSize(
                status_text, cv2.FONT_HERSHEY_SIMPLEX, 0.45, 1
            )

            if py2 + sh + 12 > h_img:
                bar_y1 = max(0, py2 - sh - 12)
                bar_y2 = py2
                text_bar_y = py2 - 4
            else:
                bar_y1 = py2
                bar_y2 = min(h_img - 1, py2 + sh + 10)
                text_bar_y = bar_y2 - 4

            bar_x2 = min(w_img - 1, px1 + sw + 16)

            cv2.rectangle(
                annotated,
                (px1, bar_y1),
                (bar_x2, bar_y2),
                bar_color,
                -1
            )

            cv2.putText(
                annotated,
                status_text,
                (px1 + 8, text_bar_y),
                cv2.FONT_HERSHEY_SIMPLEX,
                0.45,
                COLOR_WHITE,
                1,
                cv2.LINE_AA
            )

        return annotated

    @staticmethod
    def encode_to_jpeg(frame: np.ndarray, quality: int = 85) -> bytes:
        """Encodes frame into in-memory JPEG byte buffer."""
        encode_param = [int(cv2.IMWRITE_JPEG_QUALITY), quality]
        success, buffer = cv2.imencode('.jpg', frame, encode_param)
        if not success:
            raise ValueError("Failed to encode frame to JPEG format")
        return buffer.tobytes()

visualizer = SnapshotVisualizer()
