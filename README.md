# RoR Übungsplayer

Ein schlanker Übungsplayer für die Tunes von **Rhythms of Resistance**. Er läuft als
Website auf GitHub Pages und lässt sich am Handy wie eine App installieren.

Die Tunes, Noten und Samples kommen aus dem offiziellen
[RoR Player](https://github.com/beatboxjs/ror-player). Hier ist nur die Anzeige neu
und aufs Mitspielen ausgelegt.

## Was anders ist als beim offiziellen Player

- **Die Anzeige hängt nicht mehr.** Alle Schläge werden auf der Audio-Uhr des Browsers
  geplant. Bei jedem Bildschirm-Frame liest die Anzeige diese Uhr neu aus und berechnet
  daraus die Position. Ruckelt das Handy kurz, springt die Markierung an die richtige
  Stelle, statt hinterherzulaufen.
- **Notenzeilen wie auf dem Notenblatt.** Ein Takt (oder zwei) pro Zeile, mit klarer
  Markierung von Schlag und Takt. Die aktive Zeile scrollt automatisch mit. Wenn du
  selbst scrollst, wartet die Anzeige und bietet „Wieder mitlaufen“ an.
- **Mitspielen:** Du wählst dein Instrument. Seine Zeile wird hervorgehoben, auf Wunsch
  nach oben gestellt oder allein angezeigt. Oder du schaltest es stumm und spielst selbst.
- **Breaks wie beim Maestro:** Tippst du während des Spiels auf einen Break, kommt er nach
  dem aktuellen Durchlauf. Danach geht es zurück zum Tune. Ein zweiter Tipp wechselt sofort.
- Einzähler, Metronom-Klick, Tempo-Regler (das Tempo wird pro Tune gespeichert),
  Mixer, Favoriten, Suche und Kategorien.
- Beispiel-Abläufe aus dem offiziellen Player.
- Anzeige-Verzögerung für Bluetooth-Boxen einstellbar.
- Der Bildschirm bleibt beim Abspielen an.
- Funktioniert nach dem ersten Öffnen auch **offline**.

Tastatur: `Leertaste` Start/Stopp · `↑`/`↓` Tempo · `←`/`→` Pattern wechseln.

## Einrichten auf GitHub (einmalig, ca. 5 Minuten)

1. Auf GitHub ein neues Repository anlegen, z. B. `ror-uebungsplayer`. Öffentlich ist
   nötig, damit GitHub Pages im kostenlosen Tarif funktioniert.
2. Den Inhalt dieses Ordners hochladen, entweder im Browser per
   *Add file → Upload files* oder per Git:
   ```bash
   git init && git add . && git commit -m "RoR Übungsplayer"
   git branch -M main
   git remote add origin https://github.com/DEIN-NAME/ror-uebungsplayer.git
   git push -u origin main
   ```
   Achtung beim Hochladen im Browser: Der Ordner `.github` ist versteckt. Er muss
   mit hoch, sonst gibt es keine automatische Aktualisierung (siehe unten).
3. Im Repository unter **Settings → Pages** bei *Source* **GitHub Actions** auswählen.
4. Unter **Actions** den Workflow „Tunes aktualisieren & veröffentlichen“ starten oder auf
   den ersten Lauf warten. Danach ist die Seite erreichbar unter
   `https://DEIN-NAME.github.io/ror-uebungsplayer/`.

Ohne Actions geht es auch: Unter *Settings → Pages* „Deploy from a branch“ (`main`, `/root`)
wählen. Die Tunes sind schon im Repository enthalten.

### Als App aufs Handy

Die Seite im Browser öffnen, dann *Zum Startbildschirm hinzufügen*. Auf dem iPhone geht das
in Safari über das Teilen-Symbol. **iPhone:** Für den Ton muss der Lautlos-Schalter aus sein.

## Automatische Aktualisierung

Der Workflow in `.github/workflows/deploy.yml` läuft bei jedem Push und jeden Montag.
Er holt den aktuellen Stand des offiziellen RoR Players und erzeugt daraus
`data/tunes.json` und `audio/` neu. Gibt es Änderungen, committet er sie und
veröffentlicht die Seite neu. Neue Tunes erscheinen so ohne dein Zutun.

Von Hand geht es so (Node.js 20 oder neuer):

```bash
git clone --depth 1 https://github.com/beatboxjs/ror-player.git .ror-player
npm install --prefix tools
node tools/build-tunes.mjs .ror-player .
```

Lokal testen: `python3 -m http.server` im Ordner starten und `http://localhost:8000` öffnen.
Ein direkt geöffnetes `index.html` (file://) funktioniert nicht, weil der Browser dann die
Daten nicht lädt.

## Aufbau

| Datei | Inhalt |
|---|---|
| `index.html`, `css/app.css` | Oberfläche |
| `js/engine.js` | Audio-Engine: Sample-Wiedergabe, präzises Timing, Break-Warteschlange |
| `js/app.js` | Notenanzeige, Tune-Liste, Einstellungen |
| `sw.js`, `manifest.webmanifest` | Offline-Modus und App-Installation |
| `data/tunes.json` | alle Tunes und Breaks (automatisch erzeugt) |
| `audio/` | Instrument-Samples (automatisch kopiert) |
| `tools/build-tunes.mjs` | übernimmt die Tunes aus dem offiziellen Player |

## Lizenz

Tunes, Notation und Samples stammen aus dem
[RoR Player](https://github.com/beatboxjs/ror-player). Er steht unter der GNU AGPL-3.0.
Herkunftsangaben der Samples: `audio/attribution.txt`. Dieses Projekt steht ebenfalls unter
der **AGPL-3.0** (siehe `LICENSE.md`).
