"""Urlaub: Zeitraum merken, Plan für die Vertretung, danach die Fütterungen nachtragen."""
from __future__ import annotations

from datetime import datetime, time
from typing import Any

from homeassistant.core import HomeAssistant
from homeassistant.helpers.storage import Store
from homeassistant.util import dt as dt_util

from . import logic
from .logic import DOMAIN


class Holiday:
    def __init__(self, hass: HomeAssistant) -> None:
        self.hass = hass
        self.store: Store = Store(hass, 1, f"{DOMAIN}.holiday")
        self.plan: dict[str, Any] | None = None

    async def async_load(self) -> None:
        self.plan = (await self.store.async_load() or {}).get("plan")

    async def async_set(self, plan: dict[str, Any] | None) -> None:
        self.plan = plan
        await self.store.async_save({"plan": plan})

    @property
    def active(self) -> bool:
        return logic.holiday_active(self.plan, dt_util.now().date())

    def _runtimes(self) -> list:
        found = [rt for e in self.hass.config_entries.async_entries(DOMAIN) if (rt := getattr(e, "runtime_data", None))]
        return sorted(found, key=lambda rt: rt.entry.title)

    def state(self) -> dict[str, Any]:
        """phase: none, planned, active, over (vorbei, aber noch nicht abgeschlossen)."""
        today, runtimes = dt_util.now().date(), self._runtimes()
        out: dict[str, Any] = {"phase": "none", "spray_usual": logic.spray_every([rt.entries for rt in runtimes], today)}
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
        await self.async_set(None)
        return count
