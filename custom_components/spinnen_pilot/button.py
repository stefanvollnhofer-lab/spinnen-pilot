"""Knöpfe zum schnellen Eintragen, auch für Automationen und NFC-Tags."""
from __future__ import annotations

from homeassistant.components.button import ButtonEntity
from homeassistant.const import EntityCategory

from .entity import SpiderEntity


async def async_setup_entry(hass, entry, async_add_entities) -> None:
    rt = entry.runtime_data
    async_add_entities([
        LogButton(rt, "button", "log_feeding", "gefuettert", "feeding", "mdi:food-drumstick"),
        LogButton(rt, "button", "log_spray", "besprueht", "spray", "mdi:spray"),
    ])


class LogButton(SpiderEntity, ButtonEntity):
    _attr_entity_category = EntityCategory.CONFIG

    def __init__(self, runtime, platform, key, object_id, kind, icon) -> None:
        super().__init__(runtime, platform, key, object_id)
        self._kind = kind
        self._attr_icon = icon

    async def async_press(self) -> None:
        await self.runtime.async_log(self._kind)
