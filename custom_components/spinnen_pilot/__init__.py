"""Spinnen-Pilot: Klima, Fütterung, Häutung und Tagebuch für Springspinnen."""
from __future__ import annotations

import json
import logging
from datetime import timedelta
from pathlib import Path

import homeassistant.helpers.config_validation as cv
import voluptuous as vol
from homeassistant.components import websocket_api
from homeassistant.components.frontend import add_extra_js_url
from homeassistant.components.http import StaticPathConfig
from homeassistant.config_entries import ConfigEntry
from homeassistant.const import Platform
from homeassistant.core import HomeAssistant, callback
from homeassistant.helpers.storage import Store
from homeassistant.helpers.typing import ConfigType
from homeassistant.util import dt as dt_util

from . import logic
from .dashboard import register_dashboard
from .holiday import Holiday
from .logic import DOMAIN, HOLIDAY, KINDS
from .panel_api import AppView, DisplayView
from .runtime import SpiderRuntime
from .stock import Stock

_LOGGER = logging.getLogger(__name__)

CONFIG_SCHEMA = cv.config_entry_only_config_schema(DOMAIN)
PLATFORMS = [Platform.BINARY_SENSOR, Platform.BUTTON, Platform.SENSOR, Platform.SWITCH]
CARD_FILE = "spinnen-pilot.js"


def _runtime(hass: HomeAssistant, entry_id: str) -> SpiderRuntime | None:
    entry = hass.config_entries.async_get_entry(entry_id)
    return getattr(entry, "runtime_data", None) if entry and entry.domain == DOMAIN else None


@websocket_api.websocket_command({vol.Required("type"): f"{DOMAIN}/list"})
@callback
def ws_list(hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict) -> None:
    """Alle Spinnen mit ihrem aktuellen Stand, nach Namen sortiert."""
    runtimes = [rt for e in hass.config_entries.async_entries(DOMAIN) if (rt := getattr(e, "runtime_data", None))]
    connection.send_result(msg["id"], [rt.as_dict() for rt in sorted(runtimes, key=lambda r: r.entry.title)])


@websocket_api.websocket_command({
    vol.Required("type"): f"{DOMAIN}/log",
    vol.Required("entry_id"): str,
    vol.Optional("limit", default=100): vol.All(int, vol.Range(min=1, max=3500)),
})
@callback
def ws_log(hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict) -> None:
    """Tagebuch, neueste zuerst."""
    if (rt := _runtime(hass, msg["entry_id"])) is None:
        connection.send_error(msg["id"], "not_found", "Spinne nicht gefunden")
        return
    connection.send_result(msg["id"], [{**e, "label": KINDS[e["kind"]]} for e in reversed(rt.entries[-msg["limit"]:])])


@websocket_api.websocket_command({
    vol.Required("type"): f"{DOMAIN}/log_add",
    vol.Required("entry_id"): str,
    vol.Required("kind"): vol.In([k for k in KINDS if k != "premoult"]),
    vol.Optional("text", default=""): vol.All(str, vol.Length(max=500)),
    vol.Optional("ts"): str,
    vol.Optional("instar"): vol.All(int, vol.Range(min=1, max=20)),
})
@websocket_api.async_response
async def ws_log_add(hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict) -> None:
    """Eintrag hinzufügen, mit ts auch nachträglich."""
    if (rt := _runtime(hass, msg["entry_id"])) is None:
        connection.send_error(msg["id"], "not_found", "Spinne nicht gefunden")
        return
    ts = None
    if "ts" in msg:
        ts = logic.parse_ts(msg["ts"])
        if ts is None or ts > dt_util.now() + timedelta(minutes=2):
            connection.send_error(msg["id"], "invalid_format", "Zeitpunkt ungültig oder in der Zukunft")
            return
        ts = dt_util.as_local(ts)
    data = {"instar": msg["instar"]} if msg["kind"] == "moult" and "instar" in msg else None
    connection.send_result(msg["id"], await rt.async_log(msg["kind"], msg["text"], ts, data))


@websocket_api.websocket_command({
    vol.Required("type"): f"{DOMAIN}/log_delete",
    vol.Required("entry_id"): str,
    vol.Required("log_id"): str,
})
@websocket_api.async_response
async def ws_log_delete(hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict) -> None:
    rt = _runtime(hass, msg["entry_id"])
    if rt is None or not await rt.async_log_delete(msg["log_id"]):
        connection.send_error(msg["id"], "not_found", "Eintrag nicht gefunden")
        return
    connection.send_result(msg["id"])


