"""Gemeinsame Basis der Entitäten einer Spinne."""
from __future__ import annotations

import re

from homeassistant.const import EntityCategory
from homeassistant.helpers.device_registry import DeviceInfo
from homeassistant.helpers.dispatcher import async_dispatcher_connect
from homeassistant.helpers.entity import Entity
from homeassistant.util import slugify

from .logic import DOMAIN, opt
from .runtime import SpiderRuntime, signal


class SpiderEntity(Entity):
    _attr_has_entity_name = True
    _attr_should_poll = False
    _attr_entity_category = EntityCategory.DIAGNOSTIC  # so nicht automatisch an Alexa/Google/Assist

    def __init__(self, runtime: SpiderRuntime, platform: str, key: str, object_id: str) -> None:
        self.runtime = runtime
        entry = runtime.entry
        self._attr_unique_id = f"{entry.entry_id}_{key}"
        self._attr_translation_key = key
        # spinne_… statt terrarium_…: eigene Automationen suchen die Klimasensoren über sensor.terrarium_…
        name = re.sub(r"^terrarium\s+", "", entry.title, flags=re.IGNORECASE)
        self.entity_id = f"{platform}.spinne_{slugify(name)}_{object_id}"
        self._attr_device_info = DeviceInfo(
            identifiers={(DOMAIN, entry.entry_id)}, name=entry.title,
            manufacturer="Spinnen-Pilot", model=str(opt(runtime.cfg, "species")),
        )

    async def async_added_to_hass(self) -> None:
        await super().async_added_to_hass()
        self.async_on_remove(async_dispatcher_connect(
            self.hass, signal(self.runtime.entry.entry_id), self.async_write_ha_state))
