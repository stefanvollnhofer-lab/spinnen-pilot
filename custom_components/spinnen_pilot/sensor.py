"""Zustand, letzte Fütterung/Häutung/Besprühung, nächste Fütterung, Fresshaut."""
from __future__ import annotations

from homeassistant.components.sensor import SensorDeviceClass, SensorEntity

from . import logic
from .entity import SpiderEntity


async def async_setup_entry(hass, entry, async_add_entities) -> None:
    rt = entry.runtime_data
    async_add_entities([
        StateSensor(rt, "sensor", "state", "zustand"),
        LastSensor(rt, "sensor", "last_fed", "letzte_fuetterung", "feeding", "mdi:food-drumstick-outline"),
        LastSensor(rt, "sensor", "last_moult", "letzte_haeutung", "moult", "mdi:autorenew"),
        LastSensor(rt, "sensor", "last_spray", "zuletzt_besprueht", "spray", "mdi:spray"),
        NextFeedingSensor(rt, "sensor", "next_feeding", "naechste_fuetterung"),
        InstarSensor(rt, "sensor", "instar", "fresshaut"),
    ])


class StateSensor(SpiderEntity, SensorEntity):
    _attr_device_class = SensorDeviceClass.ENUM
    _attr_options = ["ok", "hungry", "premoult", "warning", "empty"]
    _attr_icon = "mdi:spider"

    @property
    def native_value(self):
        return self.runtime.state


class LastSensor(SpiderEntity, SensorEntity):
    _attr_device_class = SensorDeviceClass.TIMESTAMP

    def __init__(self, runtime, platform, key, object_id, kind, icon) -> None:
        super().__init__(runtime, platform, key, object_id)
        self._kind = kind
        self._attr_icon = icon

    @property
    def native_value(self):
        return logic.last_ts(self.runtime.entries, self._kind)


class NextFeedingSensor(SpiderEntity, SensorEntity):
    _attr_device_class = SensorDeviceClass.DATE
    _attr_icon = "mdi:calendar-clock"

    @property
    def native_value(self):
        return self.runtime.next_feeding


class InstarSensor(SpiderEntity, SensorEntity):
    _attr_icon = "mdi:counter"

    @property
    def native_value(self):
        return logic.instar(self.runtime.entries)