@websocket_api.websocket_command({
    vol.Required("type"): f"{DOMAIN}/premoult",
    vol.Required("entry_id"): str,
    vol.Required("on"): bool,
})
@websocket_api.async_response
async def ws_premoult(hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict) -> None:
    if (rt := _runtime(hass, msg["entry_id"])) is None:
        connection.send_error(msg["id"], "not_found", "Spinne nicht gefunden")
        return
    await rt.async_set_premoult(msg["on"])
    connection.send_result(msg["id"])


@websocket_api.websocket_command({
    vol.Required("type"): f"{DOMAIN}/stage",
    vol.Required("entry_id"): str,
    vol.Required("stage"): vol.In(["unknown", *logic.STAGES]),
})
@websocket_api.async_response
async def ws_stage(hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict) -> None:
    """Alter der Spinne ändern; davon hängt der Fütterungsabstand ab."""
    if (rt := _runtime(hass, msg["entry_id"])) is None:
        connection.send_error(msg["id"], "not_found", "Spinne nicht gefunden")
        return
    rt.set_stage(msg["stage"])
    await rt.async_tick()
    connection.send_result(msg["id"])


@websocket_api.websocket_command({
    vol.Required("type"): f"{DOMAIN}/log_edit",
    vol.Required("entry_id"): str,
    vol.Required("log_id"): str,
    vol.Required("kind"): vol.In(["feeding", "refused", "skipped"]),
    vol.Optional("text", default=""): vol.All(str, vol.Length(max=500)),
})
@websocket_api.async_response
async def ws_log_edit(hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict) -> None:
    """Nach der Antwort in der Handymeldung: Futter oder Grund nachtragen."""
    rt = _runtime(hass, msg["entry_id"])
    if rt is None or not await rt.async_log_edit(msg["log_id"], msg["kind"], msg["text"]):
        connection.send_error(msg["id"], "not_found", "Eintrag nicht gefunden")
        return
    connection.send_result(msg["id"])


@websocket_api.websocket_command({vol.Required("type"): f"{DOMAIN}/stock"})
@callback
def ws_stock(hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict) -> None:
    """Futtervorrat und wie lange er reicht."""
    connection.send_result(msg["id"], hass.data[DOMAIN].state())


@websocket_api.websocket_command({
    vol.Required("type"): f"{DOMAIN}/stock_set",
    vol.Required("food"): vol.All(str, vol.Strip, vol.Length(min=1, max=60), vol.Match(r"^[^,]+$")),
    vol.Optional("count", default=None): vol.Any(None, vol.All(int, vol.Range(min=0, max=100000))),
    vol.Optional("per", default=1): vol.All(int, vol.Range(min=1, max=1000)),
    vol.Required("bought"): cv.date,
    vol.Optional("keep_days", default=None): vol.Any(None, vol.All(int, vol.Range(min=1, max=365))),
})
@websocket_api.async_response
async def ws_stock_set(hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict) -> None:
    """Futter zählen oder neu anlegen. Ein Name kommt nur einmal vor."""
    if msg["count"] is None and msg["keep_days"] is None:
        connection.send_error(msg["id"], "invalid_format", "Bitte Stückzahl oder Haltbarkeit angeben")
        return
    await hass.data[DOMAIN].async_set({
        "food": msg["food"], "count": msg["count"], "per": msg["per"], "bought": msg["bought"].isoformat(),
        "keep_days": msg["keep_days"], "counted": dt_util.now().isoformat()})
    connection.send_result(msg["id"])


@websocket_api.websocket_command({vol.Required("type"): f"{DOMAIN}/stock_delete", vol.Required("food"): str})
@websocket_api.async_response
async def ws_stock_delete(hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict) -> None:
    await hass.data[DOMAIN].async_delete(msg["food"])
    connection.send_result(msg["id"])


@websocket_api.websocket_command({vol.Required("type"): f"{DOMAIN}/holiday"})
@callback
def ws_holiday(hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict) -> None:
    """Urlaub mit Tagesplan für die Vertretung."""
    connection.send_result(msg["id"], hass.data[HOLIDAY].state())


