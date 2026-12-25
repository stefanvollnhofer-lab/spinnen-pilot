"""Start: python -m unittest discover -s tests"""
import importlib.util
import unittest
from datetime import date, datetime, timedelta, timezone
from pathlib import Path

_f = Path(__file__).parents[1] / "custom_components" / "spinnen_pilot" / "logic.py"
_s = importlib.util.spec_from_file_location("logic", _f)
L = importlib.util.module_from_spec(_s)
_s.loader.exec_module(L)

T0 = datetime(2026, 12, 24, 12, 0, tzinfo=timezone(timedelta(hours=1)))
D = timedelta(days=1)
M = timedelta(minutes=1)


class Feeding(unittest.TestCase):
    def test_never_fed_is_not_due(self):
        self.assertIsNone(L.next_feeding([], {}))

    def test_interval_and_refusal(self):
        e = []
        L.add_entry(e, "feeding", T0 - 4 * D)
        self.assertEqual(L.next_feeding(e, {}), date(2026, 12, 24))
        L.add_entry(e, "refused", T0)
        self.assertEqual(L.next_feeding(e, {}), date(2026, 12, 25))

    def test_not_fed_asks_again_next_day(self):
        e = []
        L.add_entry(e, "skipped", T0)
        self.assertEqual(L.next_feeding(e, {}), date(2026, 12, 25))
        L.add_entry(e, "feeding", T0 - 2 * D)  # nachgetragen: normaler Abstand gilt wieder
        self.assertEqual(L.next_feeding(e, {}), date(2026, 12, 26))
        L.add_entry(e, "feeding", T0 + D)
        self.assertEqual(L.next_feeding(e, {}), date(2026, 12, 29))

    def test_interval_by_age(self):
        e = []
        L.add_entry(e, "feeding", T0)
        for stage, days in (("spiderling", 2), ("juvenile", 4), ("subadult", 5), ("adult", 6), ("unknown", 9)):
            self.assertEqual(L.next_feeding(e, {"stage": stage, "feed_days": 9}), T0.date() + days * D)
        self.assertEqual(L.feed_days(e, {"stage": "adult", "feed_auto": False, "feed_days": 9}), 9)
        L.add_entry(e, "moult", T0 - 30 * D, data={"instar": 6})
        self.assertEqual(L.stage(e, {}), "juvenile")
        self.assertEqual(L.grown(e, {"stage": "spiderling"}), "juvenile")
        self.assertIsNone(L.grown(e, {"stage": "adult"}))
        self.assertIsNone(L.grown(e, {}))

    def test_moult(self):
        e = []
        L.add_entry(e, "feeding", T0 - 9 * D)
        L.add_entry(e, "premoult", T0 - 5 * D, data={"on": True})
        self.assertTrue(L.in_premoult(e))
        self.assertIsNone(L.next_feeding(e, {}))
        L.add_entry(e, "moult", T0)
        self.assertFalse(L.in_premoult(e))
        self.assertEqual(L.next_feeding(e, {}), date(2026, 12, 27))

    def test_premoult_off(self):
        e = []
        L.add_entry(e, "premoult", T0 - D, data={"on": True})
        L.add_entry(e, "premoult", T0, data={"on": False})
        self.assertFalse(L.in_premoult(e))

    def test_instar_counts_on(self):
        e = []
        L.add_entry(e, "moult", T0 - 60 * D)
        self.assertIsNone(L.instar(e))
        L.add_entry(e, "moult", T0 - 30 * D, data={"instar": 6})
        L.add_entry(e, "moult", T0)
        self.assertEqual(L.instar(e), 7)

    def test_backdated_entry_is_sorted(self):
        e = []
        L.add_entry(e, "feeding", T0)
        L.add_entry(e, "feeding", T0 - 3 * D)
        self.assertEqual(L.last_ts(e, "feeding"), T0)


