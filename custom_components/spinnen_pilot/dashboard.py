"""Die Seite „Spinnen“ im Menü: ein normales, bearbeitbares Dashboard.

Solange niemand es bearbeitet, baut es sich selbst auf (Strategie in frontend/spinnen-pilot.js).
Übernommen aus Aquaterra Pilot von Teschler193 (MIT, siehe LICENSE).
"""
from __future__ import annotations

from typing import Any

from homeassistant.components import frontend
from homeassistant.components.lovelace.const import ConfigNotFound
from homeassistant.components.lovelace.dashboard import LovelaceStorage
from homeassistant.core import HomeAssistant
from homeassistant.helpers.json import json_bytes, json_fragment

URL_PATH = "spinnen-pilot"
TITLE = "Spinnen"
ICON = "mdi:spider"
DEFAULT_CONFIG: dict[str, Any] = {"strategy": {"type": "custom:spinnen-pilot"}}


class SpiderDashboard(LovelaceStorage):
    async def async_load(self, force: bool) -> dict[str, Any]:
        try:
            return await super().async_load(force)
        except ConfigNotFound:
            return DEFAULT_CONFIG

    async def async_json(self, force: bool) -> json_fragment:
        try:
            return await super().async_json(force)
        except ConfigNotFound:
            return json_fragment(json_bytes(DEFAULT_CONFIG))


def register_dashboard(hass: HomeAssistant) -> None:
    dashboards = hass.data["lovelace"].dashboards
    if URL_PATH in dashboards:
        raise ValueError(f"/{URL_PATH} gibt es schon")
    page = SpiderDashboard(hass, {
        "id": "spinnen_pilot", "url_path": URL_PATH, "title": TITLE, "icon": ICON,
        "require_admin": False, "show_in_sidebar": True, "mode": "storage",
    })
    frontend.async_register_built_in_panel(
        hass, "lovelace", sidebar_title=TITLE, sidebar_icon=ICON, frontend_url_path=URL_PATH,
        config={"mode": "storage"}, require_admin=False,
    )
    dashboards[URL_PATH] = page
