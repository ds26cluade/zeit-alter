# Zu zweit spielen: Aufbau und Einrichtung bei Cloudflare

**Stand:** Regeln, Server und Oberfläche sind fertig und örtlich getestet. **Offen ist nur die Einrichtung bei Cloudflare.**
Bis dahin bleibt der Menüpunkt „Zu zweit spielen“ in der veröffentlichten Fassung unsichtbar, weil in
`src/online/server.ts` noch keine Adresse steht.

## 1. Einrichten (nächster Schritt)

Voraussetzung ist ein Cloudflare-Konto. Der kostenlose Tarif genügt, siehe Abschnitt 5.

1. **Vorher prüfen:** in `server/` `npm ci` und `npm run check` ausführen. Das prüft die Typen und baut den Server, ohne etwas hochzuladen.
2. **Server veröffentlichen**, auf einem dieser Wege:
   - **Über die Cloudflare-Seite, ohne Schlüssel im Projekt:** Workers & Pages → neues Projekt aus dem GitHub-Repo `zeit-alter`,
     Hauptverzeichnis `server`, Befehl zum Veröffentlichen `npx wrangler deploy`. Danach aktualisiert jeder Push auf `main` auch den Server.
     Spiel und Server bleiben so immer auf demselben Regelstand, deshalb ist das der empfohlene Weg.
   - **Von Hand:** in `server/` `npm run deploy`. Dafür braucht Wrangler eine Anmeldung oder einen Schlüssel in der Umgebung.
     Der Schlüssel gehört nie ins Repo und nie in den Chat.
3. **Server prüfen:** in `server/` `npm run probe -- https://zeitalter.<konto>.workers.dev https://ds26cluade.github.io`.
   Das Skript spielt zwei Runden zu zweit und löscht den Raum danach wieder. Alle Zeilen müssen mit `ok` beginnen.
4. **Adresse eintragen:** in `src/online/server.ts` die Konstante `ADDRESS` setzen. Sie ist öffentlich, kein Geheimnis.
   Menüpunkt, Hilfetext und Neuigkeit erscheinen damit von selbst.
5. Tests und Bau laufen lassen, pushen und auf der veröffentlichten Seite mit zwei Geräten eine Partie beginnen.
6. `README.md`, `KONZEPT.md` (Abschnitte 3.14 und 5.4) und diesen Stand anpassen.

Beim ersten Mal besonders ansehen, weil es sich örtlich nicht prüfen lässt:

- **Rechenzeit:** Für Durable Objects nennt Cloudflare 30 Sekunden je Nachricht, für gewöhnliche Worker im kostenlosen Tarif nur 10 ms.
  Deshalb rechnet der Worker selbst nichts, alles Aufwendige geschieht im Raum. In den Messwerten sollte kein `exceededCpu` stehen.
- **Bremse gegen Durchprobieren** (`ratelimits` in `wrangler.jsonc`): Lehnt Cloudflare die Einstellung im kostenlosen Tarif ab, muss eine andere Lösung her, nicht einfach weglassen.
- **Echtes iPhone:** Verbindung nach dem Sperren und Entsperren, Einladung über das Teilen-Menü, Raum aus der installierten App heraus.

## 2. Örtlich ausprobieren

```
cd server && npm ci && npm run dev                      # Server auf http://localhost:8787
VITE_SERVER=http://localhost:8787 npm run dev           # im Hauptverzeichnis: Spiel auf http://localhost:5173
cd server && npm run probe                              # Durchlauf mit zwei Mitspielern
```

Zwei Mitspieler auf einem Rechner brauchen getrennte Speicher, also zum Beispiel ein privates Fenster für den zweiten.

## 3. Aufbau

| Datei | Aufgabe |
|---|---|
| `src/online/room.ts` | Raumlogik ohne Netz und Speicher: beitreten, ziehen, Runde beenden, aussteigen. Getestet in `tests/room.test.ts` |
| `src/online/protocol.ts` | Nachrichten zwischen Spiel und Server, Raumcode, Prüfsumme |
| `src/engine/parse.ts` | prüft jeden Befehl aus dem Netz, bevor er das Regelwerk erreicht |
| `server/src/worker.ts` | verbindet die Raumlogik mit Cloudflare: ein Durable Object je Raum mit eigenem Speicher |
| `src/online/link.ts` | Verbindung im Spiel: bestätigte Züge nachrechnen, Verpasstes nachholen, neu verbinden. Getestet in `tests/link.test.ts` |
| `src/online/server.ts` | Adresse des Servers, Räume eröffnen und beitreten |
| `src/ui/online.ts` | Fenster für Räume, Einladung und Mitspieler |

**Der Server entscheidet.** Das Spiel schickt nur Befehle. Der Server führt sie mit demselben Regelwerk aus und meldet jeden
gültigen Befehl mit laufender Nummer und Prüfsumme an beide Geräte. Die rechnen ihn nach und zeigen ihn. Weicht die Prüfsumme ab,
lädt das Gerät den ganzen Stand neu. So genügen kleine Nachrichten, und niemand kann sich einen Zug erschwindeln.

**Rückkehr:** Jedes Gerät merkt sich den letzten bestätigten Stand. Nach einer Pause bekommt es die verpassten Befehle
(der Raum merkt sich 400) und fasst sie unter „Während du weg warst“ zusammen.

**Neue Regeln:** Ändert sich das Regelwerk, müssen Spiel und Server beide neu veröffentlicht werden. Laufen sie kurz auseinander,
gilt der Server, und die Geräte laden den Stand öfter neu. Neue Felder im Spielstand hebt `restore` auch für gespeicherte Räume an.

## 4. Daten und Sicherheit

- Auf dem Server liegen nur Spielstand, Raumcode, zwei zufällige Schlüssel und Zeitpunkte. Es gibt keine Namen und keine Konten.
- Raumcodes haben sechs Zeichen aus 31, also rund 890 Millionen Möglichkeiten. In einen Raum passen genau zwei.
- Den Platz weist ein Schlüssel aus, der nur auf dem Gerät liegt und nie in einer Adresse steht. Geht der Speicher des Geräts verloren, ist auch der Platz weg.
- Der Server nimmt nur Anfragen von der Spielseite an (`ORIGINS` in `wrangler.jsonc`). Das hält fremde Seiten ab, ersetzt aber keine Anmeldung.
- **Bekannte Grenze:** Jedes Gerät hat den ganzen Spielstand, auch das Verdeckte. Wer die Technik kennt, könnte ihn auslesen. Unter Freunden ist das vertretbar, für offene Turniere wäre es das nicht.
- Räume ohne Mitspieler verfallen nach 14 Tagen, laufende Partien 90 Tage nach dem letzten Zug.

## 5. Kosten

Nach der Cloudflare-Dokumentation (Stand Dezember 2026) enthält der kostenlose Tarif je Tag 100.000 Anfragen und 13.000 GB-Sekunden
für Durable Objects sowie 5 GB Speicher. 20 Nachrichten über eine offene Verbindung zählen dabei als eine Anfrage, und ein Raum ohne
Betrieb ruht kostenlos. Eine Partie braucht je Befehl eine Nachricht. Für private Runden reicht das bei Weitem. Ist die Grenze
erreicht, lehnt Cloudflare Anfragen bis zum nächsten Tag ab, statt etwas zu berechnen.
