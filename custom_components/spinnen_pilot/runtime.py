"""Verbindet die Regeln (logic.py) mit Home Assistant: Sensoren lesen, Tagebuch speichern, Bescheid geben."""
from __future__ import annotations

import logging
from datetime import datetime, time, timedelta
from typing import Any

from homeassistant.config_entries import ConfigEntry
from homeassistant.core import Event, HomeAssistant, callback
from homeassistant.helpers.dispatcher import async_dispatcher_send
from homeassistant.helpers.event import async_track_state_change_event, async_track_time_interval
from homeassistant.helpers.storage import Store
from homeassistant.util import dt as dt_util

from . import logic
from .logic import DOMAIN, HOLIDAY, KINDS, opt

_LOGGER = logging.getLogger(__name__)
TICK = timedelta(minutes=1)


def signal(entry_id: str) -> str:
    return f"{DOMAIN}_update_{entry_id}"


class SpiderRuntime:
    """Eine Spinne: Tagebuch, Warnungen und der Minutentakt."""

    def __init__(self, hass: HomeAssistant, entry: ConfigEntry) -> None:
        self.hass = hass
        self.entry = entry
        self.cfg: dict[str, Any] = dict(entry.data)
        self.store: Store = Store(hass, 1, f"{DOMAIN}.{entry.entry_id}")
        self.entries: list[dict] = []
        self.reminded: str | None = None  # Tag der letzten Futter-Erinnerung
        self.breed_told: str | None = None  # zuletzt gemeldeter Zuchtschritt
        self.climate = logic.Climate(self.cfg)
        self.detector = logic.SprayDetector(float(opt(self.cfg, "spray_rise")))
        self._unsubs: list = []

    # ------------------------------------------------------------ Start und Stopp
    async def async_start(self) -> None:
        saved = await self.store.async_load()
        if isinstance(saved, dict):
            self.entries = [e for e in saved.get("entries", []) if e.get("kind") in KINDS and logic.parse_ts(e.get("ts"))]
            self.reminded = saved.get("reminded")
            self.breed_told = saved.get("breed_told")
        watched = [e for e in (self.cfg.get("temp_entity"), self.cfg.get("hum_entity")) if e]
        if watched:
            self._unsubs.append(async_track_state_change_event(self.hass, watched, self._sensor_changed))
        self._unsubs.append(async_track_time_interval(self.hass, self._interval, TICK))
        await self.async_tick()

    @callback
    def async_stop(self) -> None:
        for unsub in self._unsubs:
            unsub()
        self._unsubs.clear()

    async def _save(self) -> None:
        await self.store.async_save({"entries": self.entries, "reminded": self.reminded, "breed_told": self.breed_told})

    # ------------------------------------------------------------ Werte
    def _read(self, key: str) -> tuple[float | None, float | None]:
        """Messwert und Alter der letzten Meldung in Minuten."""
        st = self.hass.states.get(self.cfg.get(key) or "")
        if st is None:
            return None, None
        try:
            value = float(st.state)
        except ValueError:
            return None, None
        if value != value or value in (float("inf"), float("-inf")):
            return None, None
        return value, (dt_util.utcnow() - st.last_reported).total_seconds() / 60

    @property
    def temp(self) -> float | None:
        return self._read("temp_entity")[0]

    @property
    def hum(self) -> float | None:
        return self._read("hum_entity")[0]

    @property
    def premoult(self) -> bool:
        return logic.in_premoult(self.entries)

    @property
    def next_feeding(self):
        return logic.next_feeding(self.entries, self.cfg)

    @property
    def breeding(self) -> dict[str, Any] | None:
        return None if opt(self.cfg, "empty") else logic.breeding(self.entries, dt_util.now().date())

    @property
    def state(self) -> str:
        return logic.state_of(self.climate.active, self.premoult, self.next_feeding, dt_util.now().date(), opt(self.cfg, "empty"))

    def paused_until(self) -> datetime | None:
        until = logic.spray_pause_until(self.entries, self.cfg)
        return until if until and until > dt_util.now() else None

    # ------------------------------------------------------------ Takt
    async def _interval(self, _now: datetime) -> None:
        await self.async_tick()

    async def _sensor_changed(self, event: Event) -> None:
        if event.data["entity_id"] == self.cfg.get("hum_entity") and opt(self.cfg, "spray_detect") and not opt(self.cfg, "empty"):
            hum = self.hum
            now = dt_util.now()
            if hum is None:
                self.detector.reset()  # nach einem Ausfall ist ein Sprung kein Besprühen
            elif self.detector.feed(hum, now):
                before = logic.last_ts(self.entries, "spray")
                if before is None or now - before >= logic.SPRAY_AGAIN:
                    await self.async_log("spray", "automatisch erkannt", data={"auto": True})
                    return
        await self.async_tick()

    async def async_tick(self) -> None:
        now = dt_util.now()
        (temp, temp_age), (hum, hum_age) = self._read("temp_entity"), self._read("hum_entity")
        if opt(self.cfg, "empty"):  # niemand drin: messen, aber nicht warnen
            async_dispatcher_send(self.hass, signal(self.entry.entry_id))
            return
        new = self.climate.update(now, temp, hum, self.paused_until() is not None, temp_age, hum_age)
        for text in new:
            await self._notify(f"🕷 {self.entry.title}", text)
        due = self.next_feeding
        today = now.date()
        at = dt_util.parse_time(str(opt(self.cfg, "remind_at"))) or time(18, 0)
        ask = now.time() >= at and not self.hass.data[HOLIDAY].active  # im Urlaub keine Fragen, Klima-Warnungen schon
        breed = self.breeding
        if ask and breed and breed["todo"] and self.breed_told != breed["since"] + breed["todo"]:
            self.breed_told = breed["since"] + breed["todo"]
            await self._save()
            await self._notify(f"🥚 {self.entry.title}", breed["todo"])
        if ask and due and due <= today and self.reminded != today.isoformat():
            self.reminded = today.isoformat()
            await self._save()
            await self._notify(f"🕷 {self.entry.title}", "Gefüttert? Bitte in der App oder auf der Seite „Spinnen“ eintragen.")
        async_dispatcher_send(self.hass, signal(self.entry.entry_id))

    async def _notify(self, title: str, message: str) -> None:
        for service in opt(self.cfg, "notify"):
            domain, _, name = service.partition(".")
            try:
                await self.hass.services.async_call(domain, name, {"title": title, "message": message})
            except Exception:  # noqa: BLE001 - ein fehlendes Handy darf den Rest nicht aufhalten
                _LOGGER.warning("Nachricht über %s ging nicht", service, exc_info=True)

    # ------------------------------------------------------------ Tagebuch
    async def async_log(self, kind: str, text: str = "", ts: datetime | None = None, data: dict | None = None,
                        entry_id: str | None = None) -> dict:
        entry = logic.add_entry(self.entries, kind, ts or dt_util.now(), text, data, entry_id)
        await self._save()
        if kind == "moult" and (stage := logic.grown(self.entries, self.cfg)):
            self.set_stage(stage)
        await self.async_tick()
        return entry

    async def async_log_edit(self, log_id: str, kind: str, text: str) -> bool:
        """Futter oder Grund nachtragen."""
        for e in self.entries:
            if e["id"] == log_id and e["kind"] in ("feeding", "refused", "skipped"):
                e.update(kind=kind, text=text)
                e.pop("data", None)
                await self._save()
                await self.async_tick()
                return True
        return False

    @callback
    def set_stage(self, stage: str) -> None:
        """Alter merken. self.cfg zuerst ändern, dann ist kein Neuladen nötig (siehe _reload)."""
        self.cfg["stage"] = stage
        self.hass.config_entries.async_update_entry(self.entry, data=dict(self.cfg))

    async def async_log_delete(self, log_id: str) -> bool:
        kept = [e for e in self.entries if e["id"] != log_id]
        if len(kept) == len(self.entries):
            return False
        self.entries = kept
        await self._save()
        await self.async_tick()
        return True

    async def async_set_premoult(self, on: bool) -> None:
        if on != self.premoult:
            await self.async_log("premoult", "begonnen" if on else "beendet", data={"on": on})

    # ------------------------------------------------------------ für die Karten
    def as_dict(self) -> dict[str, Any]:
        def iso(value) -> str | None:
            return value.isoformat() if value else None

        c = self.cfg
        e = self.entries
        return {
            "entry_id": self.entry.entry_id,
            "name": self.entry.title,
            **{k: opt(c, k) for k in ("species", "sex", "color", "temp_low", "temp_high", "hum_low", "hum_high", "feed_auto")},
            "stage": logic.stage(e, c),
            "feed_days": logic.feed_days(e, c),
            "foods": [f.strip() for f in str(opt(c, "foods")).split(",") if f.strip()],
            "temp": self.temp,
            "hum": self.hum,
            "temp_entity": c.get("temp_entity"),
            "hum_entity": c.get("hum_entity"),
            "state": self.state,
            "empty": bool(opt(c, "empty")),
            "look": logic.look(self.entry.title, c),
            "warnings": list(self.climate.active.values()),
            "premoult": self.premoult,
            "paused_until": iso(self.paused_until()),
            "last_fed": iso(logic.last_ts(e, "feeding")),
            "next_feeding": iso(self.next_feeding),
            "last_moult": iso(logic.last_ts(e, "moult")),
            "instar": logic.instar(e),
            "moult_gaps": logic.moult_gaps(e),
            "premoult_hint": logic.premoult_hint(e, c),
            "followup": logic.followup(e, dt_util.now()),
            "breeding": self.breeding,
            "spray_due": self.climate.spray_due(dt_util.now()),
            "last_spray": iso(logic.last_ts(e, "spray")),
            "last_cleaning": iso(logic.last_ts(e, "cleaning")),
            "last_substrate": iso(logic.last_ts(e, "substrate")),
            "last_cocoon": iso(logic.last_ts(e, "cocoon")),
        }
