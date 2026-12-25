"""Regeln des Spinnen-Pilot: Tagebuch, Fütterung, Häutung, Sprüherkennung, Warnungen.

Reines Python ohne Home Assistant, damit es am PC testbar ist (tests/test_logic.py).
Tagebuch und Warnbuch gehen auf Aquaterra Pilot von Teschler193 zurück (MIT, siehe LICENSE).
"""
from __future__ import annotations

import re
import uuid
from collections import deque
from datetime import date, datetime, timedelta
from typing import Any

DOMAIN = "spinnen_pilot"

KINDS = {
    "feeding": "Gefüttert",
    "refused": "Futter verweigert",
    "skipped": "Nicht gefüttert",
    "spray": "Besprüht",
    "moult": "Gehäutet",
    "premoult": "Häutungsruhe",
    "cocoon": "Kokon",
    "cleaning": "Gereinigt",
    "substrate": "Substrat geprüft",
    "note": "Notiz",
}

DEFAULTS: dict[str, Any] = {
    "empty": False,
    "species": "Phidippus regius",
    "sex": "unknown",
    "stage": "unknown",
    "color": "auto",
    "temp_low": 20,
    "temp_high": 30,
    "hum_low": 45,
    "hum_high": 75,
    "spray_detect": True,
    "spray_rise": 8,
    "spray_pause_h": 3,
    "feed_auto": True,
    "feed_days": 4,
    "moult_wait_days": 3,
    "foods": "Fruchtfliegen, Goldfliegen, Heimchen, Wachsmotten",
    "remind_at": "18:00:00",
    "notify": [],
}

ALARM_MIN = 15  # so lange muss ein Wert außerhalb liegen
HUM_HIGH_MIN = 60  # zu feucht erst nach einer Stunde
SENSOR_MIN = 15  # Sensor nicht erreichbar
STALE_MIN = 360  # Sensor meldet sich nicht mehr
SPRAY_WINDOW = timedelta(minutes=5)
SPRAY_MAX_GAP = timedelta(minutes=30)  # selten meldende Sensoren: Sprung zum letzten Wert zählt so lange
SPRAY_AGAIN = timedelta(minutes=60)  # in dieser Zeit kein zweiter automatischer Eintrag
MAX_SPRAY = 400
# Typische Weibchen je Lokalform, erkannt am Namen. Männchen sind bei allen Formen schwarz-weiß.
FORMS = (("apalachicola", "apalachicola"), ("bah?oru[ck]o", "bahoruco"), ("soroa", "soroa"),
         ("florida", "northFlorida"), ("bahama|andros", "bahama"))
MAX_OTHER = 3000
STAGES = ("spiderling", "juvenile", "subadult", "adult")
# Tage zwischen zwei Fütterungen. Pflegeanleitungen nennen: Spiderling 1–4, Jungtier 4–7, Adult 3–7 Tage.
# Subadult ist dazwischen geschätzt, dazu gibt es keine eigene Angabe. Quellen: README.md
FEED_BY_STAGE = {"spiderling": 2, "juvenile": 4, "subadult": 5, "adult": 6}


def opt(cfg: dict[str, Any], key: str) -> Any:
    value = cfg.get(key)
    return DEFAULTS.get(key) if value is None else value


def look(name: str, cfg: dict[str, Any]) -> str:
    """Farbe im Bild: fest eingestellt, sonst nach Geschlecht und Lokalform."""
    if opt(cfg, "color") != "auto":
        return opt(cfg, "color")
    if opt(cfg, "sex") == "male":
        return "black"
    form = next((f for pattern, f in FORMS if re.search(pattern, name, re.IGNORECASE)), None)
    return form or ("grey", "orange", "brown")[sum(map(ord, name)) % 3]


# ---------------------------------------------------------------- Tagebuch
def parse_ts(value: Any) -> datetime | None:
    try:
        ts = datetime.fromisoformat(str(value))
    except ValueError:
        return None
    return ts if ts.tzinfo else None


