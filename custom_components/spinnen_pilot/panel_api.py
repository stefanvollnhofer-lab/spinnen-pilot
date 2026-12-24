"""Zugang für ein eigenes Display (ESP32): Stand abholen, Einträge schicken. Braucht ein HA-Token."""
from __future__ import annotations

import re
from datetime import timedelta

import voluptuous as vol
from homeassistant.components.http import KEY_HASS, HomeAssistantView
from homeassistant.components.http.data_validator import RequestDataValidator
from homeassistant.util import dt as dt_util

from . import logic
from .logic import DOMAIN, KINDS


def _place(title: str) -> str:
    """„Terrarium 1.2 Andros“ -> „1.2“"""
    m = re.search(r"\d+\.\d+", title)
    return m.group() if m else title


def _runtimes(hass) -> list:
    return [rt for e in hass.config_entries.async_entries(DOMAIN) if (rt := getattr(e, "runtime_data", None))]


class DisplayView(HomeAssistantView):
    url = f"/api/{DOMAIN}/display"
    name = f"api:{DOMAIN}:display"

    async def get(self, request):
        """Tage als Zahl seit 1.1.1970 (Ortszeit), 0 = noch nie."""
        def day(value) -> int:
            if value is None:
                return 0
            value = dt_util.as_local(value).date() if hasattr(value, "hour") else value
            return value.toordinal() - 719163

        out = {}
        for rt in _runtimes(request.app[KEY_HASS]):
            e = rt.entries
            out[_place(rt.entry.title)] = {
                "s": rt.state if rt.state != "warning" else logic.state_of(
                    {}, rt.premoult, rt.next_feeding, dt_util.now().date()),
                "c": logic.look(rt.entry.title, rt.cfg),
                "n": day(rt.next_feeding), "i": logic.instar(e) or 0,
                **{k: day(logic.last_ts(e, kind)) for k, kind in (
                    ("f", "feeding"), ("m", "moult"), ("w", "spray"), ("u", "substrate"), ("r", "cleaning"), ("k", "cocoon"))},
            }
        return self.json(out)

    @RequestDataValidator(vol.Schema({
        vol.Required("id"): vol.All(str, vol.Match(r"^[0-9a-f]{8,16}$")),
        vol.Required("place"): str,
        vol.Required("kind"): vol.In(list(KINDS)),
        vol.Optional("text", default=""): vol.All(str, vol.Length(max=200)),
        vol.Optional("ts", default=0): vol.Coerce(int),
        vol.Optional("on", default=True): bool,
    }))
    async def post(self, request, data):
        """Ein Eintrag. Dieselbe id zweimal (Antwort ging verloren) zählt nur einmal."""
        rt = next((r for r in _runtimes(request.app[KEY_HASS]) if _place(r.entry.title) == data["place"]), None)
        if rt is None:
            return self.json_message("Terrarium nicht gefunden", 404)
        if any(e["id"] == data["id"] for e in rt.entries):
            return self.json({"ok": True})
        now = dt_util.now()
        ts = dt_util.as_local(dt_util.utc_from_timestamp(data["ts"])) if data["ts"] else now
        if not now - timedelta(days=60) <= ts <= now + timedelta(minutes=2):
            ts = now  # Uhr am Display stand falsch
        if data["kind"] == "premoult":
            if data["on"] != rt.premoult:
                await rt.async_log("premoult", "begonnen" if data["on"] else "beendet", ts, {"on": data["on"]}, data["id"])
        else:
            await rt.async_log(data["kind"], data["text"], ts, None, data["id"])
        return self.json({"ok": True})
