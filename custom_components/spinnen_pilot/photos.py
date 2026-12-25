"""Fotos je Spinne. Sie liegen in /config/spinnen_pilot, sind also im Backup und nicht öffentlich abrufbar."""
from __future__ import annotations

import base64
import binascii
import shutil
from pathlib import Path

from homeassistant.core import HomeAssistant

from .logic import DOMAIN

MAX_PHOTOS = 200


def folder(hass: HomeAssistant, entry_id: str) -> Path:
    return Path(hass.config.path(DOMAIN)) / entry_id


def _file(base: Path, photo_id: str, thumb: bool) -> Path:
    return base / f"{photo_id}{'_s' if thumb else ''}.jpg"


def decode(text: str) -> bytes | None:
    """Nur JPEG; die Karte wandelt jedes Bild vorher um."""
    try:
        data = base64.b64decode(text, validate=True)
    except (binascii.Error, ValueError):
        return None
    return data if data[:3] == b"\xff\xd8\xff" else None


def save(base: Path, photo_id: str, image: bytes, thumb: bytes) -> None:
    base.mkdir(parents=True, exist_ok=True)
    _file(base, photo_id, False).write_bytes(image)
    _file(base, photo_id, True).write_bytes(thumb)


def load(base: Path, photo_id: str, thumb: bool) -> str | None:
    try:
        return base64.b64encode(_file(base, photo_id, thumb).read_bytes()).decode()
    except OSError:
        return None


def delete(base: Path, photo_id: str) -> None:
    for thumb in (False, True):
        _file(base, photo_id, thumb).unlink(missing_ok=True)


def delete_all(base: Path) -> None:
    shutil.rmtree(base, ignore_errors=True)
