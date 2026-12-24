# Spinnen-Pilot

> **Version 1.1:** läuft in Home Assistant 2026.12.3 mit neun Terrarien.

Home-Assistant-Integration für Springspinnen: Klima, Fütterung, Häutung und Tagebuch je Terrarium.

Umgebaut aus [Aquaterra Pilot 0.4.2](https://github.com/Teschler193/aquaterra-pilot) von Teschler193 (MIT-Lizenz, siehe `LICENSE`).
Das unveränderte Original liegt in `original/`.

## Was es macht
- **Klima:** Warnung nach 15 Minuten außerhalb der Grenzen, „zu feucht“ erst nach 60 Minuten.
- **Besprühen:** wird am schnellen Anstieg der Feuchte erkannt und eingetragen. Feuchte-Warnungen ruhen danach 3 Stunden, Temperatur-Warnungen nicht.
- **Fütterung:** Abstand in Tagen je Spinne. Verweigertes Futter: nächster Versuch am Folgetag.
- **Häutung:** „Häutungsruhe“ stoppt die Futter-Erinnerung. Nach der Häutung gibt es einige Tage Wartezeit; die Fresshaut zählt mit.
- **Tagebuch:** auch nachträglich mit Datum, Einträge lassen sich löschen.
- **Farben:** Männchen schwarz-weiß, Weibchen wie bei ihrer Lokalform üblich (erkannt am Namen: Bahama, Andros, Soroa, Nord Florida, Apalachicola, Bahoruco). In den Einstellungen lässt sich auch eine feste Farbe wählen.
- **Pflege:** Reinigung, Substratkontrolle und Kokon im Tagebuch.
- **Leer:** Ein Terrarium ohne Tier misst weiter, warnt und erinnert aber nicht.
- **Eigenes Display:** `GET`/`POST /api/spinnen_pilot/display` (mit HA-Token) liefert den Stand je Terrarium und nimmt Einträge an.
- **Seite „Spinnen“** im Menü mit Übersicht und einem Reiter je Spinne.

Es schaltet keine Geräte. Handymeldungen gibt es nur, wenn in den Einstellungen der Spinne ein Handy ausgewählt ist.

## Installieren oder aktualisieren
**Über HACS:** Menü oben rechts → „Benutzerdefinierte Repositories“ → `https://github.com/stefanvollnhofer-lab/spinnen-pilot`, Typ „Integration“ → herunterladen → Home Assistant neu starten.
Danach: Einstellungen → Geräte & Dienste → Integration hinzufügen → „Spinnen-Pilot“.

**Von Hand:** `custom_components/spinnen_pilot` nach `/config/custom_components/` in Home Assistant kopieren, dann neu starten.
Bei Änderungen an der Karte die Version in `manifest.json` erhöhen, sonst zeigt der Browser die alte.

## Testen am PC
- Regeln: `python -m unittest discover -s tests`
- Karten: `python tools/server.py`, dann http://localhost:8799/tools/vorschau.html (`#nacht` für die Nachtansicht)
