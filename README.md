# Spinnen-Pilot

> **Version 1.7:** Fotos mit Vergleich, Fress-Statistik, Pflege-Erinnerungen und Export.

Home-Assistant-Integration für Springspinnen: Klima, Fütterung, Häutung und Tagebuch je Terrarium.

Eigene Lizenz, siehe `LICENSE`. Einzelne Teile stammen aus [Aquaterra Pilot 0.4.2](https://github.com/Teschler193/aquaterra-pilot) von Teschler193 und stehen weiter unter der MIT-Lizenz.
Das unveränderte Original liegt in `original/`.

## Was es macht
- **Klima:** Warnung nach 15 Minuten außerhalb der Grenzen, „zu feucht“ erst nach 60 Minuten.
- **Tag und Nacht:** Tagsüber gilt „Warnung unter“, nachts und in den ersten zwei Stunden nach Lichtbeginn eine eigene Grenze (18 °C). Dazu ein Zielbereich für den Tag (24–29 °C), der nur einen Hinweis gibt. Die Karte zeigt Tiefst- und Höchstwert von Tag und Nacht.
- **Stehende Messwerte:** Ändern sich Temperatur und Feuchte zwei Stunden lang gar nicht (mit nur einem Sensor sechs), kommt nichts Neues mehr an. Dann wird gewarnt, und die alten Werte lösen keine Klima-Warnung aus.
- **Rundgang:** einmal am Tag alle Terrarien durchgehen: Wasser, Futterreste, Hinterleib. Bei dünnem Hinterleib wird die Fütterung sofort fällig.
- **Besprühen:** wird am schnellen Anstieg der Feuchte erkannt und eingetragen. Feuchte-Warnungen ruhen danach 3 Stunden, Temperatur-Warnungen nicht.
- **Fütterung:** „Gefüttert?“ für eine oder mehrere Spinnen auf einmal. Ja: Futtertier auswählen. Nein: Grund auswählen, dann wird am nächsten Tag wieder gefragt.
- **Abstand nach Alter:** Spiderling 2, Jungtier 4, Subadult 5, Adult 6 Tage. Das Alter stellst du im Reiter „Einstellungen“ ein, sonst wird es aus der Fresshaut geschätzt. In den Einstellungen der Integration geht auch ein fester Abstand.
- **Häutung:** „Häutungsruhe“ stoppt die Futter-Erinnerung. Nach der Häutung gibt es einige Tage Wartezeit; die Fresshaut zählt mit. Verweigert eine Spinne zweimal nacheinander, wird Häutungsruhe vorgeschlagen. Die Karte zeigt die Tage zwischen den letzten Häutungen.
- **Futtervorrat:** Stückzahl, Portion und Haltbarkeit eintragen. Eingetragene Fütterungen werden abgezogen; ab 5 Tagen Rest erscheint ein Hinweis. Ein Zuchtansatz geht ohne Stückzahl, er reicht bis zum Ablauf.
- **Urlaub:** Zeitraum eingeben und eine Liste für die Vertretung bekommen: wer wann Futter bekommt und wann gesprüht wird. Solange wird nicht nach dem Füttern gefragt, Klima-Warnungen kommen weiter. Danach lassen sich die geplanten Fütterungen auf einmal eintragen.
- **Reisen aus dem Kalender:** Alle Kalender in Home Assistant werden jede halbe Stunde gelesen, 90 Tage voraus. Als Reise zählen Termine über mehrere Tage mit Wörtern wie Urlaub, Reise, Hotel, Ferienhaus, Camping oder Kreuzfahrt im Titel, dazu Hin- und Rückflug bis 30 Tage auseinander. Der Plan folgt dem Termin, bis du seinen Zeitraum von Hand änderst. Ein gelöschter Plan kommt nicht wieder. Abschalten geht im Reiter „Urlaub“.
- **Zucht:** Reifehäutung, Verpaarung, Kokon, Schlupf und Vereinzeln. Der Planer zeigt, wann der nächste Schritt ungefähr ansteht, und erinnert daran. Alles steht im Tagebuch des Weibchens; ein falscher Eintrag wird dort gelöscht.
- **Fotos:** je Spinne mit Datum, zwei Bilder lassen sich nebeneinander vergleichen. Sie werden verkleinert, ohne Ort und Kameradaten gespeichert und liegen in `/config/spinnen_pilot`, nicht öffentlich.
- **Fress-Statistik:** angenommen und verweigert in den letzten 90 Tagen, auch je Futtertier.
- **Pflege:** Reinigung (alle 30 Tage), Substrat (alle 14 Tage) und eigene Aufgaben, Abstände frei wählbar.
- **Export:** das Tagebuch als CSV-Datei für Excel.
- **Tagebuch:** auch nachträglich mit Datum, Einträge lassen sich löschen.
- **Farben:** Männchen schwarz-weiß, Weibchen wie bei ihrer Lokalform üblich (erkannt am Namen: Bahama, Andros, Soroa, Nord Florida, Apalachicola, Bahoruco). In den Einstellungen lässt sich auch eine feste Farbe wählen.
- **Pflege:** Reinigung, Substratkontrolle und Kokon im Tagebuch.
- **Leer:** Ein Terrarium ohne Tier misst weiter, warnt und erinnert aber nicht.
- **Eigenes Display:** `GET`/`POST /api/spinnen_pilot/display` (mit HA-Token) liefert den Stand je Terrarium und nimmt Einträge an.
- **Eigene Handy-App:** `GET /api/spinnen_pilot/app` liefert Fälliges, zu trockene Terrarien (nach einer Stunde) den Vorratshinweis offene Zuchtschritte (`breed`) und fällige Pflege (`care`). `POST` nimmt `{"kind": "feeding" | "skipped" | "spray", "places": ["1.1"]}` an; Futter oder Grund lassen sich danach unter „Gefüttert?“ nachtragen.
- **Seite „Spinnen“** im Menü mit Übersicht, einem Reiter je Spinne, „Zucht“, „Urlaub“ und „Einstellungen“.

Es schaltet keine Geräte. Handymeldungen gibt es nur, wenn in den Einstellungen der Spinne ein Handy ausgewählt ist.

### Woher die Abstände kommen
Die Pflegeanleitungen sind sich nicht einig, die Werte sind ein Mittelweg. Wichtiger als der Kalender ist der Hinterleib: Ist er dünn, früher füttern; ist er prall, warten.

| Quelle | Spiderling | Jungtier | Adult |
|---|---|---|---|
| [The Bio Dude](https://www.thebiodude.com/blogs/arachnid-caresheets/regal-jumping-spider-caresheet-and-bioactive-habitat-maintenance) | 3–4 Tage | 4–7 Tage | 5–7 Tage |
| [Exotics Source](https://exoticssource.com/blogs/exotic-topics/regal-jumping-spider-care-sheet) | 1–2 Tage | – | 3–4 Tage |
| [PetSmart](https://www.petsmart.com/learning-center/reptile-care/regal-jumping-spider-care-guide) | 5–7 Tage, ohne Unterschied nach Alter | | |

„Subadult“ hat keine eigene Quelle und liegt zwischen Jungtier und Adult. Auch die Zuordnung der Fresshaut (bis 3 Spiderling, 4–6 Jungtier, ab 7 Subadult) ist nur eine grobe Regel.

### Woher die Temperaturen kommen
Auch hier sind sich die Anleitungen nicht einig. Tagsüber nennt [Insektenliebe](https://insektenliebe.com/en/?p=150201) 24–28 °C, [Exotics Source](https://exoticssource.com/blogs/exotic-topics/regal-jumping-spider-care-sheet) 24–29 °C und [The Bio Dude](https://www.thebiodude.com/blogs/arachnid-caresheets/regal-jumping-spider-caresheet-and-bioactive-habitat-maintenance) 21–26 °C. Nachts darf es kühler werden; die Grenze von 18 °C ist geschätzt.

### Woher die Zuchtzeiten kommen
Es gibt nur grobe Angaben, deshalb zeigt der Planer Zeitfenster und keine festen Tage.

| Schritt | Fenster im Planer | Grundlage |
|---|---|---|
| Paarung bis Kokon | 2–6 Wochen | „wenige Wochen“ ([Exotics Source](https://exoticssource.com/blogs/exotic-topics/regal-jumping-spider-care-sheet)) |
| Kokon bis Schlupf | 3–6 Wochen | 2–3 Wochen bei Exotics Source, 1–4 Wochen bis 2 Monate bei [Haltern im Forum](https://www.tarantulaforum.com/threads/phidippus-regius-egg-sac-now-x-3.16502) |
| Schlupf bis Vereinzeln | 1–2 Wochen | geschätzt; dass vereinzelt werden muss, steht bei Exotics Source |

Als Schlupf zählt, wenn die Jungtiere den Kokon verlassen, nicht das Schlüpfen im Inneren.

## Installieren oder aktualisieren
**Über den Marketplace** (seit Home Assistant 2026.11 eingebaut, ersetzt HACS): Einstellungen → Marketplace → „Über Link hinzufügen“ → `https://github.com/stefanvollnhofer-lab/spinnen-pilot`, Typ „Integration“ → installieren. Dafür ist eine Anmeldung bei GitHub nötig. Nach einem Update Home Assistant neu starten.
Danach: Einstellungen → Geräte & Dienste → Integration hinzufügen → „Spinnen-Pilot“.

**Von Hand:** `custom_components/spinnen_pilot` nach `/config/custom_components/` in Home Assistant kopieren, dann neu starten.
Bei Änderungen an der Karte die Version in `manifest.json` erhöhen, sonst zeigt der Browser die alte.

## Testen am PC
- Regeln: `python -m unittest discover -s tests`
- Karten: `python tools/server.py`, dann http://localhost:8799/tools/vorschau.html (`#nacht` für die Nachtansicht)
