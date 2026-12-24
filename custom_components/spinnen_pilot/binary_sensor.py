"""Klima-Problem und fällige Fütterung."""
from __future__ import annotations

from homeassistant.components.binary_sensor import BinarySensorDeviceClass, BinarySensorEntity
from homeassistant.util import dt as dt_util

from .entity import SpiderEntity


async def async_setup_entry(hass, entry, async_add_entities) -> None:
    rt = entry.runtime_data
    async_add_entities([
        ProblemSensor(rt, "binary_sensor", "problem", "problem"),
        FeedingDueSensor(rt, "binary_sensor", "feeding_due", "fuetterung_faellig"),
    ])


class ProblemSensor(SpiderEntity, BinarySensorEntity):
    _attr_device_class = BinarySensorDeviceClass.PROBLEM

    @property
    def is_on(self) -> bool:
        return bool(self.runtime.climate.active)

    @property
    def extra_state_attributes(self) -> dict:
        return {"messages": list(self.runtime.climate.active.values())}


class FeedingDueSensor(SpiderEntity, BinarySensorEntity):
    _attr_icon = "mdi:food-drumstick-outline"

    @property
    def is_on(self) -> bool:
        due = self.runtime.next_feeding
        return due is not None and due <= dt_util.now().date()
