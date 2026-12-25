# Zeitalter (Arbeitstitel)

Rundenbasiertes Aufbau- und Strategiespiel für das iPhone, inspiriert von Sid Meier's Civilization.
Ein Spieler gegen Computergegner, offline spielbar, Installation über Safari auf den Home-Bildschirm.

**Spielen:** https://ds26cluade.github.io/zeit-alter/

**Stand:** Etappe 5 mit Schiffen, Inseln, Handel, Zufriedenheit, Straßen, Spionen, Flugzeugen und sieben Zeitaltern. Ein bis drei Computervölker in drei Schwierigkeitsgraden, Festland oder Inseln, Handelswege, Kampf, Krieg und Frieden, Hinweise für den Einstieg und Töne.

**In Vorbereitung:** Partien zu zweit auf zwei Geräten mit Raumcode. Spiel und Server sind fertig, die [Einrichtung bei Cloudflare](docs/ONLINE.md) steht noch aus.

Das vollständige [Konzept](docs/KONZEPT.md) beschreibt Spielregeln, Bedienung, Technik und Etappen.

## Auf dem iPhone installieren

1. Adresse oben in Safari öffnen.
2. „Teilen“ antippen und „Zum Home-Bildschirm“ wählen.
3. Einmal vom Home-Bildschirm mit Internetverbindung starten, danach läuft das Spiel auch offline.

## Entwickeln

Benötigt Node.js 22.

```
npm ci
npm run dev      # Entwicklungsserver, auch im WLAN erreichbar
npm test         # Regeln und Kartenerzeugung
npm run build    # Typprüfung und fertige Ausgabe in dist/
```

Jeder Push auf `main` wird getestet und auf GitHub Pages veröffentlicht.

Eigenständiges Hobbyprojekt ohne Verbindung zu Firaxis Games oder Take-Two Interactive.
