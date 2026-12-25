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


class Breeding(unittest.TestCase):
    def test_steps(self):
        e, day = [], T0.date()
        self.assertIsNone(L.breeding(e, day))
        L.add_entry(e, "mating", T0, "2.1 Bahama")
        b = L.breeding(e, day)
        self.assertEqual((b["step"], b["next"], b["from"], b["to"], b["todo"]), ("mating", "cocoon", "2027-01-07", "2027-02-04", ""))
        self.assertIn("möglich", L.breeding(e, day + 14 * D)["todo"])
        self.assertIn("Noch kein Kokon", L.breeding(e, day + 43 * D)["todo"])
        L.add_entry(e, "cocoon", T0 + 20 * D)
        day += 20 * D
        self.assertEqual(L.breeding(e, day)["partner"], "2.1 Bahama")
        self.assertEqual([L.breeding(e, day + n * D)["todo"][:9] for n in (0, 7, 21, 43)], ["", "Kleine Fr", "Die Jungt", "Noch kein"])
        L.add_entry(e, "hatch", T0 + 45 * D, "80")
        self.assertEqual(L.breeding(e, T0.date() + 45 * D)["next"], "split")
        self.assertIn("einzeln", L.breeding(e, T0.date() + 52 * D)["todo"])
        L.add_entry(e, "split", T0 + 53 * D)
        self.assertEqual((L.breeding(e, day)["next"], L.breeding(e, day)["todo"]), (None, ""))
        L.add_entry(e, "breed_end", T0 + 54 * D)
        self.assertIsNone(L.breeding(e, day))

    def test_cocoon_without_mating(self):
        e = []
        L.add_entry(e, "cocoon", T0)
        self.assertFalse(L.breeding(e, T0.date())["mated"])

    def test_guarding_is_not_premoult(self):
        e = []
        L.add_entry(e, "cocoon", T0)
        for i in (1, 2):
            L.add_entry(e, "refused", T0 + i * D)
        self.assertFalse(L.premoult_hint(e, {}))