class Hints(unittest.TestCase):
    def test_two_refusals_suggest_premoult(self):
        e = []
        L.add_entry(e, "refused", T0 - 3 * D)
        L.add_entry(e, "feeding", T0 - 2 * D)
        L.add_entry(e, "refused", T0 - D)
        self.assertFalse(L.premoult_hint(e, {}))
        L.add_entry(e, "skipped", T0 - D / 2)
        L.add_entry(e, "refused", T0)
        self.assertTrue(L.premoult_hint(e, {}))
        self.assertFalse(L.premoult_hint(e, {"empty": True}))
        L.add_entry(e, "premoult", T0 + M, data={"on": True})
        self.assertFalse(L.premoult_hint(e, {}))

    def test_moult_gaps(self):
        e = []
        self.assertEqual(L.moult_gaps(e), [])
        for d in (90, 60, 25):
            L.add_entry(e, "moult", T0 - d * D)
        self.assertEqual(L.moult_gaps(e), [30, 35])

    def test_answer_from_notification(self):
        e = []
        self.assertFalse(L.answered(e, "feeding", T0))
        L.add_entry(e, "skipped", T0, data={"open": True})
        self.assertTrue(L.answered(e, "skipped", T0))
        self.assertFalse(L.answered(e, "feeding", T0))  # doch noch gefüttert
        self.assertEqual(L.followup(e, T0)["kind"], "skipped")
        self.assertIsNone(L.followup(e, T0 + 8 * D))
        L.add_entry(e, "feeding", T0 + M, "Goldfliegen")
        self.assertIsNone(L.followup(e, T0 + M))
        self.assertTrue(L.answered(e, "skipped", T0 + M))
        L.add_entry(e, "spray", T0)
        self.assertTrue(L.answered(e, "spray", T0 + 5 * M))
        self.assertFalse(L.answered(e, "spray", T0 + 45 * M))

    def test_spray_due_after_an_hour(self):
        c = L.Climate({})
        for m in (0, 15, 59):
            c.update(T0 + m * M, 25, 40, False)
        self.assertIn("dry", c.active)
        self.assertFalse(c.spray_due(T0 + 59 * M))
        self.assertTrue(c.spray_due(T0 + 60 * M))
        c.update(T0 + 61 * M, 25, 40, True)  # besprüht
        self.assertFalse(c.spray_due(T0 + 61 * M))


class Stock(unittest.TestCase):
    today = T0.date()

    def item(self, **o):
        return {"food": "Goldfliegen", "count": 10, "per": 1, "bought": "2026-12-24", "keep_days": None, "counted": (T0 - D).isoformat(), **o}

    def spider(self, *fed, **cfg):
        e = []
        for days, text in fed:
            L.add_entry(e, "feeding", T0 + days * D, text)
        return e, {"feed_auto": False, "feed_days": 2, **cfg}

    def test_counts_only_this_food_since_counting(self):
        s = [self.spider((-5, "Goldfliegen"), (0, "goldfliegen, halb"), (1, "Heimchen")), self.spider((0, "Goldfliegen"))]
        r = L.stock_state([self.item(per=2)], s, self.today)
        self.assertEqual((r["items"][0]["left"], r["week"], r["days"], r["low"]), (6, 7.0, 3, True))
        self.assertEqual(r["text"], "Das Futter reicht noch etwa 3 Tage.")

    def test_shelf_life(self):
        s = [self.spider()]
        self.assertEqual(L.stock_state([self.item(count=100, keep_days=9)], s, self.today)["days"], 10)
        self.assertEqual(L.stock_state([self.item(count=None, keep_days=20)], s, self.today)["days"], 21)
        r = L.stock_state([self.item(keep_days=9, bought="2026-12-01")], s, self.today)
        self.assertEqual((r["days"], r["items"][0]["over"], r["text"]), (0, True, "Der Futtervorrat ist aufgebraucht."))

    def test_several_foods_oldest_first(self):
        a, b = self.item(count=5, keep_days=9), self.item(food="Heimchen", count=5)
        self.assertEqual(L.stock_state([b, a], [self.spider()], self.today)["days"], 20)

    def test_nothing_to_say(self):
        self.assertEqual(L.stock_state([], [self.spider()], self.today)["days"], None)
        r = L.stock_state([self.item()], [self.spider(empty=True)], self.today)
        self.assertEqual((r["days"], r["low"], r["text"]), (None, False, ""))


