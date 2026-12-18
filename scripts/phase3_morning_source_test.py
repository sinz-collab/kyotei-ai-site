import unittest
from phase3_morning_source import select
DATE="2026-12-19"
def row(sha, msg, stamp="2026-12-18T22:29:13Z", author="github-actions[bot]"):
    return {"sha":sha*40,"committer":{"login":author},"commit":{"message":msg,"committer":{"date":stamp}}}
class TestSource(unittest.TestCase):
    def test_recovers_after_failed_run(self):
        self.assertEqual(select([row("a","data: add validated BOATERS fields for "+DATE)],DATE),"a"*40)
    def test_ignores_live_and_untrusted(self):
        self.assertEqual(select([row("b","LIVE update"),row("c","data: fill missing official predictions for "+DATE,author="unknown"),row("a","data: publish validated official cards for "+DATE)],DATE),"a"*40)
    def test_same_jst_date_only(self):
        self.assertEqual(select([row("a","data: fill missing official predictions for "+DATE,"2026-12-18T14:59:59Z")],DATE),"")
    def test_newest(self):
        self.assertEqual(select([row("a","data: fill missing official predictions for "+DATE,"2026-12-18T22:20:00Z"),row("b","data: add validated BOATERS fields for "+DATE)],DATE),"b"*40)
    def test_no_candidate(self):
        self.assertEqual(select([],DATE),"")
if __name__=="__main__":unittest.main()