class Holiday(unittest.TestCase):
    plan = {"from": "2026-12-27", "to": "2027-01-03", "spray": 3, "note": ""}

    def test_plan(self):
        a, b, c = [], [], []
        L.add_entry(a, "feeding", T0 - D)  # fällig am 27.
        L.add_entry(b, "feeding", T0 - 9 * D)  # überfällig: gleich am ersten Tag
        L.add_entry(c, "feeding", T0)
        L.add_entry(c, "premoult", T0, data={"on": True})
        r = L.holiday_days(self.plan, [("a", a, {}), ("b", b, {"stage": "adult"}), ("c", c, {}), ("d", [], {}), ("e", a, {"empty": True})])
        self.assertEqual({d["date"][5:]: d["feed"] for d in r["days"] if d["feed"]}, {"12-27": ["a", "b"], "12-31": ["a"], "01-02": ["b"]})
        self.assertEqual([d["date"][5:] for d in r["days"] if d["spray"]], ["12-27", "12-30", "01-02"])
        self.assertEqual((r["rest"], r["unknown"]), (["c"], ["d"]))

    def test_plan_stays_the_same_and_misses_only_open_days(self):
        e = []
        L.add_entry(e, "feeding", T0 - D)
        self.assertEqual(L.holiday_missing(self.plan, "a", e, {}, date(2026, 12, 30)), [date(2026, 12, 27)])
        L.add_entry(e, "feeding", T0 + 4 * D)  # am 28. selbst eingetragen
        self.assertEqual(L.holiday_missing(self.plan, "a", e, {}, date(2027, 1, 5)), [date(2026, 12, 27), date(2026, 12, 31)])
        L.add_entry(e, "skipped", T0 + 7 * D)
        self.assertEqual(L.holiday_missing(self.plan, "a", e, {}, date(2027, 1, 5)), [date(2026, 12, 27)])

    def test_active(self):
        self.assertEqual([L.holiday_active(self.plan, date(2026, 12, 26) + n * D) for n in (0, 1, 8, 9)], [False, True, True, False])
        self.assertFalse(L.holiday_active(None, T0.date()))

    def test_breeding_in_plan(self):
        e = []
        L.add_entry(e, "cocoon", T0 - 15 * D)
        r = L.holiday_days({**self.plan, "spray": 0}, [("a", e, {})])
        self.assertEqual(r["days"], [{"date": "2026-12-30", "feed": [], "spray": False, "breed": [{"key": "a", "next": "hatch"}]}])

    def test_trips(self):
        ev = lambda a, b, t: {"start": a, "end": b, "summary": t}
        found, lone = L.trips({"calendar.a": [
            ev("2027-02-01", "2027-02-08", "Urlaub Kroatien"), ev("2027-02-08T10:00:00+01:00", "2027-02-10T12:00:00+01:00", "Hotel Wien"),
            ev("2027-01-01", "2027-01-04", "👨‍👧‍👦 Kinder-Wochenende"), ev("2027-01-05", "2027-01-06", "Urlaub beantragen"),
            ev("2027-01-05", "2027-01-09", "Urlaubsvertretung"), ev("2027-01-05", "2027-01-09", "Preise vergleichen"),
            ev("2027-01-05", "2027-01-09", "Urlaub zu Hause"), ev("2027-01-20", "2027-01-21", "Ausflug"), ev("x", None, "Reise")],
            "calendar.b": [ev("2027-02-03", "2027-02-05", "Dienstreise"), ev("2027-03-01T14:00:00+01:00", "2027-03-01T17:00:00+01:00", "Flug nach Athen"),
                           ev("2027-03-08T14:00:00+01:00", "2027-03-08T17:00:00+01:00", "Rückflug"), ev("2027-06-01T14:00:00+02:00", "2027-06-01T17:00:00+02:00", "Flug nach Rom")]})
        self.assertEqual([(t["from"], t["to"], t["title"], t["calendars"]) for t in found], [
            ("2027-02-01", "2027-02-10", "Urlaub Kroatien", ["calendar.a", "calendar.b"]), ("2027-03-01", "2027-03-08", "Flug nach Athen", ["calendar.b"])])
        self.assertEqual(lone, [{"title": "Flug nach Rom", "date": "2027-06-01"}])

    def test_calendar_plan(self):
        trip = lambda a, b, t="Reise": {"from": a, "to": b, "title": t, "calendars": ["c"]}
        go = lambda plan, found, day, skip=(), read=("c",): L.calendar_plan(plan, found, list(skip), date.fromisoformat(day), 2, set(read))
        t = trip("2027-02-01", "2027-02-07")
        p = go(None, [t], "2027-01-10")
        self.assertEqual(p, {**t, "spray": 2, "note": "", "auto": True})
        self.assertEqual(go(p, [t], "2027-01-10"), p)
        self.assertEqual(go(p, [trip("2027-03-01", "2027-03-07")], "2027-01-10")["from"], "2027-03-01")  # verschoben
        self.assertIsNone(go(p, [], "2027-01-10"))  # gelöscht
        self.assertEqual(go(p, [], "2027-01-10", read=()), p)  # Kalender nicht lesbar
        self.assertEqual(go(p, [], "2027-02-03"), p)  # läuft schon
        self.assertEqual(go(p, [trip("2027-01-31", "2027-02-09")], "2027-02-03"), {**p, "to": "2027-02-09"})
        self.assertIsNone(go(None, [t], "2027-01-10", [{"from": "2027-02-01", "to": "2027-02-03"}]))
        self.assertEqual(go(self.plan, [trip("2027-01-02", "2027-01-08")], "2026-12-28"), self.plan)  # von Hand: bleibt
        self.assertEqual(go(None, [trip("2027-01-08", "2027-01-15")], "2027-01-10")["from"], "2027-01-10")
        self.assertEqual(go(p, [trip("2027-02-20", "2027-02-25", "B")], "2027-02-10"), p)  # erst abschließen
        self.assertEqual(go(p, [trip("2027-02-20", "2027-02-25", "B")], "2027-02-20")["title"], "B")

    def test_usual_spray_gap(self):
        e = []
        for d in (0, 2, 4, 7):
            L.add_entry(e, "spray", T0 - d * D)
        self.assertEqual(L.spray_every([e], T0.date()), 2)
        self.assertIsNone(L.spray_every([e[:2]], T0.date()))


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

    def test_frozen(self):
        self.assertIsNone(L.frozen_since([], T0))
        self.assertIsNone(L.frozen_since([T0 - 300 * M, T0 - 119 * M], T0))
        self.assertEqual(L.frozen_since([T0 - 300 * M, T0 - 120 * M], T0), T0 - 120 * M)
        self.assertIsNone(L.frozen_since([T0 - 300 * M], T0))
        c = L.Climate(self.cfg)
        c.update(T0, 35, 30, False)
        self.assertEqual(len(c.update(T0 + 15 * M, 35, 30, False)), 2)
        self.assertEqual(c.update(T0 + 120 * M, 35, 30, False, 500, 500, frozen=T0), [f"Seit {T0:%H:%M} Uhr keine neuen Messwerte"])
        self.assertEqual(list(c.active), ["frozen"])
        self.assertFalse(c.spray_due(T0 + 200 * M))

    def test_day_and_night(self):
        at = lambda h, m=0: T0.replace(hour=h, minute=m)
        self.assertEqual([L.temp_low_now({}, at(h)) for h in (7, 8, 9, 10, 19, 20, 0)], [18, 18, 18, 20, 20, 18, 18])
        self.assertEqual(L.temp_low_now({"temp_low": 15}, at(0)), 15)
        self.assertEqual([L.goal({}, t, at(12)) for t in (23.9, 24, 29, 29.1, None)], ["cool", "", "", "warm", ""])
        self.assertEqual(L.goal({}, 20, at(9)), "")
        day = T0.date().isoformat()
        self.assertEqual([L.phase({}, at(8)), L.phase({}, at(20)), L.phase({}, at(7) + D)], [f"{day} day", f"{day} night", f"{day} night"])
        shift = {"day_from": "18:00:00", "day_to": "02:00:00"}
        self.assertEqual([L.phase(shift, at(19)), L.phase(shift, at(1) + D), L.phase(shift, at(3) + D)], [f"{day} day", f"{day} day", f"{(T0 + D).date()} night"])
        r = {}
        self.assertEqual([L.add_range(r, "a", t) for t in (22, 22, 21, 25)], [True, False, True, True])
        self.assertEqual(r, {"a": [21, 25]})

    def test_round(self):
        e = []
        self.assertIsNone(L.next_feeding(e, {}))
        L.add_entry(e, "check", T0, data={"belly": "thin"})
        self.assertEqual(L.next_feeding(e, {}), T0.date())
        L.add_entry(e, "feeding", T0 + M)
        self.assertEqual(L.next_feeding(e, {}), (T0 + 4 * D).date())
        L.add_entry(e, "check", T0 + 2 * D, data={"belly": "thin"})
        self.assertEqual(L.next_feeding(e, {}), (T0 + 2 * D).date())
        L.add_entry(e, "refused", T0 + 2 * D + M)
        self.assertEqual(L.next_feeding(e, {}), (T0 + 3 * D).date())
        L.add_entry(e, "check", T0 + 3 * D, data={"belly": "full"})
        self.assertEqual(L.next_feeding(e, {}), (T0 + 4 * D).date())
        self.assertEqual(L.check_text("", False, False), "alles in Ordnung")
        self.assertEqual(L.check_text("thin", True, True), "Wasser gegeben, Futterreste entfernt, Hinterleib dünn")

    def test_care(self):
        t = {"id": "x", "kind": "cleaning", "name": "R", "days": 30, "since": (T0 - 30 * D).date().isoformat()}
        a, b, c = [], [], []
        L.add_entry(a, "cleaning", T0 - 10 * D)
        L.add_entry(b, "cleaning", T0 - 200 * D)
        L.add_entry(c, "cocoon", T0 - D)
        r = L.care_state(t, [("a", a, {}), ("b", b, {}), ("c", c, {}), ("d", [], {"empty": True})], T0.date())
        self.assertEqual((r["due"], r["is_due"], r["next"]), (["b"], True, T0.date().isoformat()))
        self.assertFalse(L.care_state({**t, "days": 0}, [("b", b, {})], T0.date())["is_due"])
        own = {"id": "y", "name": "L", "days": 7, "since": (T0 - 6 * D).date().isoformat()}
        self.assertEqual([L.care_state(own, [], (T0 + n * D).date())["is_due"] for n in (0, 1)], [False, True])

    def test_food_stats(self):
        e = []
        self.assertEqual(L.food_stats(e, T0.date()), {"fed": 0, "refused": 0, "gap": None, "foods": []})
        for d, k, text in ((100, "feeding", "Alt"), (12, "feeding", "Heimchen, klein"), (8, "refused", "heimchen"), (7, "feeding", ""), (2, "feeding", "Fliegen"), (1, "refused", "")):
            L.add_entry(e, k, T0 - d * D, text)
        self.assertEqual(L.food_stats(e, T0.date()), {"fed": 3, "refused": 2, "gap": 5.0, "foods": [
            {"food": "Heimchen", "fed": 1, "refused": 1}, {"food": "Fliegen", "fed": 1, "refused": 0}]})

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
