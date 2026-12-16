import unittest
from datetime import datetime
from phase3_five_morning import before_first, JST, COMMANDS

class MorningGateTest(unittest.TestCase):
    def setUp(self):
        self.now=datetime(2026,12,16,8,0,tzinfo=JST)
        self.payload={"date":"2026-12-16","races":[{"race":i,"deadline":"09:00"} for i in range(1,13)]}
    def test_future(self):
        self.assertTrue(before_first(self.payload,self.now))
    def test_equal_deadline(self):
        self.assertFalse(before_first(self.payload,self.now.replace(hour=9)))
    def test_old(self):
        self.payload["date"]="2026-12-15"
        self.assertFalse(before_first(self.payload,self.now))
    def test_missing(self):
        self.payload["races"].pop()
        self.assertFalse(before_first(self.payload,self.now))
    def test_invalid(self):
        self.payload["races"][5]["deadline"]="unknown"
        self.assertFalse(before_first(self.payload,self.now))
    def test_only_five(self):
        self.assertEqual(set(COMMANDS),{"karatsu","fukuoka","biwako","omura","shimonoseki"})

if __name__=="__main__":
    unittest.main()
