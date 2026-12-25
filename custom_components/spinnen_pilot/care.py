"""Wiederkehrende Pflege: Reinigung, Substrat und eigene Aufgaben."""
from __future__ import annotations

import uuid
from typing import Any

from homeassistant.core import HomeAssistant
from homeassistant.helpers.storage import Store
from homeassistant.util import dt as dt_util

from . import logic
from .logic import DOMAIN


class Care:
    def __init__(self, hass: HomeAssistant) -> None:
        self.hass = hass
        self.store: Store = Store(hass, 1, f"{DOMAIN}.care")
        self.tasks: list[dict[str, Any]] = []

    async def async_load(self) -> None:
        saved = await self.store.async_load()
        if saved:
            self.tasks = saved["tasks"]
            return
        since = dt_util.now().date().isoformat()  # erst ab jetzt zählen, sonst wäre am ersten Tag alles fällig
        self.tasks = [{"id": k, "kind": k, "name": name, "days": days, "since": since}
                      for k, name, days in (("cleaning", "Terrarium reinigen", 30), ("substrate", "Substrat prüfen", 14))]
        await self._save()

    async def _save(self) -> None:
        await self.store.async_save({"tasks": self.tasks})

    def _runtimes(self) -> list:
        found = [rt for e in self.hass.config_entries.async_entries(DOMAIN) if (rt := getattr(e, "runtime_data", None))]
        return sorted(found, key=lambda rt: rt.entry.title)

    def state(self) -> list[dict[str, Any]]:
        spiders = [(rt.entry.entry_id, rt.entries, rt.cfg) for rt in self._runtimes()]
        return [logic.care_state(t, spiders, dt_util.now().date()) for t in self.tasks]

    def find(self, task_id: str) -> dict[str, Any] | None:
        return next((t for t in self.tasks if t["id"] == task_id), None)

    async def async_set(self, task_id: str | None, name: str, days: int) -> None:
        """days 0 = ausgeschaltet. Der Name der festen Aufgaben bleibt."""
        today = dt_util.now().date().isoformat()
        if task := self.find(task_id) if task_id else None:
            if not task["days"] and days:
                task["since"] = today
            task["days"] = days
            if not task.get("kind"):
                task["name"] = name
        else:
            self.tasks.append({"id": uuid.uuid4().hex[:8], "name": name, "days": days, "since": today})
        await self._save()

    async def async_delete(self, task_id: str) -> None:
        self.tasks = [t for t in self.tasks if t["id"] != task_id or t.get("kind")]
        await self._save()

    async def async_done(self, task: dict[str, Any]) -> int:
        """Erledigt. Feste Aufgaben kommen bei allen fälligen Terrarien ins Tagebuch."""
        if not task.get("kind"):
            task["since"] = dt_util.now().date().isoformat()
            await self._save()
            return 1
        due = next(s["due"] for s in self.state() if s["id"] == task["id"])
        for rt in self._runtimes():
            if rt.entry.entry_id in due:
                await rt.async_log(task["kind"])
        return len(due)
