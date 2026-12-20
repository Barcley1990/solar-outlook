# PV-Prognose für das Wandtablet

Die lokale Supervisor-App berechnet jede Minute die PV-Restproduktion, den Hausbedarf und den Speicherverlauf bis Sonnenuntergang. Sie fragt Open-Meteo alle 30 Minuten ab und liest die Stundenstatistik aus Home Assistant stündlich neu ein. Das Tablet zeigt die Ergebnisse an. Ein Neustart von Home Assistant erfordert keine Anmeldung am Tablet.

## Messwerte

Die App zieht die Wallbox-Ladeenergie vom Hausverbrauch der jeweiligen Stunde ab. Stunden ohne passende Messwerte oder mit negativer Differenz entfallen. Sie bildet pro Stunde den Median für Montag bis Freitag oder für Samstag und Sonntag. Bei weniger als drei Vergleichswerten verwendet sie alle passenden Tage. Für die kommenden 30 Minuten wird der aktuelle Verbrauch abzüglich Wallbox-Leistung mit abnehmender Gewichtung einbezogen. Fehlt die aktuelle Wallbox-Leistung, gilt das historische Profil.

Die Simulation beginnt beim gemessenen Ladezustand. Sie nimmt ab jetzt keine weitere Fahrzeugladung an. Die Anlage, die Wallbox und die übrigen Verbrauchsanzeigen bleiben unverändert.

## Betrieb

- Den Inhalt von `addon/` enthält auf dem Pi der Ordner `/addons/pv_prognose/`. Der Supervisor startet die App `local_pv_prognose` automatisch. Die App verwendet die Home-Assistant-API des Supervisors und öffnet keinen Netzwerkport.
- `pv-prognose.yaml` liegt unter `/config/templates/05-pv-prognose.yaml`. Die Vorlagensensoren reagieren auf das Ereignis `tablet_pv_forecast`.
- `pv-prognose.js` liegt unter `/config/www/wall-tablet/`. Die Modulressource `/local/wall-tablet/pv-prognose.js?v=3` registriert die Karte `custom:tablet-pv-forecast`.
- `sensor.pv_prognose_restproduktion` enthält die verbleibenden kWh und das Attribut `forecast`. Dessen Feld `now` ist der Berechnungszeitpunkt in Millisekunden seit 1970. Die Karte blendet Daten nach drei Minuten aus. Für Automatisierungen ebenfalls das Alter prüfen.
- `sensor.pv_prognose_speicher_sonnenuntergang` zeigt den erwarteten Ladestand in Prozent bis Sonnenuntergang. `sensor.pv_prognose_vollzeitpunkt` bleibt unbekannt, wenn heute kein weiterer vollständiger Ladevorgang erwartet wird.
- Tests im Projektordner mit `node --test *.test.mjs` ausführen.

## Ausfälle

Die App meldet jede Minute ein Ergebnis oder einen Fehler. Home Assistant aktualisiert `sensor.pv_prognose_status` und zeigt bei einer Störung eine dauerhafte Meldung an. Eine neue Ursache ersetzt die vorherige Meldung. Bei Status `OK` wird sie geschlossen. Der Reiter Prognose zeigt den Grund ebenfalls an.

- Fehlen einzelne Live-Leistungen, wird die Schätzung mit dem Verbrauchsprofil oder der Einstrahlungsprognose fortgesetzt. Fehlt der PV-Zähler, bleiben bisheriger und gesamter Tagesertrag leer.
- Bei ungültigen Wetterdaten, fehlender Statistik, fehlenden Speicherwerten oder unbekannter Reserve sind die Prognosesensoren nicht verfügbar. Die App versucht es nach einer Minute erneut. Ein Ausfall von Open-Meteo wird beim nächsten der halbstündlichen Abrufe erkannt.
- Haben Haus- und PV-Leistung seit über fünf Minuten keine Aktualisierung gemeldet, gilt die Haus-Verbindung als gestört. Statische Werte wie Kapazität und eine inaktive Wallbox dürfen unverändert bleiben. Ein einzelner eingefrorener, aber plausibler Wert ist dadurch nicht immer erkennbar.
- Home Assistant prüft jede Minute, ob der letzte Bericht länger als drei Minuten zurückliegt. Bei einem Ausfall von Home Assistant selbst kann dieser lokale Mechanismus keine Meldung zustellen.
