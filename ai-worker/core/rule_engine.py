import time
from typing import List, Dict, Any, Tuple
from core.tracker import TrackedWorkerState
from utils.logger import logger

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

# PPE categories supported by the currently loaded YOLO model
SUPPORTED_PPE_CATEGORIES = {
    "head_protection",
    "vest",
    "mask",
}

def normalize_ppe_category(item_name: str) -> str:
    cleaned = item_name.strip().lower()
    return PPE_SYNONYMS.get(cleaned, cleaned)

class ZoneRuleEngine:
    """
    Evaluates worker PPE compliance against mandatory zone requirements
    and enforces anti-spam deduplication cooldowns.
    """

    def __init__(self, default_cooldown_seconds: float = 15.0):
        self.default_cooldown_seconds = default_cooldown_seconds

    
    def evaluate_compliance(
        self,
        worker_track: TrackedWorkerState,
        detected_gear: List[str],
        required_ppe: List[str],
        cooldown_seconds: float = 15.0
    ) -> Dict[str, Any]:
        """
        Determines compliance for a tracked person.

        Returns:
            Compliance status, missing PPE, unevaluated PPE,
            and whether an alert should be dispatched.
        """
        if not required_ppe:
            # Baseline industrial safety requirements
            required_ppe = ["Hardhat", "High-Vis Vest"]

        # Normalize detected PPE
        detected_normalized = [g.strip().lower() for g in detected_gear]
        detected_categories = [
            normalize_ppe_category(g) for g in detected_gear
        ]

        missing_items = []
        not_evaluated_items = []

        for req in required_ppe:
            req_clean = req.strip()
            req_lower = req_clean.lower()
            req_category = normalize_ppe_category(req_clean)

            # Skip PPE unsupported by the current YOLO model
            if req_category not in SUPPORTED_PPE_CATEGORIES:
                not_evaluated_items.append(req_clean)
                continue

            # Check whether detected PPE satisfies the requirement
            match_found = (
                req_category in detected_categories
                or any(
                    req_lower in d or d in req_lower
                    for d in detected_normalized
                )
            )

            if not match_found:
                missing_items.append(req_clean)

        is_compliant = len(missing_items) == 0

        # Determine final compliance status
        if missing_items:
            compliance_status = "UNSAFE"
        elif not_evaluated_items:
            compliance_status = "UNEVALUATED"
        else:
            compliance_status = "SAFE"

        # No violation alert when supported PPE requirements pass
        if not missing_items:
            return {
                "is_compliant": True,
                "missing_ppe": [],
                "not_evaluated_ppe": not_evaluated_items,
                "compliance_status": compliance_status,
                "should_dispatch_alert": False,
                "severity": "Low"
            }

        # Determine severity based on critical missing items
        severity = (
            "High"
            if any(
                normalize_ppe_category(m) == "head_protection"
                or normalize_ppe_category(m) == "vest"
                for m in missing_items
            )
            else "Medium"
        )

        # Check anti-spam cooldown window
        now = time.time()
        time_since_last = now - worker_track.last_violation_timestamp
        should_dispatch = False

        if time_since_last >= cooldown_seconds:
            should_dispatch = True
            worker_track.last_violation_timestamp = now

            logger.warning(
                f"🚨 [Violation Flagged] Track #{worker_track.track_id} "
                f"(Employee: {worker_track.employee_name or worker_track.employee_id or 'Unregistered'}) "
                f"Missing: {missing_items}"
            )

        return {
            "is_compliant": False,
            "missing_ppe": missing_items,
            "not_evaluated_ppe": not_evaluated_items,
            "compliance_status": compliance_status,
            "should_dispatch_alert": should_dispatch,
            "severity": severity
        }

# Global singleton rule engine
rule_engine = ZoneRuleEngine()
