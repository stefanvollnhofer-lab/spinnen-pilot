"""Regeln des Spinnen-Pilot: Tagebuch, Fütterung, Häutung, Sprüherkennung, Warnungen.

Reines Python ohne Home Assistant, damit es am PC testbar ist (tests/test_logic.py).
Tagebuch und Warnbuch gehen auf Aquaterra Pilot von Teschler193 zurück (MIT, siehe LICENSE).
"""
from __future__ import annotations

import re
import uuid
from collections import deque
from datetime import date, datetime, time, timedelta
from typing import Any

DOMAIN = "spinnen_pilot"
HOLIDAY = f"{DOMAIN}_holiday"  # Ablage in hass.data
CARE = f"{DOMAIN}_care"

KINDS = {
    "feeding": "Gefüttert",
    "refused": "Futter verweigert",
    "skipped": "Nicht gefüttert",
    "spray": "Besprüht",
    "moult": "Gehäutet",
    "premoult": "Häutungsruhe",
    "mating": "Verpaart",
    "cocoon": "Kokon",
    "hatch": "Geschlüpft",
    "split": "Vereinzelt",
    "breed_end": "Zucht beendet",
    "cleaning": "Gereinigt",
    "substrate": "Substrat geprüft",
    "check": "Kontrolliert",
    "photo": "Foto",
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
    "temp_night": 18,
    "goal_low": 24,
    "goal_high": 29,
    "day_from": "08:00:00",
    "day_to": "20:00:00",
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
DRY_ASK_MIN = 60  # so lange zu trocken, dann fragt die App „Besprüht?“
STALE_MIN = 360  # Sensor meldet sich nicht mehr
FROZEN_MIN = 120  # beide Werte ändern sich so lange gar nicht: es kommt nichts Neues mehr an
FROZEN_SINGLE_MIN = 360  # dasselbe mit nur einem Sensor
WARM_UP = timedelta(hours=2)  # so lange darf es nach dem Einschalten der Lampen dauern
SPRAY_WINDOW = timedelta(minutes=5)
SPRAY_MAX_GAP = timedelta(minutes=30)  # selten meldende Sensoren: Sprung zum letzten Wert zählt so lange
SPRAY_AGAIN = timedelta(minutes=60)  # in dieser Zeit kein zweiter automatischer Eintrag
MAX_SPRAY = 400
MAX_CHECK = 120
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
    spray += [e for e in entries if e["kind"] == "check"][:-MAX_CHECK]
    other = [e for e in entries if e["kind"] not in ("spray", "moult", "check", "photo")][:-MAX_OTHER]  # Häutungen und Fotos bleiben immer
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
    thin = thin_since(entries)
    if (fed is None and missed is None and thin is None) or in_premoult(entries) or opt(cfg, "empty"):
        return None
    due = fed.date() + timedelta(days=feed_days(entries, cfg)) if fed else missed.date() if missed else thin
    if thin:
        due = min(due, thin)
    if missed and (fed is None or missed > fed):
        due = max(due, missed.date() + timedelta(days=1))
    moult = last_ts(entries, "moult")
    if moult:
        due = max(due, moult.date() + timedelta(days=int(opt(cfg, "moult_wait_days"))))
    return due


def thin_since(entries: list[dict]) -> date | None:
    """Tag der letzten Kontrolle, wenn der Hinterleib dünn war und seither nicht gefüttert wurde."""
    check, fed = last(entries, "check"), last_ts(entries, "feeding")
    if check is None or (check.get("data") or {}).get("belly") != "thin":
        return None
    ts = parse_ts(check["ts"])
    return ts.date() if fed is None or ts > fed else None


def check_text(belly: str, water: bool, leftovers: bool) -> str:
    """Rundgang als Text fürs Tagebuch."""
    parts = [water and "Wasser gegeben", leftovers and "Futterreste entfernt", {"thin": "Hinterleib dünn", "full": "Hinterleib prall"}.get(belly)]
    return ", ".join(p for p in parts if p) or "alles in Ordnung"


def premoult_hint(entries: list[dict], cfg: dict[str, Any]) -> bool:
    """Zweimal hintereinander verweigert: Häutungsruhe vorschlagen. Fressen, Häutung oder Häutungsruhe zählen neu."""
    if opt(cfg, "empty") or (last(entries, *BREED) or {}).get("kind") == "cocoon":  # bewacht ihren Kokon und frisst oft nicht
        return False
    count = 0
    for e in reversed(entries):
        if e["kind"] in ("feeding", "moult", "premoult"):
            break
        count += e["kind"] == "refused"
    return count >= 2


def moult_gaps(entries: list[dict]) -> list[int]:
    """Tage zwischen den letzten Häutungen, älteste zuerst, höchstens vier."""
    days = [parse_ts(e["ts"]).date() for e in entries if e["kind"] == "moult"]
    return [(b - a).days for a, b in zip(days, days[1:])][-4:]


def followup(entries: list[dict], now: datetime) -> dict | None:
    """Aus der Handymeldung beantwortet, Futter oder Grund fehlt noch."""
    e = last(entries, "feeding", "refused", "skipped")
    if e and (e.get("data") or {}).get("open") and now - parse_ts(e["ts"]) < timedelta(days=7):
        return {"id": e["id"], "kind": e["kind"]}
    return None


def answered(entries: list[dict], kind: str, now: datetime) -> bool:
    """Diese Antwort ist schon eingetragen (doppelt getippt oder in der App erledigt)."""
    if kind == "spray":
        ts = last_ts(entries, "spray")
        return bool(ts and now - ts < timedelta(minutes=30))
    ts = last_ts(entries, *(("feeding",) if kind == "feeding" else ("feeding", "refused", "skipped")))
    return bool(ts and ts.date() >= now.date())


# ---------------------------------------------------------------- Zucht
# Alles steht im Tagebuch des Weibchens. Zeitfenster in Tagen nach dem jeweiligen Eintrag. Grobe Werte, Quellen: README.md
BREED = {"mating": (14, 42), "cocoon": (21, 42), "hatch": (7, 14), "split": None, "breed_end": None}
BREED_NEXT = {"mating": "cocoon", "cocoon": "hatch", "hatch": "split"}
FLIES_BEFORE = 14  # so lange vor dem Schlupf Fruchtfliegen ansetzen


def breeding(entries: list[dict], today: date) -> dict[str, Any] | None:
    """Stand der Zucht: letzter Schritt, nächster Schritt mit Zeitfenster und was jetzt zu tun ist."""
    e = last(entries, *BREED)
    if e is None or e["kind"] == "breed_end":
        return None
    kind, since = e["kind"], parse_ts(e["ts"]).date()
    pair = last(entries, "mating")
    out: dict[str, Any] = {"step": kind, "since": since.isoformat(), "text": e["text"], "mated": bool(pair),
                           "partner": pair["text"] if pair else "", "next": BREED_NEXT.get(kind), "from": None, "to": None, "todo": ""}
    if BREED[kind] is None:
        return out
    start, end = (since + timedelta(days=d) for d in BREED[kind])
    out.update({"from": start.isoformat(), "to": end.isoformat()})
    if kind == "mating":
        if today > end:
            out["todo"] = "Noch kein Kokon eingetragen. Neu verpaaren oder die Zucht beenden."
        elif today >= start:
            out["todo"] = "Ein Kokon ist jetzt möglich. Nur schauen, nicht stören."
    elif kind == "cocoon":
        if today > end:
            out["todo"] = "Noch kein Schlupf eingetragen. Der Kokon ist vielleicht unbefruchtet."
        elif today >= start:
            out["todo"] = "Die Jungtiere können jetzt schlüpfen."
        elif today >= start - timedelta(days=FLIES_BEFORE):
            out["todo"] = "Kleine Fruchtfliegen und Einzeldosen für die Jungtiere vorbereiten."
    elif today >= start:
        out["todo"] = "Die Jungtiere jetzt einzeln setzen, sonst fressen sie sich gegenseitig."
    return out


# ---------------------------------------------------------------- Urlaub
HOLIDAY_MAX_DAYS = 90


def spray_every(all_entries: list[list[dict]], today: date) -> int | None:
    """Üblicher Abstand zwischen zwei Sprühtagen in den letzten 30 Tagen (Median über alle Spinnen)."""
    gaps = []
    for entries in all_entries:
        days = sorted({d for e in entries if e["kind"] == "spray" and today - (d := parse_ts(e["ts"]).date()) <= timedelta(days=30)})
        gaps += [(b - a).days for a, b in zip(days, days[1:])]
    return sorted(gaps)[len(gaps) // 2] if len(gaps) >= 3 else None


def holiday_active(plan: dict | None, today: date) -> bool:
    return bool(plan and date.fromisoformat(plan["from"]) <= today <= date.fromisoformat(plan["to"]))


def holiday_days(plan: dict, spiders: list[tuple[str, list[dict], dict]]) -> dict[str, Any]:
    """Tagesplan für die Vertretung. spiders: (Schlüssel, Tagebuch, Einstellungen).

    Es zählt nur, was bis zum ersten Urlaubstag im Tagebuch steht. So ändert sich der Plan unterwegs nicht mehr.
    """
    first, end = date.fromisoformat(plan["from"]), date.fromisoformat(plan["to"])
    days = {first + timedelta(days=i): {"feed": [], "spray": False, "breed": []} for i in range((end - first).days + 1)}
    rest, unknown = [], []
    for key, entries, cfg in spiders:
        if opt(cfg, "empty"):
            continue
        known = [e for e in entries if parse_ts(e["ts"]).date() <= first]
        due = next_feeding(known, cfg)
        if in_premoult(known):
            rest.append(key)
        elif due is None:
            unknown.append(key)
        else:
            due = max(due, first)
            while due <= end:
                days[due]["feed"].append(key)
                due += timedelta(days=feed_days(known, cfg))
        breed = breeding(known, first)
        if breed and breed["from"]:
            start = max(date.fromisoformat(breed["from"]), first)
            if start <= end and date.fromisoformat(breed["to"]) >= first:
                days[start]["breed"].append({"key": key, "next": breed["next"]})
    if plan.get("spray"):
        for i, day in enumerate(days.values()):
            day["spray"] = i % plan["spray"] == 0
    return {"days": [{"date": d.isoformat(), **v} for d, v in days.items() if v["feed"] or v["spray"] or v["breed"]],
            "rest": rest, "unknown": unknown}


def holiday_missing(plan: dict, key: str, entries: list[dict], cfg: dict[str, Any], today: date) -> list[date]:
    """Fütterungen laut Plan bis heute, zu denen noch nichts im Tagebuch steht."""
    have = {parse_ts(e["ts"]).date() for e in entries if e["kind"] in ("feeding", "refused", "skipped")}
    planned = (date.fromisoformat(d["date"]) for d in holiday_days(plan, [(key, entries, cfg)])["days"] if d["feed"])
    return [d for d in planned if d <= today and d not in have]


# ---------------------------------------------------------------- Reisen aus dem Kalender
TRIP = re.compile(r"urlaub|(?<![kp])reise|\bhotel|\bferien(?:haus|wohnung|dorf|park)|kreuzfahrt|\bcamping|trip\b", re.IGNORECASE)
NO_TRIP = re.compile(r"urlaubs?(?:vertretung|sperre|antrag|planung)|zu ?hause|daheim|abgesagt|storniert", re.IGNORECASE)
FLIGHT = re.compile(r"(?<!aus)flug\b", re.IGNORECASE)
FLIGHT_PAIR_DAYS = 30


def _event_days(event: dict) -> tuple[date, date] | None:
    """Erster und letzter Tag eines Termins. Ganztägige Termine enden im Kalender erst am Tag danach."""
    try:
        first, end = datetime.fromisoformat(event["start"]), datetime.fromisoformat(event["end"])
    except (KeyError, TypeError, ValueError):
        return None
    if end > first and end.hour == end.minute == 0:
        end -= timedelta(days=1)
    return first.date(), max(first.date(), end.date())


def trips(calendars: dict[str, list[dict]]) -> tuple[list[dict], list[dict]]:
    """Reisen aus allen Kalendern, dazu Flüge ohne erkennbare Rückkehr.

    Eine Reise ist ein Termin über mehrere Tage mit passendem Wort im Titel oder ein Paar aus Hin- und Rückflug.
    """
    spans, flights = [], []
    for calendar, events in calendars.items():
        for event in events:
            title, days = (event.get("summary") or "").strip(), _event_days(event)
            if days is None or NO_TRIP.search(title):
                continue
            if days[0] < days[1] and (TRIP.search(title) or FLIGHT.search(title)):
                spans.append((*days, title, [calendar]))
            elif FLIGHT.search(title):
                flights.append((days[0], title, calendar))
    flights = sorted(f for f in flights if not any(a <= f[0] <= b for a, b, *_ in spans))
    lone = []
    while flights:
        day, title, calendar = flights[0]
        back = next((f for f in flights if f[0] > day), None)
        if back and (back[0] - day).days <= FLIGHT_PAIR_DAYS:
            spans.append((day, back[0], title, sorted({calendar, back[2]})))
            flights = [f for f in flights if f[0] > back[0]]
        else:
            lone.append({"title": title, "date": day.isoformat()})
            flights = [f for f in flights if f[0] > day]
    found: list[list] = []
    for first, end, title, names in sorted(spans, key=lambda s: s[:3]):
        if found and first <= found[-1][1] + timedelta(days=1):  # überlappt oder schließt an
            found[-1][1] = max(found[-1][1], end)
            found[-1][3] = sorted({*found[-1][3], *names})
        else:
            found.append([first, end, title, names])
    return [{"from": a.isoformat(), "to": b.isoformat(), "title": title, "calendars": names}
            for a, b, title, names in found if (b - a).days < HOLIDAY_MAX_DAYS], lone


def _overlap(a: dict, b: dict) -> bool:
    return a["from"] <= b["to"] and b["from"] <= a["to"]


def calendar_plan(plan: dict | None, found: list[dict], skip: list[dict], today: date, spray: int, read: set[str]) -> dict | None:
    """Urlaubsplan an den Kalender angleichen. Von Hand angelegte oder geänderte Pläne bleiben, wie sie sind.

    skip: Zeiträume, die schon beendet oder gelöscht wurden. read: Kalender, die gerade lesbar waren.
    """
    now = today.isoformat()
    if plan and plan.get("auto"):
        same = next((t for t in found if _overlap(t, plan)), None)
        if plan["from"] <= now:
            return {**plan, "to": same["to"]} if same else _next_trip(plan, found, skip, now, spray)
        same = same or next((t for t in found if t["title"] == plan["title"]), None)
        if same:
            return {**plan, **same, "from": max(same["from"], now)}
        if not set(plan["calendars"]) <= read:
            return plan
        plan = None
    return _next_trip(plan, found, skip, now, spray)


def _next_trip(plan: dict | None, found: list[dict], skip: list[dict], now: str, spray: int) -> dict | None:
    """Nächste Reise einplanen, wenn Platz ist. Ein nicht abgeschlossener alter Plan weicht erst, wenn die Reise beginnt."""
    if plan and plan["to"] >= now:
        return plan
    trip = next((t for t in found if t["to"] >= now and not any(_overlap(t, s) for s in [*skip, *([plan] if plan else [])])), None)
    if trip is None or plan and trip["from"] > now:
        return plan
    return {**trip, "from": max(trip["from"], now), "spray": spray, "note": "", "auto": True}


# ---------------------------------------------------------------- Pflege und Statistik
def care_state(task: dict, spiders: list[tuple[str, list[dict], dict]], today: date) -> dict[str, Any]:
    """Was ist fällig? Feste Aufgaben zählen je Terrarium ab dem letzten Tagebucheintrag.

    Leere Terrarien, Häutungsruhe und ein bewachter Kokon haben Pause: dort wird jetzt nicht gestört.
    """
    out = {k: task.get(k) for k in ("id", "kind", "name", "days")}
    if not task["days"]:
        return {**out, "due": [], "is_due": False, "next": None}
    since, gap = date.fromisoformat(task["since"]), timedelta(days=task["days"])
    if not task.get("kind"):
        return {**out, "due": [], "is_due": since + gap <= today, "next": (since + gap).isoformat()}
    dates = {}
    for key, entries, cfg in spiders:
        if opt(cfg, "empty") or in_premoult(entries) or (last(entries, *BREED) or {}).get("kind") == "cocoon":
            continue
        ts = last_ts(entries, task["kind"])
        dates[key] = (max(ts.date(), since) if ts else since) + gap
    due = [k for k, d in dates.items() if d <= today]
    return {**out, "due": due, "is_due": bool(due), "next": min(dates.values()).isoformat() if dates else None}


FOOD_STATS_DAYS = 90


def food_stats(entries: list[dict], today: date) -> dict[str, Any]:
    """Angenommen oder verweigert in den letzten 90 Tagen, dazu der mittlere Abstand zwischen den Futtertagen."""
    foods: dict[str, list] = {}
    fed_days = set()
    count = {"feeding": 0, "refused": 0}
    for e in entries:
        day = parse_ts(e["ts"]).date()
        if e["kind"] not in count or today - day > timedelta(days=FOOD_STATS_DAYS):
            continue
        count[e["kind"]] += 1
        if e["kind"] == "feeding":
            fed_days.add(day)
        name = e["text"].split(",")[0].strip()
        if name:
            row = foods.setdefault(name.casefold(), [name, 0, 0])
            row[1 if e["kind"] == "feeding" else 2] += 1
    gap = round((max(fed_days) - min(fed_days)).days / (len(fed_days) - 1), 1) if len(fed_days) >= 3 else None
    return {"fed": count["feeding"], "refused": count["refused"], "gap": gap,
            "foods": [{"food": n, "fed": f, "refused": r} for n, f, r in sorted(foods.values(), key=lambda x: (-x[1] - x[2], x[0]))]}


# ---------------------------------------------------------------- Futtervorrat
STOCK_LOW_DAYS = 5
STOCK_MAX_DAYS = 120


def stock_state(items: list[dict], spiders: list[tuple[list[dict], dict]], today: date) -> dict[str, Any]:
    """Was ist noch da und wie lange reicht es?

    items: {food, count (None = Zuchtansatz, reicht bis zum Ablauf), per, bought, keep_days, counted (Zeitpunkt der Zählung)}
    spiders: (Tagebuch, Einstellungen) je Terrarium. Eine Portion ist eine Fütterung einer Spinne.
    """
    out = []
    for i in items:
        since, name = parse_ts(i["counted"]), i["food"].casefold()
        fed = sum(1 for entries, _ in spiders for e in entries
                  if e["kind"] == "feeding" and parse_ts(e["ts"]) > since and e["text"].split(",")[0].strip().casefold() == name)
        left = None if i["count"] is None else max(0, i["count"] - fed * i["per"])
        until = date.fromisoformat(i["bought"]) + timedelta(days=i["keep_days"]) if i["keep_days"] else None
        out.append({**i, "left": left, "until": until.isoformat() if until else None, "over": bool(until and until < today)})
    need = sum(1 / feed_days(entries, cfg) for entries, cfg in spiders if not opt(cfg, "empty") and not in_premoult(entries))
    days = None
    if out and need:
        portions = [[date.fromisoformat(i["until"]) if i["until"] else date.max, float("inf") if i["left"] is None else i["left"] / i["per"]]
                    for i in out]
        portions.sort(key=lambda p: p[0])  # was zuerst abläuft, wird zuerst verfüttert
        for days in range(STOCK_MAX_DAYS + 1):
            open_need = need
            for p in portions:
                if p[0] >= today + timedelta(days=days):
                    used = min(p[1], open_need)
                    p[1] -= used
                    open_need -= used
            if open_need > 1e-6:
                break
    low = days is not None and days <= STOCK_LOW_DAYS
    return {
        "items": sorted(out, key=lambda i: i["food"].casefold()), "week": round(need * 7, 1), "days": days, "low": low,
        "text": "" if not low else "Der Futtervorrat ist aufgebraucht." if not days
        else f"Das Futter reicht noch etwa {days} {'Tag' if days == 1 else 'Tage'}.",
    }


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


# ---------------------------------------------------------------- Tag und Nacht
def _clock(cfg: dict[str, Any], key: str) -> time:
    try:
        return time.fromisoformat(str(opt(cfg, key)))
    except ValueError:
        return time.fromisoformat(DEFAULTS[key])


def is_day(cfg: dict[str, Any], now: datetime) -> bool:
    first, end, t = _clock(cfg, "day_from"), _clock(cfg, "day_to"), now.time()
    return first <= t < end if first <= end else t >= first or t < end


def is_warm_day(cfg: dict[str, Any], now: datetime) -> bool:
    """Tag, und die Lampen hatten schon Zeit zum Aufheizen."""
    return is_day(cfg, now) and is_day(cfg, now - WARM_UP)


def temp_low_now(cfg: dict[str, Any], now: datetime) -> float:
    low = float(opt(cfg, "temp_low"))
    return low if is_warm_day(cfg, now) else min(low, float(opt(cfg, "temp_night")))


def goal(cfg: dict[str, Any], temp: float | None, now: datetime) -> str:
    """Hinweis neben dem Zielbereich, keine Warnung: cool, warm oder leer."""
    if temp is None or not is_warm_day(cfg, now):
        return ""
    return "cool" if temp < float(opt(cfg, "goal_low")) else "warm" if temp > float(opt(cfg, "goal_high")) else ""


def phase(cfg: dict[str, Any], now: datetime) -> str:
    """„2026-12-25 day“; eine Nacht gehört zu dem Tag, an dem sie begonnen hat."""
    if is_day(cfg, now):
        start, kind = _clock(cfg, "day_from"), "day"
    else:
        start, kind = _clock(cfg, "day_to"), "night"
    day = now.date() if now.time() >= start else now.date() - timedelta(days=1)
    return f"{day.isoformat()} {kind}"


def add_range(ranges: dict[str, list[float]], key: str, temp: float) -> bool:
    """Tiefst- und Höchstwert je Tag und Nacht. True, wenn sich etwas geändert hat."""
    old = ranges.get(key)
    new = [min(old[0], temp), max(old[1], temp)] if old else [temp, temp]
    ranges[key] = new
    for k in sorted(ranges)[:-4]:
        del ranges[k]
    return new != old


def frozen_since(changes: list[datetime], now: datetime) -> datetime | None:
    """changes: letzte Änderung je Sensor. Steht alles still, kommt nichts Neues mehr an."""
    if not changes:
        return None
    since = max(changes)
    return since if now - since >= timedelta(minutes=FROZEN_MIN if len(changes) > 1 else FROZEN_SINGLE_MIN) else None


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

    def spray_due(self, now: datetime) -> bool:
        """Schon länger zu trocken: ans Besprühen erinnern."""
        return "dry" in self.active and now - self._since.get("dry", now) >= timedelta(minutes=DRY_ASK_MIN)

    def update(self, now: datetime, temp: float | None, hum: float | None, paused: bool,
               temp_age: float | None = None, hum_age: float | None = None, low: float | None = None,
               frozen: datetime | None = None) -> list[str]:
        """Neu berechnen; gibt die Texte der neu dazugekommenen Warnungen zurück.

        low: gerade gültige untere Temperaturgrenze. frozen: seit wann beide Werte stillstehen; alte Werte lösen nichts aus.
        """
        c = self.cfg
        out: dict[str, str] = {}
        if frozen:
            temp = hum = None
            out["frozen"] = f"Seit {frozen:%H:%M} Uhr keine neuen Messwerte"

        def limit(key: str, value: float | None, bound: float, above: bool, minutes: float, text: str,
                  back: float, quiet: bool = False) -> None:
            # aktive Warnung erst wieder löschen, wenn der Wert etwas im grünen Bereich ist
            edge = back if key in self.active else 0.0
            bad = value is not None and (value > bound - edge if above else value < bound + edge)
            if self._held(key, bad, now, minutes) and not quiet:
                out[key] = text

        def de(value: float | None) -> str:
            return "–" if value is None else f"{value:.1f}".replace(".", ",")

        limit("cold", temp, float(opt(c, "temp_low")) if low is None else low, False, ALARM_MIN, f"Zu kalt: {de(temp)} °C", 0.3)
        limit("hot", temp, float(opt(c, "temp_high")), True, ALARM_MIN, f"Zu heiß: {de(temp)} °C", 0.3)
        limit("dry", hum, float(opt(c, "hum_low")), False, ALARM_MIN, f"Zu trocken: {de(hum)} %", 1, paused)
        limit("wet", hum, float(opt(c, "hum_high")), True, HUM_HIGH_MIN, f"Zu feucht: {de(hum)} %", 1, paused)
        for key, name, configured, value, age in (
            ("temp_sensor", "Temperatursensor", c.get("temp_entity"), temp, temp_age),
            ("hum_sensor", "Feuchtesensor", c.get("hum_entity"), hum, hum_age),
        ):
            if frozen:
                continue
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
