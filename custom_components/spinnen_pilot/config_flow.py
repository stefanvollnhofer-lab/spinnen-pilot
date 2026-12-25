"""Einrichtung und spätere Änderung einer Spinne: ein Formular für alles."""
from __future__ import annotations

from typing import Any

import voluptuous as vol
from homeassistant.config_entries import ConfigEntry, ConfigFlow, OptionsFlow
from homeassistant.core import HomeAssistant, callback
from homeassistant.helpers import selector as s

from .logic import DOMAIN, opt


def _number(low: float, high: float, step: float, unit: str) -> s.NumberSelector:
    return s.NumberSelector(s.NumberSelectorConfig(
        min=low, max=high, step=step, unit_of_measurement=unit, mode=s.NumberSelectorMode.BOX))


def _select(key: str, options: list[str]) -> s.SelectSelector:
    return s.SelectSelector(s.SelectSelectorConfig(
        options=options, translation_key=key, mode=s.SelectSelectorMode.DROPDOWN))


def _schema(hass: HomeAssistant, cfg: dict[str, Any], with_name: bool) -> vol.Schema:
    phones = sorted(f"notify.{n}" for n in hass.services.async_services().get("notify", {}))
    fields: dict[Any, Any] = {vol.Required("name"): s.TextSelector()} if with_name else {}

    def add(key: str, sel: Any) -> None:
        fields[vol.Required(key, default=opt(cfg, key))] = sel

    def sensor(key: str, device_class: str) -> None:
        fields[vol.Optional(key, description={"suggested_value": cfg.get(key)})] = s.EntitySelector(
            s.EntitySelectorConfig(domain=["sensor"], device_class=[device_class]))

    add("empty", s.BooleanSelector())
    add("species", s.TextSelector())
    add("sex", _select("sex", ["unknown", "female", "male"]))
    add("stage", _select("stage", ["unknown", "spiderling", "juvenile", "subadult", "adult"]))
    add("color", _select("color", ["auto", "grey", "orange", "brown", "black"]))
    sensor("temp_entity", "temperature")
    sensor("hum_entity", "humidity")
    add("temp_low", _number(5, 35, 0.5, "°C"))
    add("temp_high", _number(15, 45, 0.5, "°C"))
    add("temp_night", _number(5, 35, 0.5, "°C"))
    add("goal_low", _number(5, 40, 0.5, "°C"))
    add("goal_high", _number(5, 45, 0.5, "°C"))
    add("day_from", s.TimeSelector())
    add("day_to", s.TimeSelector())
    add("hum_low", _number(0, 95, 1, "%"))
    add("hum_high", _number(5, 100, 1, "%"))
    add("spray_detect", s.BooleanSelector())
    add("spray_rise", _number(3, 40, 1, "%"))
    add("spray_pause_h", _number(0, 24, 0.5, "h"))
    add("feed_auto", s.BooleanSelector())
    add("feed_days", _number(1, 30, 1, "Tage"))
    add("moult_wait_days", _number(0, 21, 1, "Tage"))
    add("foods", s.TextSelector())
    add("remind_at", s.TimeSelector())
    add("notify", s.SelectSelector(s.SelectSelectorConfig(
        options=phones, multiple=True, custom_value=True, mode=s.SelectSelectorMode.DROPDOWN)))
    return vol.Schema(fields)


def _errors(data: dict[str, Any]) -> dict[str, str]:
    if data["temp_low"] >= data["temp_high"]:
        return {"temp_low": "limits"}
    if data["goal_low"] >= data["goal_high"]:
        return {"goal_low": "limits"}
    if data["hum_low"] >= data["hum_high"]:
        return {"hum_low": "limits"}
    return {}


class SpiderConfigFlow(ConfigFlow, domain=DOMAIN):
    VERSION = 1

    async def async_step_user(self, user_input: dict[str, Any] | None = None):
        errors: dict[str, str] = {}
        if user_input is not None and not (errors := _errors(user_input)):
            data = dict(user_input)
            return self.async_create_entry(title=data.pop("name").strip(), data=data)
        schema = _schema(self.hass, user_input or {}, True)
        if user_input:
            schema = self.add_suggested_values_to_schema(schema, user_input)
        return self.async_show_form(step_id="user", data_schema=schema, errors=errors)

    @staticmethod
    @callback
    def async_get_options_flow(config_entry: ConfigEntry) -> OptionsFlow:
        return SpiderOptionsFlow()


class SpiderOptionsFlow(OptionsFlow):
    async def async_step_init(self, user_input: dict[str, Any] | None = None):
        errors: dict[str, str] = {}
        if user_input is not None and not (errors := _errors(user_input)):
            self.hass.config_entries.async_update_entry(self.config_entry, data=dict(user_input))
            return self.async_create_entry(title="", data={})
        cfg = user_input or dict(self.config_entry.data)
        return self.async_show_form(step_id="init", data_schema=_schema(self.hass, cfg, False), errors=errors)