def add_entry(entries: list[dict], kind: str, ts: datetime, text: str = "", data: dict | None = None,
              entry_id: str | None = None) -> dict:
    """Eintrag einsortieren (auch nachgetragene) und alte Sprüheinträge begrenzen."""
    if kind not in KINDS:
        raise ValueError(kind)
    entry: dict[str, Any] = {"id": entry_id or uuid.uuid4().hex[:12], "ts": ts.isoformat(), "kind": kind, "text": text}
    if data:
        entry["data"] = data
    entries.append(entry)
    entries.sort(key=lambda e: parse_ts(e["ts"]).timestamp())
    spray = [e for e in entries if e["kind"] == "spray"][:-MAX_SPRAY]
    other = [e for e in entries if e["kind"] not in ("spray", "moult")][:-MAX_OTHER]  # Häutungen bleiben immer
    drop = {e["id"] for e in spray + other}
    if drop:
        entries[:] = [e for e in entries if e["id"] not in drop]
    return entry


def last(entries: list[dict], *kinds: str) -> dict | None:
    return next((e for e in reversed(entries) if e["kind"] in kinds), None)


def last_ts(entries: list[dict], *kinds: str) -> datetime | None:
    e = last(entries, *kinds)
    return parse_ts(e["ts"]) if e else None


# ---------------------------------------------------------------- Häutung und Futter
def in_premoult(entries: list[dict]) -> bool:
    """Häutungsruhe: eingeschaltet und seither weder beendet noch gehäutet."""
    e = last(entries, "premoult", "moult")
    return bool(e and e["kind"] == "premoult" and (e.get("data") or {}).get("on"))


def instar(entries: list[dict]) -> int | None:
    """Fresshaut: letzte eingetragene Nummer plus die Häutungen danach ohne Nummer."""
    value: int | None = None
    for e in entries:
        if e["kind"] != "moult":
            continue
        n = (e.get("data") or {}).get("instar")
        if n is not None:
            value = int(n)
        elif value is not None:
            value += 1
    return value


def stage_from_instar(n: int | None) -> str:
    """Grobe Zuordnung. Ausgewachsen lässt sich an der Fresshaut nicht ablesen, das trägt der Halter ein."""
    if n is None:
        return "unknown"
    return "spiderling" if n <= 3 else "juvenile" if n <= 6 else "subadult"


def stage(entries: list[dict], cfg: dict[str, Any]) -> str:
    """Alter: wie eingestellt, sonst aus der Fresshaut."""
    value = opt(cfg, "stage")
    return value if value in STAGES else stage_from_instar(instar(entries))


def feed_days(entries: list[dict], cfg: dict[str, Any]) -> int:
    """Abstand nach Alter; ohne bekanntes Alter oder auf Wunsch die feste Zahl aus den Einstellungen."""
    auto = FEED_BY_STAGE.get(stage(entries, cfg)) if opt(cfg, "feed_auto") else None
    return auto or int(opt(cfg, "feed_days"))


def grown(entries: list[dict], cfg: dict[str, Any]) -> str | None:
    """Neues Alter, wenn die Spinne laut Fresshaut aus dem eingestellten herausgewachsen ist."""
    now, by_instar = opt(cfg, "stage"), stage_from_instar(instar(entries))
    if now in STAGES and by_instar in STAGES and STAGES.index(by_instar) > STAGES.index(now):
        return by_instar
    return None


def next_feeding(entries: list[dict], cfg: dict[str, Any]) -> date | None:
    """Tag der nächsten Fütterung. None: noch nie eingetragen oder Häutungsruhe."""
    fed = last_ts(entries, "feeding")
    missed = last_ts(entries, "refused", "skipped")  # „Gefüttert? Nein“: am nächsten Tag wieder fragen
    if (fed is None and missed is None) or in_premoult(entries) or opt(cfg, "empty"):
        return None
    due = fed.date() + timedelta(days=feed_days(entries, cfg)) if fed else missed.date()
    if missed and (fed is None or missed > fed):
        due = max(due, missed.date() + timedelta(days=1))
    moult = last_ts(entries, "moult")
    if moult:
        due = max(due, moult.date() + timedelta(days=int(opt(cfg, "moult_wait_days"))))
    return due


