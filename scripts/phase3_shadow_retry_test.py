import unittest
from phase3_shadow_retry import decide, expected_names

def jobs(venue, first=1, conclusion="success"):
    return [dict(name=n,status="completed",conclusion=conclusion)
            for n in sorted(expected_names(venue,first))]

class TestRetry(unittest.TestCase):
    def test_waka_failed_while_omura_running(self):
        j=jobs("wakamatsu")+jobs("omura")
        next(x for x in j if x["name"].endswith("/ session"))["conclusion"]="failure"
        j[-1].update(status="in_progress",conclusion=None)
        self.assertEqual(decide(j,{"status":"in_progress"},"wakamatsu"),"failed")
        self.assertEqual(decide(j,{"status":"in_progress"},"omura"),"active")
    def test_other_failure_does_not_restart_success(self):
        j=jobs("wakamatsu",7)+jobs("omura",conclusion="failure")
        self.assertEqual(decide(j,{"status":"completed","conclusion":"failure"},"wakamatsu",7),"success")
    def test_first_second_are_independent(self):
        self.assertEqual(decide(jobs("wakamatsu",1),{"status":"in_progress"},"wakamatsu",7),"active")
    def test_pending_not_restarted(self):
        j=jobs("ashiya");j[0].update(status="queued",conclusion=None)
        self.assertEqual(decide(j,{},"ashiya"),"active")
    def test_early_dependency_failure(self):
        j=jobs("omura")[:1];j[0]["conclusion"]="failure"
        self.assertEqual(decide(j,{"status":"in_progress"},"omura"),"active")
        self.assertEqual(decide(j,{"status":"completed","conclusion":"failure"},"omura"),"failed")
    def test_cancel_before_creation(self):
        self.assertEqual(decide([],{"status":"completed","conclusion":"cancelled"},"ashiya"),"failed")
    def test_armed_but_never_launched(self):
        self.assertEqual(decide([],{"status":"completed","conclusion":"success"},"ashiya"),"failed")
    def test_skipped_is_not_failure(self):
        self.assertEqual(decide(jobs("ashiya",conclusion="skipped"),{"status":"completed","conclusion":"failure"},"ashiya"),"unknown")
    def test_duplicate_is_unknown(self):
        j=jobs("wakamatsu");self.assertEqual(decide(j+j,{},"wakamatsu"),"unknown")
    def test_timeout_is_retryable(self):
        self.assertEqual(decide(jobs("omura",conclusion="timed_out"),{},"omura"),"failed")
if __name__=="__main__":unittest.main()