@websocket_api.websocket_command({
    vol.Required("type"): f"{DOMAIN}/holiday_set",
    vol.Required("from"): cv.date,
    vol.Required("to"): cv.date,
    vol.Optional("spray", default=0): vol.All(int, vol.Range(min=0, max=14)),
    vol.Optional("note", default=""): vol.All(str, vol.Length(max=1000)),
})
@websocket_api.async_response
async def ws_holiday_set(hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict) -> None:
    first, end = msg["from"], msg["to"]
    if end < first or end < dt_util.now().date() or (end - first).days >= logic.HOLIDAY_MAX_DAYS:
        connection.send_error(msg["id"], "invalid_format", f"Bitte einen Zeitraum bis {logic.HOLIDAY_MAX_DAYS} Tage wählen, der noch nicht vorbei ist")
        return
    await hass.data[HOLIDAY].async_edit({"from": first.isoformat(), "to": end.isoformat(), "spray": msg["spray"], "note": msg["note"].strip()})
    connection.send_result(msg["id"])


@websocket_api.websocket_command({vol.Required("type"): f"{DOMAIN}/holiday_finish", vol.Required("fed"): bool})
@websocket_api.async_response
async def ws_holiday_finish(hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict) -> None:
    """Urlaub beenden oder löschen, auf Wunsch die Fütterungen laut Plan nachtragen."""
    connection.send_result(msg["id"], {"count": await hass.data[HOLIDAY].async_finish(msg["fed"])})


@websocket_api.websocket_command({vol.Required("type"): f"{DOMAIN}/holiday_calendar", vol.Required("on"): bool})
@websocket_api.async_response
async def ws_holiday_calendar(hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict) -> None:
    """Reisen aus dem Kalender übernehmen oder nicht."""
    await hass.data[HOLIDAY].async_use_calendar(msg["on"])
    connection.send_result(msg["id"])


def _version() -> str:
    return json.loads((Path(__file__).parent / "manifest.json").read_text(encoding="utf-8"))["version"]


async def async_setup(hass: HomeAssistant, config: ConfigType) -> bool:
    """Karten laden, Befehle und die Seite im Menü anmelden."""
    await hass.http.async_register_static_paths(
        [StaticPathConfig(f"/{DOMAIN}", str(Path(__file__).parent / "frontend"), cache_headers=False)]
    )
    for command in (ws_list, ws_log, ws_log_add, ws_log_delete, ws_premoult, ws_stage,
                    ws_log_edit, ws_stock, ws_stock_set, ws_stock_delete,
                    ws_holiday, ws_holiday_set, ws_holiday_finish, ws_holiday_calendar):
        websocket_api.async_register_command(hass, command)
    hass.data[DOMAIN] = stock = Stock(hass)
    await stock.async_load()
    hass.data[HOLIDAY] = holiday = Holiday(hass)
    await holiday.async_load()
    holiday.async_watch()
    hass.http.register_view(DisplayView())
    hass.http.register_view(AppView())
    version = await hass.async_add_executor_job(_version)
    add_extra_js_url(hass, f"/{DOMAIN}/{CARD_FILE}?v={version}")
    try:
        register_dashboard(hass)
    except Exception:  # noqa: BLE001 - ohne Menüseite laufen Spinnen und Karten trotzdem
        _LOGGER.warning("Die Seite im Menü konnte nicht angelegt werden", exc_info=True)
    return True


async def async_setup_entry(hass: HomeAssistant, entry: ConfigEntry) -> bool:
    runtime = SpiderRuntime(hass, entry)
    await runtime.async_start()
    entry.runtime_data = runtime
    entry.async_on_unload(runtime.async_stop)
    entry.async_on_unload(entry.add_update_listener(_reload))
    await hass.config_entries.async_forward_entry_setups(entry, PLATFORMS)
    return True


async def _reload(hass: HomeAssistant, entry: ConfigEntry) -> None:
    if entry.runtime_data.cfg != dict(entry.data):  # nicht nach set_stage, dort ist alles schon übernommen
        await hass.config_entries.async_reload(entry.entry_id)


async def async_unload_entry(hass: HomeAssistant, entry: ConfigEntry) -> bool:
    return await hass.config_entries.async_unload_platforms(entry, PLATFORMS)


async def async_remove_entry(hass: HomeAssistant, entry: ConfigEntry) -> None:
    """Spinne gelöscht: ihr Tagebuch mit entfernen."""
    await Store(hass, 1, f"{DOMAIN}.{entry.entry_id}").async_remove()
