"""Häutungsruhe: solange sie an ist, wird nicht ans Füttern erinnert."""
from __future__ import annotations

from homeassistant.components.switch import SwitchEntity
from homeassistant.const import EntityCategory

from .entity import SpiderEntity


async def async_setup_entry(hass, entry, async_add_entities) -> None:
    async_add_entities([PremoultSwitch(entry.runtime_data, "switch", "premoult", "haeutungsruhe")])


class PremoultSwitch(SpiderEntity, SwitchEntity):
    _attr_entity_category = EntityCategory.CONFIG
    _attr_icon = "mdi:sleep"

    @property
    def is_on(self) -> bool:
        return self.runtime.premoult

    async def async_turn_on(self, **kwargs) -> None:
        await self.runtime.async_set_premoult(True)

    async def async_turn_off(self, **kwargs) -> None:
        await self.runtime.async_set_premoult(False)
