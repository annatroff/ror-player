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
- **Repertoire der Gruppe:** Tunes und einzelne Breaks auswählen, nur diese anzeigen und
  die Auswahl als Datei weitergeben.
- **Eigene Tunes** erstellen, offizielle Tunes als Kopie abwandeln und Tunes als Datei
  austauschen.

Tastatur: `Leertaste` Start/Stopp · `↑`/`↓` Tempo · `←`/`→` Pattern wechseln.

## Repertoire einer Gruppe

In der Tune-Liste auf **„Repertoire der Gruppe festlegen …“** tippen. Ein Haken beim Tune
nimmt alle Patterns mit, auch solche, die später im offiziellen Player dazukommen. Über
**▸** wählst du einzelne Breaks aus. Das geht auch bei „General Breaks“, „Special Breaks“ und
„Shouting Breaks“.

Ist der Filter aktiv, zeigt die Tune-Liste nur das Repertoire. Bei den Patterns eines Tunes
erscheinen nur die gewählten Breaks. Über „+N weitere“ blendest du die übrigen kurz ein.

Mit **„Als Datei exportieren“** entsteht eine `….repertoire.json`. Die anderen in der Gruppe
lesen sie über **„Datei einlesen“** ein. Beispiel:

```json
{
	"format": "ror-uebungsplayer-repertoire",
	"version": 1,
	"name": "Samba Beispielstadt",
	"tunes": {
		"Angela Davis": "*",
		"General Breaks": ["Karla Break", "Clave"]
	}
}
```

`"*"` heißt: alle Patterns des Tunes.

## Eigene Tunes und Austauschdateien

- **Neuer Tune:** in der Tune-Liste auf „+ Neuer Tune“. Patterns anlegen, Takte, Raster und
  Auftakt einstellen und Schläge durch Tippen setzen. Über der Tabelle wählst du für jedes
  Instrument, welcher Schlag gesetzt wird. „Probehören“ spielt das Pattern in Schleife ab,
  Änderungen sind sofort zu hören.
- **Offiziellen Tune abwandeln:** Menü **⋯** oben rechts → „Als eigenen Tune bearbeiten
  (Kopie)“.
- **Exportieren:** Menü **⋯** → „Als Datei exportieren“ (aktueller Tune) oder in der
  Tune-Liste „Eigene exportieren“ (alle eigenen Tunes). Es entsteht eine `….tunes.json`.
- **Einlesen:** in der Tune-Liste „Tunes einlesen“. Hat ein eingelesener Tune denselben Namen
  wie ein offizieller, wird er als „(eigene)“ angelegt.

Eigene Tunes und das Repertoire werden nur im Browser gespeichert (localStorage). Wer
Browserdaten löscht oder das Gerät wechselt, braucht die exportierten Dateien. Das Format
der Tune-Datei entspricht `data/tunes.json`:

```json
{
	"format": "ror-uebungsplayer-tunes",
	"version": 1,
	"tunes": {
		"Mein Tune": {
			"speed": 110,
			"patterns": {
				"Tune": { "time": 4, "length": 4, "loop": true, "notes": { "ls": "X       X   X", "sn": "....X......." } }
			}
		}
	}
}
```

`time` = Schläge pro Viertel (4 = Sechzehntel, 3 = Triolen), `length` = Anzahl Viertel,
`notes` = ein Zeichen pro Schlag und Instrument (`ls`, `ms`, `hs`, `re`, `sn`, `ta`, `ag`, `sh`, `ot`).

### Als App aufs Handy

Die Seite im Browser öffnen, dann *Zum Startbildschirm hinzufügen*. Auf dem iPhone geht das
in Safari über das Teilen-Symbol. **iPhone:** Für den Ton muss der Lautlos-Schalter aus sein.

## Automatische Aktualisierung

Der Workflow in `.github/workflows/deploy.yml` läuft bei jedem Push und jeden Montag.
Er holt den aktuellen Stand des offiziellen RoR Players und erzeugt daraus
`data/tunes.json` und `audio/` neu. Gibt es inhaltliche Änderungen, committet er sie und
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
| `js/library.js` | Speicherung eigener Tunes und des Repertoires, Datei-Import/-Export |
| `js/editor.js` | Tune-Editor |
| `js/repertoire.js` | Repertoire-Auswahl |
| `sw.js`, `manifest.webmanifest` | Offline-Modus und App-Installation |
| `data/tunes.json` | alle Tunes und Breaks (automatisch erzeugt) |
| `audio/` | Instrument-Samples (automatisch kopiert) |
| `tools/build-tunes.mjs` | übernimmt die Tunes aus dem offiziellen Player |

## Lizenz

Tunes, Notation und Samples stammen aus dem
[RoR Player](https://github.com/beatboxjs/ror-player). Er steht unter der GNU AGPL-3.0.
Herkunftsangaben der Samples: `audio/attribution.txt`. Dieses Projekt steht ebenfalls unter
der **AGPL-3.0** (siehe `LICENSE.md`).
