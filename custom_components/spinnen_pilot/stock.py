"""Futtervorrat: gilt für alle Spinnen gemeinsam."""
from __future__ import annotations

from typing import Any

from homeassistant.core import HomeAssistant
from homeassistant.helpers.storage import Store
from homeassistant.util import dt as dt_util

from . import logic
from .logic import DOMAIN


class Stock:
    def __init__(self, hass: HomeAssistant) -> None:
        self.hass = hass
        self.store: Store = Store(hass, 1, f"{DOMAIN}.stock")
        self.items: list[dict[str, Any]] = []

    async def async_load(self) -> None:
        self.items = (await self.store.async_load() or {}).get("items", [])

    async def _put(self, food: str, *new: dict[str, Any]) -> None:
        self.items = [i for i in self.items if i["food"].casefold() != food.casefold()] + list(new)
        await self.store.async_save({"items": self.items})

    async def async_set(self, item: dict[str, Any]) -> None:
        await self._put(item["food"], item)

    async def async_delete(self, food: str) -> None:
        await self._put(food)

    def state(self) -> dict[str, Any]:
        runtimes = [rt for e in self.hass.config_entries.async_entries(DOMAIN) if (rt := getattr(e, "runtime_data", None))]
        return logic.stock_state(self.items, [(rt.entries, rt.cfg) for rt in runtimes], dt_util.now().date())
