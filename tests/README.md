# Tests

Die Tests öffnen die App in einem echten Browser (Chromium, Handy-Größe) und prüfen, ob die wichtigsten Dinge funktionieren. Die App selbst braucht dafür nichts: kein npm, kein Build.

**Auf GitHub:** Die Tests laufen bei jedem Hochladen automatisch (Reiter „Actions“ → „Tests“). Ein rotes ✗ neben dem Commit heißt, dass etwas kaputt ist.

**Auf dem Rechner:**

```
npm install
npx playwright install chromium
npm test
```

## Was geprüft wird

- `app.spec.mjs` – Notizen speichern, Suche, Papierkorb, Zähler- und Vertragsfristen (mit festem Datum 30.9.2026), Teilen an die Kladde, Netzsperre
- `backup.spec.mjs` – Sicherung speichern und laden, Verschlüsselung und falsches Passwort, Zusammenführen, Schadcode in Sicherungsdateien, kaputte Dateien
- `more.spec.mjs` – Träume (Stimmung, Symbole, Statistik, Filter), Checklisten, Zähler neu starten und Verlauf bisheriger Serien, Kasten „Heute und die nächsten Tage“, Kalenderdatei (Erinnerungen, Maskierung, Zeilenumbruch), Einstellungen (Farbmodus, Bereiche, Startbereich, Papierkorb-Frist)
- `select.spec.mjs` – Mehrfachauswahl: gedrückt halten, „Alle auswählen“ oben, Farbe, Löschen mit Rückgängig, Bereichswechsel
- `folders.spec.mjs` – Ordner: anlegen, umbenennen, löschen, verschieben (Auswahl und Editor, Datum bleibt), Suche, Filter, Papierkorb, Sicherung mit und ohne Passwort, Zusammenführen, Schadcode
- `drag.spec.mjs` – Ziehen in Ordner: mit Maus und nachgebildeten Fingerberührungen, mehrere Karten, Abbrechen, Scrollen und Wischen bleiben unverändert, Kacheln und Liste nach links schieben zum Löschen
- `back.spec.mjs` – Zurück-Taste: schließt nur den obersten Schritt (Fenster, Notiz, Auswahl, Suche, Ordner), keine überflüssigen Schritte
- `sort.spec.mjs` – Anpinnen mit der Nadel auf der Karte (nichts verdeckt, nicht beim Auswählen), Ordner sortieren, Notizen sortieren (Titel, eigene Reihenfolge mit Maus und Finger), Zusammenführen
- `lists.spec.mjs` – Checklisten (erledigte unten, verschieben, Rückgängig), Notizen kopieren, Vorlagen (auch Sicherung und Schadcode), Ziele bei Zählern
- `archive.spec.mjs` – Archiv (archivieren, zurückholen, zählt nirgends mit, Sicherung), Suche (Treffer markieren, mehrere Wörter, Sonderzeichen, Schadcode), „Suche eingrenzen“
- `dates.spec.mjs` – Notizen mit Datum (Karte, „Heute und die nächsten Tage“, Kalenderdatei nur mit Titel, Sicherung und Schadcode), eigene Reihenfolge bei Zählern, Träumen und Verträgen
- `trash.spec.mjs` – Papierkorb in der Ordnerzeile: je Bereich getrennt, Karten wie sonst mit Knopf zum Wiederherstellen, Auswahl, kein versehentliches Ändern, endgültig löschen, leeren, Aufbewahrung, Zurück-Taste, Suche, schmale Handys
- `tidy.spec.mjs` – Aufgeräumte Notiz (Checklisten-Knopf, Leiste unten mit Fenstern, Anzeige unter dem Text, Zurück-Taste), Checkliste läuft beim Schreiben mit (auch mit nachgestellter Tastatur), und Optionen in Gruppen, jeweils mit Prüfung, dass jede Funktion noch da ist
- `robust.spec.mjs` – Kaputte und manipulierte Sicherungen, Kopien und Speicher: jedes Feld mit falschem Inhalt und Schadcode, Obergrenze beim Entschlüsseln
- `guide.spec.mjs` – Anleitung beim ersten Öffnen und in den Optionen, iPhone-Hinweis (nachgestellt), Vertrag auf schmalen Handys
- `lock.spec.mjs` – Gesperrt: nichts Lesbares im Speicher, in Kopien und Sicherungen, Passwort und Notfall-Code, automatisches Schließen, Zusammenführen, neues Handy, manipulierte und beschädigte Daten, schmale Handys
- `windows.spec.mjs` – Mehrere Fenster gleichzeitig, mit echter Uhr: nichts geht verloren, „Gesperrt“ bleibt gesperrt, Editor, Kopien, Abbruch beim Speichern
- `speed.spec.mjs` – Viele Einträge (Karten laden schrittweise, „Alle auswählen“ nimmt alle mit, Suche wartet auf eine Tipp-Pause), nur das Kästchen hakt ab, Tastatur, Vorlesefunktion und lesbare Schrift auf farbigen Karten
- `guard.spec.mjs` – Lange Links und Wörter (nichts wird breiter als der Bildschirm oder abgeschnitten), Teilen öffnet erst einen Entwurf, Zeitpunkte in der Zukunft verdrängen nichts
- `password.spec.mjs` – Schwache neue Passwörter ablehnen (ein Wort mit Anhang, zu wenige oder bekannte Wörter), Vorschlag und Stärkeanzeige, alte Passwörter gelten weiter, Sicherungen mit alter und neuer Rundenzahl, „Gesperrt“ schließt sich bei Leerlauf
- `details.spec.mjs` – Beträge mit Punkt oder Komma, halbe Monate und Zähler ohne Datum aus Sicherungen, 29. Februar in der Kalenderdatei, Jahr auf älteren Karten, Escape und Enter in Fragen, Offline-Speicher wird nicht durch andere Dateien überschrieben, Tippfehler im Jahr in allen Datumsfeldern, Einstellungen aus einer Sicherung (neues Gerät, Nachfrage, nur gültige Werte), alte Datums-Hinweise verschwinden, Escape im Farbfenster der Auswahl, Jahre/Monate/Tage am Monatsende, jährliche Zähler mit Datum in der Zukunft
- `offline.spec.mjs` – App ohne Internet, geänderte Dateien kommen auch ohne neue Versionsnummer an
- `files.spec.mjs` – Versionsnummern in `index.html` und `sw.js` gleich, Offline-Liste vollständig, Manifest, Netzsperre-Regeln

## Versionsnummer

Steht an zwei Stellen und muss gleich sein: `const VERSION='1.39'` in `index.html` und `const VERSION = 'kladde-v1.39'` in `sw.js`. Ein Test schlägt fehl, wenn sie auseinanderlaufen.

Vergessenes Hochzählen ist nicht mehr schlimm: Die Seite kommt immer frisch aus dem Netz, Icons, Schriften und Manifest werden im Hintergrund aktualisiert. Hochzählen räumt nur alte Offline-Speicher auf.

Kommt eine neue Datei dazu (Icon, Schrift), muss sie in `FILES` in `sw.js` eingetragen werden – sonst meldet `files.spec.mjs` das.