class Spray(unittest.TestCase):
    def test_jump(self):
        d = L.SprayDetector(8)
        self.assertFalse(d.feed(55, T0))
        self.assertTrue(d.feed(64, T0 + 10 * M))
        self.assertFalse(d.feed(65, T0 + 11 * M))

    def test_steps_within_five_minutes(self):
        d = L.SprayDetector(8)
        self.assertEqual([d.feed(v, T0 + i * M) for i, v in enumerate((55, 58, 61, 63.5))], [False, False, False, True])

    def test_slow_rise_is_no_spray(self):
        d = L.SprayDetector(8)
        self.assertFalse(any(d.feed(50 + i, T0 + 3 * i * M) for i in range(25)))

    def test_long_gap(self):
        d = L.SprayDetector(8)
        d.feed(50, T0)
        self.assertFalse(d.feed(70, T0 + 45 * M))


class Warn(unittest.TestCase):
    cfg = {"temp_entity": "t", "hum_entity": "h"}

    def test_cold_after_15_min_with_hysteresis(self):
        c = L.Climate(self.cfg)
        self.assertEqual(c.update(T0, 19, 55, False), [])
        self.assertEqual(c.update(T0 + 15 * M, 19, 55, False), ["Zu kalt: 19,0 °C"])
        self.assertEqual(c.update(T0 + 16 * M, 20.1, 55, False), [])
        self.assertIn("cold", c.active)
        c.update(T0 + 17 * M, 20.5, 55, False)
        self.assertEqual(c.active, {})

    def test_spray_pause_silences_only_humidity(self):
        c = L.Climate(self.cfg)
        c.update(T0, 32, 90, True)
        c.update(T0 + 70 * M, 32, 90, True)
        self.assertEqual(list(c.active), ["hot"])
        c.update(T0 + 181 * M, 32, 90, False)
        self.assertEqual(list(c.active), ["hot", "wet"])

    def test_sensor_lost(self):
        c = L.Climate(self.cfg)
        c.update(T0, None, 55, False)
        c.update(T0 + 15 * M, None, 55, False, hum_age=400)
        self.assertEqual(set(c.active), {"temp_sensor", "hum_sensor"})

    def test_empty(self):
        e = []
        L.add_entry(e, "feeding", T0 - 9 * D)
        self.assertIsNone(L.next_feeding(e, {"empty": True}))
        self.assertEqual(L.state_of({}, False, None, T0.date(), True), "empty")

    def test_look(self):
        names = {"2.2 N. Florida": "northFlorida", "3.2 Apalachicola": "apalachicola", "1.2 Andros": "bahama",
                 "2.3 Bahoruco": "bahoruco", "1.3 Soroa": "soroa"}
        self.assertEqual({n: L.look(n, {}) for n in names}, names)
        self.assertEqual(L.look("1.2 Andros", {"sex": "male"}), "black")
        self.assertEqual(L.look("1.2 Andros", {"sex": "male", "color": "grey"}), "grey")

    def test_state(self):
        t = T0.date()
        self.assertEqual(L.state_of({}, False, None, t), "ok")
        self.assertEqual(L.state_of({}, False, t, t), "hungry")
        self.assertEqual(L.state_of({}, True, None, t), "premoult")
        self.assertEqual(L.state_of({"cold": "x"}, True, t, t), "warning")


if __name__ == "__main__":
    unittest.main()
