import os
import sys
import time
import unittest

AI_WORKER_DIR = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
if AI_WORKER_DIR not in sys.path:
    sys.path.insert(0, AI_WORKER_DIR)

from core.ppe_detector import PPEDetector
from core.rule_engine import ZoneRuleEngine, normalize_ppe_category
from core.tracker import TrackedWorkerState, WorkerTrackerManager


class TestRuleEngineAndTracker(unittest.TestCase):
    def test_missing_ppe_model_raises_clear_error(self):
        with self.assertRaises(FileNotFoundError) as ctx:
            PPEDetector(model_path="models/nonexistent_ppe_model.pt")
        self.assertIn("PPE_MODEL_PATH", str(ctx.exception))
    def test_ppe_synonym_normalization(self):
        self.assertEqual(normalize_ppe_category("Hardhat"), "head_protection")
        self.assertEqual(normalize_ppe_category("Safety Helmet".replace("Safety ", "")), "head_protection")
        self.assertEqual(normalize_ppe_category("Safety Vest"), "vest")
        self.assertEqual(normalize_ppe_category("High-Vis Vest"), "vest")

    def test_compliance_and_cooldown(self):
        engine = ZoneRuleEngine(default_cooldown_seconds=15.0)
        track = TrackedWorkerState(track_id=1)

        # Missing both items -> first alert triggers
        res1 = engine.evaluate_compliance(
            worker_track=track,
            detected_gear=[],
            required_ppe=["Hardhat", "High-Vis Vest"],
            cooldown_seconds=15.0,
        )
        self.assertFalse(res1["is_compliant"])
        self.assertEqual(res1["missing_ppe"], ["Hardhat", "High-Vis Vest"])
        self.assertTrue(res1["should_dispatch_alert"])
        self.assertEqual(res1["severity"], "High")

        # Within cooldown -> alert suppressed
        res2 = engine.evaluate_compliance(
            worker_track=track,
            detected_gear=["Hardhat"],
            required_ppe=["Hardhat", "High-Vis Vest"],
            cooldown_seconds=15.0,
        )
        self.assertFalse(res2["is_compliant"])
        self.assertEqual(res2["missing_ppe"], ["High-Vis Vest"])
        self.assertFalse(res2["should_dispatch_alert"])

        # Compliant via synonyms
        res3 = engine.evaluate_compliance(
            worker_track=track,
            detected_gear=["Helmet", "Safety Vest"],
            required_ppe=["Hardhat", "High-Vis Vest"],
            cooldown_seconds=15.0,
        )
        self.assertTrue(res3["is_compliant"])
        self.assertEqual(res3["missing_ppe"], [])
        self.assertFalse(res3["should_dispatch_alert"])

    def test_tracker_temporal_smoothing_and_cleanup(self):
        manager = WorkerTrackerManager(track_ttl_seconds=0.05)
        state = manager.get_or_create(42)
        state.add_gear_observation(["Hardhat"])
        state.add_gear_observation(["Hardhat", "High-Vis Vest"])
        state.add_gear_observation(["Hardhat"])
        smoothed = state.get_smoothed_gear(threshold_ratio=0.5)
        self.assertIn("Hardhat", smoothed)
        self.assertNotIn("High-Vis Vest", smoothed)

        time.sleep(0.08)
        manager.cleanup_stale_tracks()
        self.assertNotIn(42, manager.active_tracks)

    
    def test_unsupported_ppe_is_not_reported_as_missing(self):
        engine = ZoneRuleEngine(default_cooldown_seconds=15.0)
        track = TrackedWorkerState(track_id=10)

        result = engine.evaluate_compliance(
            worker_track=track,
            detected_gear=["Hardhat", "Safety Vest"],
            required_ppe=["Hardhat", "Safety Vest", "Safety Goggles"],
            cooldown_seconds=15.0,
        )

        self.assertTrue(result["is_compliant"])
        self.assertEqual(result["missing_ppe"], [])
        self.assertEqual(result["not_evaluated_ppe"], ["Safety Goggles"])
        self.assertEqual(result["compliance_status"], "UNEVALUATED")
        self.assertFalse(result["should_dispatch_alert"])


if __name__ == "__main__":
    unittest.main()