# ---------------------------------------------------------------- Besprühen
class SprayDetector:
    """Erkennt einen schnellen Anstieg der Luftfeuchte."""

    def __init__(self, rise: float) -> None:
        self.rise = rise
        self._seen: deque[tuple[datetime, float]] = deque()

    def reset(self) -> None:
        self._seen.clear()

    def feed(self, value: float, now: datetime) -> bool:
        while len(self._seen) > 1 and now - self._seen[0][0] > SPRAY_WINDOW:
            self._seen.popleft()
        if self._seen and now - self._seen[0][0] > SPRAY_MAX_GAP:
            self._seen.clear()
        low = min((v for _, v in self._seen), default=value)
        self._seen.append((now, value))
        if value - low >= self.rise:
            self._seen.clear()
            self._seen.append((now, value))
            return True
        return False


def spray_pause_until(entries: list[dict], cfg: dict[str, Any]) -> datetime | None:
    ts = last_ts(entries, "spray")
    return ts + timedelta(hours=float(opt(cfg, "spray_pause_h"))) if ts else None


# ---------------------------------------------------------------- Warnungen
class Climate:
    """Aktive Warnungen als {Schlüssel: Text}. Nach dem Besprühen ruhen nur die Feuchte-Warnungen."""

    def __init__(self, cfg: dict[str, Any]) -> None:
        self.cfg = cfg
        self.active: dict[str, str] = {}
        self._since: dict[str, datetime] = {}

    def _held(self, key: str, cond: bool, now: datetime, minutes: float) -> bool:
        if not cond:
            self._since.pop(key, None)
            return False
        return now - self._since.setdefault(key, now) >= timedelta(minutes=minutes)

    def update(self, now: datetime, temp: float | None, hum: float | None, paused: bool,
               temp_age: float | None = None, hum_age: float | None = None) -> list[str]:
        """Neu berechnen; gibt die Texte der neu dazugekommenen Warnungen zurück."""
        c = self.cfg
        out: dict[str, str] = {}

        def limit(key: str, value: float | None, bound: float, above: bool, minutes: float, text: str,
                  back: float, quiet: bool = False) -> None:
            # aktive Warnung erst wieder löschen, wenn der Wert etwas im grünen Bereich ist
            edge = back if key in self.active else 0.0
            bad = value is not None and (value > bound - edge if above else value < bound + edge)
            if self._held(key, bad, now, minutes) and not quiet:
                out[key] = text

        def de(value: float | None) -> str:
            return "–" if value is None else f"{value:.1f}".replace(".", ",")

        limit("cold", temp, float(opt(c, "temp_low")), False, ALARM_MIN, f"Zu kalt: {de(temp)} °C", 0.3)
        limit("hot", temp, float(opt(c, "temp_high")), True, ALARM_MIN, f"Zu heiß: {de(temp)} °C", 0.3)
        limit("dry", hum, float(opt(c, "hum_low")), False, ALARM_MIN, f"Zu trocken: {de(hum)} %", 1, paused)
        limit("wet", hum, float(opt(c, "hum_high")), True, HUM_HIGH_MIN, f"Zu feucht: {de(hum)} %", 1, paused)
        for key, name, configured, value, age in (
            ("temp_sensor", "Temperatursensor", c.get("temp_entity"), temp, temp_age),
            ("hum_sensor", "Feuchtesensor", c.get("hum_entity"), hum, hum_age),
        ):
            if self._held(key, bool(configured) and value is None, now, SENSOR_MIN):
                out[key] = f"{name} liefert keine Werte"
            elif configured and age is not None and age >= STALE_MIN:
                out[key] = f"{name} hat sich seit {round(age / 60)} Stunden nicht gemeldet"
        new = [t for k, t in out.items() if k not in self.active]
        self.active = out
        return new


def state_of(warnings: dict[str, str], premoult: bool, due: date | None, today: date, empty: bool = False) -> str:
    if empty:
        return "empty"
    if warnings:
        return "warning"
    if premoult:
        return "premoult"
    if due is not None and due <= today:
        return "hungry"
    return "ok"
