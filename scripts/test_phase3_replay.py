import json
import tempfile
import unittest
from pathlib import Path

from phase3_replay import eligible_raw, diff, category, commands, prediction

class ReplayTest(unittest.TestCase):
    def test_cutoff_excludes_results_and_late_raw(self):
        with tempfile.TemporaryDirectory() as tmp:
            base=Path(tmp); raw=base/"live_raw"; raw.mkdir()
            item={"date":"2026-12-15","venue":"fukuoka","race":12,"expected_committed_at":"2026-12-15T07:20:54+00:00"}
            pre={"races":[{"race":12,"deadline":"16:22"}]}
            for name,t in [("direct","16:10:00"),("exhibition","16:20:54"),("odds","16:22:01"),("result","16:10:00")]:
                (raw/f"{name}.json").write_text(json.dumps({"date":item["date"],"venue":item["venue"],"race_no":12,"fetched_at":f"2026-12-15T{t}+09:00"}))
            _, selected, excluded=eligible_raw(base,item,pre)
            self.assertEqual(set(selected),{"direct.json"})
            self.assertEqual(excluded["result.json"],"not_prediction_input")
            self.assertEqual(excluded["exhibition.json"],"at_or_after_cutoff")
    def test_diff_preserves_diagnostics_and_ticket_changes(self):
        a={"generatedAt":"old","prediction":{"win":{"1":1},"tickets":[1],"diagnostics":{"a":1}}}
        b={"generatedAt":"new","prediction":{"win":{"1":2},"tickets":[2],"diagnostics":{"a":2}}}
        self.assertEqual({category(x) for x in diff(a,b)},{"timestamp_metadata","probability","tickets","other_including_diagnostics"})
    def test_forecast_audit_distinguishes_post_race_fields(self):
        self.assertEqual(category(("prediction","prediction_history","live","length")),"prediction_history")
        self.assertEqual(category(("prediction","resultEvaluation","result")),"result_evaluation")
        self.assertEqual(category(("prediction","tickets","0","odds")),"odds")
        self.assertEqual(category(("prediction","flyPrediction","headFlyProbability")),"other_including_diagnostics")
    def test_preds_mapping_is_included(self):
        self.assertEqual(prediction({"races":[{"race":12}],"preds":{"12":{"win":1}}},12),{"preds":{"win":1}})
    def test_all_venues_have_commands(self):
        from phase3_replay import VENUES
        root=Path("/tmp/data-repo")
        for v in VENUES:
            self.assertTrue(commands(v,"2026-12-15",12,root/"data", root/"live"/"12",root,root))

if __name__=="__main__":
    unittest.main()
