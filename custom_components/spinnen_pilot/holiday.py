"""Urlaub: Zeitraum merken, Plan für die Vertretung, danach die Fütterungen nachtragen. Reisen kommen auch aus dem Kalender."""
from __future__ import annotations

import logging
from datetime import date, datetime, time, timedelta
from typing import Any

from homeassistant.core import HomeAssistant, callback
from homeassistant.helpers.event import async_track_time_interval
from homeassistant.helpers.start import async_at_started
from homeassistant.helpers.storage import Store
from homeassistant.util import dt as dt_util

from . import logic
from .logic import DOMAIN, opt

_LOGGER = logging.getLogger(__name__)
LOOK_EVERY = timedelta(minutes=30)


def _span(plan: dict[str, Any]) -> str:
    a, b = (date.fromisoformat(plan[k]) for k in ("from", "to"))
    return f"{a.day}.{a.month}. bis {b.day}.{b.month}."


class Holiday:
    def __init__(self, hass: HomeAssistant) -> None:
        self.hass = hass
        self.store: Store = Store(hass, 1, f"{DOMAIN}.holiday")
        self.plan: dict[str, Any] | None = None
        self.calendar = True  # Reisen aus dem Kalender übernehmen
        self.skip: list[dict[str, str]] = []  # beendet oder gelöscht: nicht noch einmal einplanen
        self.flights: list[dict[str, str]] = []  # Flüge ohne erkennbare Rückkehr

    async def async_load(self) -> None:
        saved = await self.store.async_load() or {}
        self.plan, self.calendar, self.skip = saved.get("plan"), saved.get("calendar", True), saved.get("skip", [])

    async def async_set(self, plan: dict[str, Any] | None) -> None:
        self.plan = plan
        await self.store.async_save({"plan": plan, "calendar": self.calendar, "skip": self.skip})

    async def async_edit(self, plan: dict[str, Any]) -> None:
        """Von Hand gespeichert. Bleibt der Zeitraum gleich, folgt der Plan weiter dem Kalender."""
        old = self.plan or {}
        if old.get("auto") and (old["from"], old["to"]) == (plan["from"], plan["to"]):
            plan = {**old, **plan}
        await self.async_set(plan)

    # ------------------------------------------------------------ Kalender
    @callback
    def async_watch(self) -> None:
        async def look(*_: Any) -> None:
            await self.async_look()

        async_at_started(self.hass, look)
        async_track_time_interval(self.hass, look, LOOK_EVERY)

    async def async_use_calendar(self, on: bool) -> None:
        self.calendar = on
        self.flights = []
        await self.async_set(self.plan)
        await self.async_look()

    async def async_look(self) -> None:
        """Kalender lesen und den Plan angleichen."""
        if not self.calendar:
            return
        today = dt_util.now().date()
        first = min(today, date.fromisoformat(self.plan["from"])) if self.plan else today
        events: dict[str, list[dict]] = {}
        for st in self.hass.states.async_all("calendar"):
            if st.state in ("unavailable", "unknown"):
                continue
            try:
                got = await self.hass.services.async_call("calendar", "get_events", {
                    "entity_id": st.entity_id, "start_date_time": f"{first} 00:00:00",
                    "end_date_time": f"{today + timedelta(days=logic.HOLIDAY_MAX_DAYS)} 00:00:00"}, blocking=True, return_response=True)
                events[st.entity_id] = got[st.entity_id]["events"]
            except Exception:  # noqa: BLE001 - ein kaputter Kalender darf die anderen nicht aufhalten
                _LOGGER.debug("Kalender %s ist nicht lesbar", st.entity_id, exc_info=True)
        if not self.calendar:  # inzwischen ausgeschaltet
            return
        found, flights = logic.trips(events)
        self.flights = [f for f in flights if f["date"] >= today.isoformat()]
        self.skip = [s for s in self.skip if s["to"] >= today.isoformat()]
        old, spray = self.plan, logic.spray_every([rt.entries for rt in self._runtimes()], today) or 2
        new = logic.calendar_plan(old, found, self.skip, today, min(spray, 14), set(events))
        if new == old:
            return
        await self.async_set(new)
        if new is None:
            await self._tell(f"„{old['title']}“ steht nicht mehr im Kalender. Der Urlaubsplan ist gelöscht.")
        elif old and old.get("auto") and new["title"] == old["title"]:
            await self._tell(f"„{new['title']}“ hat sich im Kalender geändert. Der Urlaubsplan gilt jetzt vom {_span(new)}")
        else:
            await self._tell(f"„{new['title']}“ steht im Kalender, der Urlaub ist vom {_span(new)} eingeplant. "
                             "In dieser Zeit wird nicht nach dem Füttern gefragt. Passt das nicht, lösche den Plan auf der Seite „Urlaub“.")

    async def _tell(self, message: str) -> None:
        title = "🧳 Spinnen: Urlaub"
        services = sorted({s for rt in self._runtimes() for s in opt(rt.cfg, "notify")})
        for service, data in [("persistent_notification.create", {"notification_id": f"{DOMAIN}_holiday"}), *((s, {}) for s in services)]:
            domain, _, name = service.partition(".")
            try:
                await self.hass.services.async_call(domain, name, {"title": title, "message": message, **data})
            except Exception:  # noqa: BLE001 - ein fehlendes Handy darf den Rest nicht aufhalten
                _LOGGER.warning("Nachricht über %s ging nicht", service, exc_info=True)

    # ------------------------------------------------------------ Stand

    @property
    def active(self) -> bool:
        return logic.holiday_active(self.plan, dt_util.now().date())

    def _runtimes(self) -> list:
        found = [rt for e in self.hass.config_entries.async_entries(DOMAIN) if (rt := getattr(e, "runtime_data", None))]
        return sorted(found, key=lambda rt: rt.entry.title)

    def state(self) -> dict[str, Any]:
        """phase: none, planned, active, over (vorbei, aber noch nicht abgeschlossen)."""
        today, runtimes = dt_util.now().date(), self._runtimes()
        out: dict[str, Any] = {"phase": "none", "spray_usual": logic.spray_every([rt.entries for rt in runtimes], today),
                               "calendar": self.calendar, "flights": self.flights}
        if self.plan:
            phase = "active" if self.active else "planned" if today.isoformat() < self.plan["from"] else "over"
            out.update(self.plan, phase=phase, missing=sum(
                len(logic.holiday_missing(self.plan, rt.entry.entry_id, rt.entries, rt.cfg, today)) for rt in runtimes),
                **logic.holiday_days(self.plan, [(rt.entry.entry_id, rt.entries, rt.cfg) for rt in runtimes]))
        return out

    async def async_finish(self, fed: bool) -> int:
        """Urlaub abschließen; fed: laut Plan gefüttert, also nachtragen."""
        count, now = 0, dt_util.now()
        if self.plan and fed:
            # erst alles ausrechnen, dann eintragen
            todo = [(rt, logic.holiday_missing(self.plan, rt.entry.entry_id, rt.entries, rt.cfg, now.date())) for rt in self._runtimes()]
            for rt, days in todo:
                for day in days:
                    await rt.async_log("feeding", "", min(datetime.combine(day, time(12), now.tzinfo), now), {"holiday": True})
                    count += 1
        if self.plan:
            self.skip.append({"from": self.plan["from"], "to": self.plan["to"]})
        await self.async_set(None)
        return count
