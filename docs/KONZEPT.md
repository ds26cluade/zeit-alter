# Zeitalter: Spielkonzept

Arbeitstitel. Alle Zahlen sind Startwerte und werden später durch Testpartien angepasst.

## 1. Die Idee

Du führst ein Volk von der ersten Siedlung bis ins Mittelalter, auf Wunsch bis ins Industriezeitalter: Karte erkunden, Städte gründen,
Technologien erforschen, Nachbarn abwehren oder erobern. Es spielt sich wie Civilization, ist aber
auf das iPhone zugeschnitten:

| | Civilization am PC | Zeitalter |
|---|---|---|
| Partie | 300–500 Runden, oft 10 Stunden und mehr | 150 Runden, Ziel 1,5–2 Stunden, auf Wunsch 220 Runden |
| Sitzung | lange am Stück | jederzeit unterbrechen, auch mitten im Zug |
| Karte | bis zu mehreren Tausend Felder | 40 × 26 Felder |
| Bedienung | Maus und viele Fenster | ein Daumen, Hochformat |

**Leitlinie:** Jede Runde soll mindestens eine interessante Entscheidung bieten, und keine
Routineklicks. Was sich nicht lohnt zu entscheiden, schlägt das Spiel vor.

## 2. Umfang der ersten Version

**Enthalten:** 1 Mensch gegen 1–3 Computervölker, zufällig erzeugte Karten mit Festland oder Inseln, 3, 5 oder 7 Zeitalter,
45 Technologien, 33 Einheiten, 28 Gebäude, 3 Siegwege, automatisches Speichern.

**Bewusst noch nicht enthalten:** Religion, große Persönlichkeiten. Diplomatie gibt es nur als Krieg und Frieden.

## 3. Spielregeln

### 3.1 Ablauf einer Runde

1. Du bewegst Einheiten, wählst Bauaufträge und Forschung, in beliebiger Reihenfolge.
2. „Runde beenden“ erscheint, wenn du alles Offene gesehen hast. Vorher springt derselbe Knopf
   zur nächsten offenen Entscheidung.
3. Die Computervölker ziehen.
4. Erträge werden verrechnet: Wachstum, Produktion, Gold, Forschung, Heilung.

### 3.2 Karte

**Die Welt ist rund.** Links und rechts schließt sich die Karte zu einem Ring, oben und unten liegen die Pole. An der
Nahtstelle ist immer Meer, Schiffe können die Welt also in jeder Partie umrunden. Wege, Sicht, Reichweiten und Handel gehen
über die Nahtstelle hinweg, und die Karte lässt sich endlos seitwärts schieben. Ganz herausgezoomt ist jeder Ort nur einmal zu
sehen. Startplätze auf dem Festland werden nach der Entfernung über Land verteilt, zur Grenze führt nur eine Straße, die von
der Hauptstadt höchstens 24 Felder lang ist.

**Weltumrundung:** Das erste Volk, dessen Schiff einmal ganz herumfährt, bekommt 100 Gold, und alle seine Schiffe ziehen bis
zum Ende der Partie ein Feld weiter. Gezählt werden die Spalten, um die ein einzelnes Schiff nach Osten oder Westen
vorangekommen ist. Hin- und Herfahren hilft also nicht, eine aufgedeckte Karte auch nicht. „Welt umrunden“ schickt ein
Schiff von selbst los, in die kürzere Richtung und durch unbekanntes Meer. Feinde in Sicht halten es an, die gefahrene
Strecke bleibt erhalten. Im Frieden bricht auch jedes Computervolk mit einem Schiff auf, sobald es nichts mehr zu erkunden
gibt. In 24 Testpartien kam es dazu 12-mal, zwischen Runde 88 und 118.

Sechseckfelder. Unbekanntes ist verdeckt, bereits Gesehenes ohne Sichtkontakt ist abgedunkelt.

| Gelände | Nahrung | Produktion | Gold | Bewegung | Besonderheit |
|---|---|---|---|---|---|
| Grasland | 2 | 0 | 0 | 1 | |
| Ebene | 1 | 1 | 0 | 1 | |
| Tundra | 1 | 0 | 0 | 1 | |
| Wüste | 0 | 0 | 0 | 1 | |
| Hügel | 0 | 2 | 0 | 2 | +3 Kampfstärke für Verteidiger |
| Meer | 1 | 0 | 1 | 1 | erst mit Seefahrt befahrbar, von Städten nutzbar |
| Gebirge | 0 | 0 | 0 | – | nur durch Tunnel betretbar, Sichthindernis |

**Bewegung:** Eine Einheit darf jedes begehbare Feld betreten, solange sie noch Bewegungspunkte hat,
auch wenn das Feld mehr kostet als übrig ist. Ferne Ziele läuft sie in den nächsten Runden selbst an.
Alle Einheiten sehen 2 Felder weit.

**Wald** liegt auf Grasland, Ebene oder Tundra: +1 Produktion, Bewegung 2, +3 Kampfstärke für Verteidiger.

**Vorkommen:** Weizen (+1 Nahrung), Fisch (+1 Nahrung), Gold (+2 Gold), Pferde und Eisen
(je +1 Produktion, Voraussetzung für bestimmte Einheiten).

**Welt:** Vor jeder Partie wählst du die Karte. Auf dem **Festland** beginnen alle Völker auf derselben Landmasse, oft
mit kleinen Nebeninseln. In der Welt **Inseln** beginnt jedes Volk auf einer eigenen, und mehrere Inseln sind noch frei.
Die allererste Partie spielt auf dem Festland.

### 3.3 Städte

- **Gründung:** durch Siedler, Mindestabstand 3 Felder zur nächsten Stadt.
- **Ertrag:** Jeder Einwohner bearbeitet ein Feld im Umkreis von 2, ab 6 Einwohnern im Umkreis von 3.
  Das Stadtfeld liefert immer 2 Nahrung und 1 Produktion.
- **Wachstum:** Jeder Einwohner verbraucht 2 Nahrung. Der Überschuss füllt einen Speicher;
  die nächste Größe kostet `8 + 6 × (Einwohner − 1)`.
- **Mithelfende Siedler:** Ein Siedler lässt sich in einer eigenen Stadt stationieren und zählt dort in allem als ein
  Einwohner: Feld, Forschung, Nahrung, Zufriedenheit, Wachstumskosten, Umkreis und Punkte. Er bleibt eine Einheit und kann
  jederzeit wieder losziehen. Mehr als drei zivile Einheiten passen nicht in eine Stadt. Hungert sie, hört zuerst ein
  Siedler auf mitzuhelfen. Fällt sie, wird er wie jeder Siedler zum Arbeiter des Eroberers. Computervölker nutzen das,
  wenn sie keinen Bauplatz mehr finden.
- **Forschung:** Jeder Einwohner bringt 1 Forschung. Wer kein Feld bearbeitet, ist Gelehrter und bringt 2 weitere.
  Der Schwerpunkt Forschung macht bis zur Hälfte der Einwohner zu Gelehrten.
- **Gebiet:** Eine neue Stadt besitzt die sechs Nachbarfelder. Danach wächst das Gebiet Feld für Feld bis zum
  Umkreis 3, anfangs alle 3 Runden, später langsamer. Nur Felder im eigenen Gebiet lassen sich bearbeiten.
- **Schwerpunkt statt Kleinarbeit:** Du wählst Ausgewogen, Wachstum, Produktion, Gold oder Forschung,
  das Spiel verteilt die Einwohner. Einzelne Felder lassen sich von Hand festlegen.
- **Bremse gegen endloses Ausbreiten:** Die n-te Stadt kostet n − 1 Gold Unterhalt pro Runde. Ist die Kasse leer,
  geht das fehlende Gold von der Forschung ab.
- **Bauliste:** Jede Stadt merkt sich bis zu fünf Aufträge nach dem laufenden. Was an der Reihe, aber gerade nicht möglich ist
  (zum Beispiel Siedler bei einem Einwohner), bleibt auf der Liste, und die Stadt nimmt den nächsten möglichen.
- **Stadt baut selbst:** Auf Wunsch wählt eine Stadt ohne Bauliste nach denselben Regeln wie die Computervölker. Siedler, Pioniere,
  Spione und Siegvorhaben bleiben dem Spieler. Nach einer Eroberung sind Liste und Automatik gelöscht.
- **Kaufen:** Ein Bauauftrag lässt sich für 3 Gold je fehlender Produktion bezahlen und ist nächste Runde fertig.
  Die Große Sternwarte ist davon ausgenommen.
- **Forschung kaufen:** Der Rest der laufenden Technologie lässt sich für 4 Gold je fehlendem Forschungspunkt bezahlen, sie ist dann
  nächste Runde erforscht. Es bleibt bei höchstens einer Technologie je Runde. Der Preis steigt von selbst mit den Zeitaltern, weil spätere
  Technologien mehr kosten. In Testpartien nahm ein Reich je Runde etwa halb so viel Gold wie Forschung ein, sein ganzes
  Einkommen brächte also nur rund ein Achtel mehr Forschung. Computervölker kaufen nur aus echtem Überschuss (Rücklage 100 Gold): In 19 kurzen und langen Testpartien nie, in 10 epischen im Schnitt knapp zweimal.
- **Waren verkaufen:** Ohne sinnvollen Bauauftrag wandelt eine Stadt 2 Produktion in 1 Gold um.
  Nach der nächsten Technologie fragt sie wieder nach einem Auftrag.
- **Verteidigung:** 200 Lebenspunkte und ein eigener Fernangriff je Runde mit Reichweite 2. Wer ihn nicht nutzt,
  schießt am Rundenende von selbst. Die Stadtstärke beträgt 13, plus 1 je Technologie (ab der Renaissance 2), plus ein
  Fünftel der Stärke der stärksten Einheit darin und 2 für jede weitere, zusammen höchstens 10. Eine angegriffene Stadt heilt in dieser Runde nicht.
- **Schiffe vor der Stadt:** Eigene Schiffe im Hafen und auf den Wasserfeldern direkt neben der Stadt zählen zur Stadtstärke wie Einheiten
  darin, mit derselben Obergrenze. Sie heben aber nicht die Zufriedenheit. Vor der Stadt lassen sie sich einzeln angreifen und versenken, dafür
  gehen sie nicht mit ihr verloren. Computervölker legen ihre Schiffe im Krieg neben die Stadt, an der sich ihr Heer sammelt.
- **Besatzung:** In jeder Stadt können drei Kampfeinheiten stehen, mit einer Kaserne 20. Der Knopf „Besatzung“ steht immer
  direkt in der Stadtansicht und listet alle Einheiten in der Stadt, auch die ohne Waffen. Ein zweiter Tipp
  auf die Stadt öffnet dieselbe Liste. Dort wählt man sie aus oder holt andere, sie ziehen dann von
  selbst hin und verschanzen sich. Solange die Stadt hält, sind sie dort geschützt. Fällt die Stadt, sind sie verloren.
- **Flugzeuge:** Sie stehen in Städten mit Flughafen, höchstens zwei je Stadt, und nehmen der Besatzung keinen Platz weg.
  Einmal je Runde greifen sie ein sichtbares Ziel oder eine bekannte Stadt in Reichweite an, über Berge und Meer hinweg,
  und kehren zurück. Oder man verlegt sie in eine andere eigene Stadt, bis zur doppelten Reichweite. Einnehmen können sie
  keine Stadt. Fällt ihre eigene, sind sie verloren.
- **Luftabwehr:** Städte, Infanterie, Panzergrenadiere, Zerstörer und Lenkwaffenkreuzer schießen mit halber Wirkung auf
  Flugzeuge zurück. Jäger ab 50 Leben fangen im Umkreis von 4 Feldern einmal je Runde einen Angriff ab, ohne Befehl. Beide
  Flugzeuge nehmen dabei Schaden. Übersteht der Angreifer den Luftkampf, greift er sein Ziel noch an.
- **Eroberung:** Einnehmen können Städte nur Nahkampfeinheiten. Dabei geht die Hälfte der Einwohner verloren,
  Stadtmauer, Kaserne und Geheimdienst werden zerstört.

| Gebäude | Kosten | Wirkung | Technologie |
|---|---|---|---|
| Palast | – | +3 Produktion, +3 Gold, +2 Forschung; nur Hauptstadt | Start |
| Kornspeicher | 35 | +2 Nahrung | Töpferei |
| Hafen | 50 | +1 Nahrung auf jedem Meeresfeld der Stadt, ein Handelsweg; nur am offenen Meer | Seefahrt |
| Kaserne | 40 | Platz für 20 Kampfeinheiten statt 3, neue starten mit einer Beförderung | Bronze |
| Bibliothek | 45 | +1 Forschung je 2 Einwohner | Schrift |
| Stadtmauer | 45 | +100 Lebenspunkte, +8 Stadtstärke | Mauerwerk |
| Markt | 60 | +3 Gold, +25 % Gold, ein Handelsweg | Währung |
| Tempel | 60 | +2 Zufriedenheit, +2 Forschung, Stadtgrenze wächst doppelt so schnell | Philosophie |
| Theater | 75 | +3 Zufriedenheit | Mauerwerk |
| Werkstatt | 90 | +2 Produktion, +15 % Produktion | Ingenieurwesen |
| Universität | 110 | +50 % Forschung | Bildung |
| Geheimdienst | 160, jeder weitere 40 mehr | fremde Spione: Chance 40 Prozentpunkte niedriger, 90 % fliegen beim Scheitern auf; kostet 4 Gold je Runde | Bildung |
| Akademie | 130 | +2 Forschung, +25 % Forschung; nicht in kurzen Partien | Astronomie |
| Druckerei | 140 | +3 Forschung, +25 % Forschung | Buchdruck |
| Bank | 140 | +3 Gold, +25 % Gold | Bankwesen |
| Fabrik | 200 | +4 Produktion, +25 % Produktion | Dampfkraft |
| Krankenhaus | 160 | +4 Nahrung | Medizin |
| Stadtpark | 160 | +4 Zufriedenheit | Medizin |
| Bahnhof | 180 | +3 Produktion, +3 Gold, +15 % auf beides | Eisenbahn |
| Kraftwerk | 220 | +4 Produktion, +20 % Produktion; nur in epischen Partien | Elektrizität |
| Montagewerk | 260 | +5 Produktion, +20 % Produktion | Massenproduktion |
| Forschungslabor | 260 | +5 Forschung, +25 % Forschung | Chemie |
| Rundfunkhaus | 220 | +4 Zufriedenheit, +4 Gold | Rundfunk |
| Klinik | 240 | +6 Nahrung | Antibiotika |
| Flughafen | 280 | Platz für 2 Flugzeuge, +6 Gold, +25 % Gold | Luftfahrt |
| Fernsehstudio | 300 | +5 Zufriedenheit, +5 Gold | Elektronik |
| Rechenzentrum | 340 | +8 Forschung, +30 % Forschung | Computer |
| Kernkraftwerk | 340 | +8 Produktion, +25 % Produktion | Kernkraft |
| Bodenstation | 300 | +5 Forschung, +5 Gold | Satelliten |

**Weltwunder** gibt es auf der Welt je einmal. Sie lassen sich nicht kaufen, und ein Volk baut dasselbe nicht in zwei Städten zugleich.
Wer zu spät kommt, behält die angesammelte Produktion. Bei einer Eroberung geht das Wunder mit der Stadt über. Jedes zählt 15 Punkte.

| Weltwunder | Kosten | Wirkung | Technologie |
|---|---|---|---|
| Leuchtturm | 90 | alle Schiffe ziehen 1 Feld weiter; nur am offenen Meer | Seefahrt |
| Große Bibliothek | 110 | +1 Forschung je Stadt, in ihrer Stadt 2 mehr | Schrift |
| Pyramiden | 140 | +1 Produktion je Stadt | Mauerwerk |
| Orakel | 150 | laufende Forschung sofort abgeschlossen | Philosophie |
| Hängende Gärten | 180 | jede Stadt sofort +1 Einwohner, in ihrer Stadt +3 Nahrung | Mathematik |
| Große Mauer | 280 | +6 Stadtstärke je Stadt | Ingenieurwesen |
| Große Kathedrale | 320 | +2 Zufriedenheit je Stadt | Bildung |
| Großer Basar | 480 | +2 Gold je eigenem Handelsweg, in seiner Stadt +5 Gold | Bankwesen |
| Großes Lazarett | 650 | Einheiten heilen 10 Leben mehr | Medizin |
| Eiserner Turm | 800 | +4 Gold je Stadt | Elektrizität |
| Großer Staudamm | 1000 | +5 Produktion je Stadt | Massenproduktion |
| Weltraumteleskop | 1300 | +6 Forschung je Stadt | Satelliten |

Computervölker bauen höchstens eines gleichzeitig, in einer ihrer stärksten Städte und nur, wenn es in 20 Runden fertig wird.
Selbst bauende Städte des Spielers überlassen ihm diese Wahl.

### 3.4 Einheiten

Auf jedem Feld ist Platz für drei Kampfeinheiten, drei zivile Einheiten und ein Schiff desselben Volkes, auch in Städten.
Nur in einer Stadt mit Kaserne haben 20 Kampfeinheiten Platz.
Wird das Feld angegriffen, verteidigt die Einheit, die am längsten durchhält, auf dem Wasser zuerst das Schiff. Jeder Kampf
trifft nur eine Einheit. Erst wenn keine Kampfeinheit mehr dort steht, rückt der Sieger vor und erbeutet die zivilen.

| Einheit | Kosten | Stärke | Fernkampf | Bewegung | Benötigt |
|---|---|---|---|---|---|
| Siedler | 40 und 1 Einwohner | – | – | 2 | Start |
| Arbeiter | 30 | – | – | 2 | Start |
| Pionier | 35 | – | – | 3 | Straßenbau |
| Kundschafter | 15 | 10 | – | 3 | Start |
| Krieger | 20 | 20 | – | 2 | Start |
| Bogenschütze | 28 | 15 | 25 | 2 | Bogenschießen |
| Speerkämpfer | 30 | 25, +10 gegen Reiter | – | 2 | Bronze |
| Reiter | 42 | 34 | – | 4 | Reiten, Pferde |
| Schwertkämpfer | 42 | 36 | – | 2 | Eisen (Technologie und Vorkommen) |
| Katapult | 50 | 20 | 32, +10 gegen Städte | 2 | Mathematik |
| Armbrustschütze | 60 | 30 | 42 | 2 | Mechanik |
| Ritter | 75 | 48 | – | 4 | Rittertum, Pferde |
| Galeere | 36 | 28 | – | 4 | Seefahrt, Stadt am Meer |
| Kogge | 65 | 34 | 40 | 5 | Navigation, Stadt am Meer |
| Musketier | 90 | 56 | – | 2 | Schießpulver |
| Dragoner | 120 | 60 | – | 4 | Metallguss, Pferde |
| Kanone | 110 | 38 | 54, +10 gegen Städte | 2 | Metallguss |
| Fregatte | 110 | 50 | 56 | 6 | Hochseefahrt, Stadt am Meer |
| Schütze | 140 | 74 | – | 2 | Waffentechnik |
| Artillerie | 160 | 50 | 72, +10 gegen Städte | 2 | Stahl |
| Panzerschiff | 170 | 72 | 74 | 6 | Stahl, Stadt am Meer |
| Infanterie | 200 | 92 | – | 2 | Massenproduktion |
| Panzer | 240 | 98 | – | 4 | Verbrennungsmotor |
| Haubitze | 230 | 64 | 90, +10 gegen Städte | 2 | Chemie |
| Zerstörer | 240 | 90 | 92 | 7 | Verbrennungsmotor, Stadt am Meer |
| Panzergrenadier | 290 | 114 | – | 3 | Verbundstoffe |
| Kampfpanzer | 340 | 122 | – | 4 | Verbundstoffe |
| Raketenwerfer | 320 | 78 | 112, +10 gegen Städte | 3 | Raketentechnik |
| Lenkwaffenkreuzer | 340 | 110 | 114 | 7 | Raketentechnik, Stadt am Meer |
| Jagdflugzeug | 240 | 96 im Luftkampf | 80 | Reichweite 6 | Luftfahrt, Flughafen |
| Bomber | 270 | 78 im Luftkampf | 92, +10 gegen Städte | Reichweite 8 | Luftfahrt, Flughafen |
| Düsenjäger | 330 | 120 im Luftkampf | 100 | Reichweite 8 | Raketentechnik, Flughafen |
| Strahlbomber | 360 | 100 im Luftkampf | 114, +10 gegen Städte | Reichweite 11 | Verbundstoffe, Flughafen |

Fernkampf hat Reichweite 2. Nach 15 und weiteren 30 Erfahrungspunkten gibt es eine Beförderung
(Angriff, Verteidigung oder Heilung).

**Modernisieren:** Im eigenen Gebiet lässt sich eine Einheit, die in dieser Runde noch nichts getan hat, gegen Gold auf
die beste verfügbare Fassung umrüsten. Das kostet 10 Gold und 2 Gold je Produktion Unterschied. Leben, Erfahrung und
Beförderungen bleiben, danach ist die Runde für sie vorbei.

**Alle modernisieren:** Alle veralteten Einheiten werden auf einmal umgerüstet, egal wo sie stehen und ob sie schon gezogen
haben. Jede kostet 25 Gold je Zeitalter ihrer neuen Fassung (Klassik 25, Mittelalter 50 bis Raumfahrt 150), aber nie mehr als
einzeln. So steigt der Preis mit der Zahl der Einheiten und mit dem Zeitalter. Auch hier fehlen Vorkommen: Ohne Eisen
wird aus einem Krieger kein Schwertkämpfer. Computervölker nutzen das genauso.

- Krieger → Schwertkämpfer → Musketier → Schütze → Infanterie → Panzergrenadier
- Speerkämpfer → Musketier, Bogenschütze → Armbrustschütze → Musketier
- Reiter → Ritter → Dragoner → Panzer → Kampfpanzer
- Katapult → Kanone → Artillerie → Haubitze → Raketenwerfer
- Galeere → Kogge → Fregatte → Panzerschiff → Zerstörer → Lenkwaffenkreuzer
- Jagdflugzeug → Düsenjäger, Bomber → Strahlbomber

### 3.5 Kampf

Jede Einheit hat 100 Lebenspunkte. Für beide Seiten gilt:

```
Schaden = 30 × e^(0,04 × (eigene Stärke − gegnerische Stärke)) × Zufall(0,85 … 1,15)
```

Gleich starke Einheiten nehmen sich also rund 30 Punkte ab. Ein Schwertkämpfer (36) fügt einem
Krieger (20) rund 57 zu und erhält rund 16. Fernkämpfer erleiden keinen Gegenschaden.
Verschanzen gibt +3 pro Runde, höchstens +6. Eine Festung gibt +6 und heilt 20 je Runde, auch dem Feind.

**Vor jedem Angriff siehst du die Schadensspanne für beide Seiten.** Das Ergebnis steht mit dem
Spielstand fest: Neu laden ändert den Zufall nicht.

**Auf dem Meer:** Schiffe befördern Truppen, ohne dass man sie einzeln steuern muss.

- **An Bord:** Eine Einheit geht an Bord, indem sie auf das Wasserfeld eines eigenen Schiffs zieht. Dort wartet sie still.
  Fährt das Schiff, kommen alle auf seinem Feld mit, bis zu drei Kampf- und drei zivile Einheiten. Wer selbst zu einem Ziel
  unterwegs ist, bleibt davon ausgenommen. Im Hafen steigen alle aus.
- **An Land:** Liegt das Schiff am Ufer, setzt „Alle an Land“ mit einem Tipp alle Truppen ab. Pfeile zeigen vorher, wo. Passen
  nicht alle auf ein Feld, verteilen sie sich auf die Felder daneben, wer keinen Platz findet, bleibt an Bord. Bevorzugt wird
  die eigene Stadt, dann ein Feld ohne Feinde daneben, dann Hügel oder Wald. Wer ein anderes Feld möchte, tippt es an. Eine
  Landung lässt sich zurücknehmen, solange sie nichts Neues aufgedeckt hat.
- **Ferne Landung:** Tippt man mit einem beladenen Schiff auf ein entferntes Küstenfeld, fährt es hin und setzt dort alle ab.
  Feinde an Land halten es nicht auf, feindliche Schiffe schon. Ist das Feld bei der Ankunft besetzt, fragt es nach.
- **Niemand bleibt liegen:** Endet das Erkunden oder der Straßenbau auf dem Wasser, fährt die Einheit in die nächste eigene
  Stadt, sonst ans nächste Land. Hält ein Feind sie an, entscheidet der Spieler, „Zurück an Land“ genügt.
- Sinkt das Schiff, bleiben die Truppen auf dem Wasser und fahren selbst weiter.

- Mit der Seefahrt fahren Landeinheiten auch selbst übers Wasser, 3 Felder je Runde, mit Navigation 4.
- **Geleitpflicht:** Kampfeinheiten gehen vom Land nur auf Wasserfelder, neben denen ein eigenes Schiff liegt, auch eines
  in einer Hafenstadt. Das gilt für jede Fahrt neu, also auch für die Rückkehr. Auf dem Wasser fahren sie danach auch
  allein weiter und dürfen überall landen. Siedler, Arbeiter und Kundschafter brauchen kein Geleit.
- Computervölker sammeln ihre Truppen am Ufer, holen ein Schiff dorthin und bauen eines, wenn sie keines haben.
- Beim Ein- und Aussteigen endet die Bewegung der Runde.
- Auf dem Wasser und beim Angriff vom Wasser aus haben Landeinheiten 10 Stärke weniger. Sie können dort weder schießen
  noch sich verschanzen.
- Galeeren greifen nur Ziele auf dem Wasser an. Koggen beschießen mit Reichweite 2 auch Küsten und Städte.
- Städte einnehmen können nur Nahkämpfer zu Land, notfalls direkt vom Wasser aus.

### 3.6 Arbeiter, Pioniere und Straßen

| Arbeit | Runden | Wirkung | Wo |
|---|---|---|---|
| Bauernhof | 4 | +1 Nahrung | Grasland und Ebene ohne Wald |
| Mine | 5 | +1 Produktion | Hügel |
| Weide | 4 | +1 Produktion | Pferde |
| Wald roden | 3 | einmalig 20 Produktion für die Stadt | Wald |
| Straße | 2, Pionier 1 | Bewegungskosten halbiert | überall außer in fremdem Gebiet |
| Eisenbahn | nur Pionier, 1 | Bewegungskosten auf ein Drittel | wie Straße, ab „Eisenbahn“ |
| Autobahn | nur Pionier, 2 | Bewegungskosten auf ein Viertel | wie Straße, ab „Verbrennungsmotor“ |
| Tunnel | nur Pionier, 5 | Gebirge wird betretbar, samt Straße oder Eisenbahn | Gebirge außer in fremdem Gebiet, ab „Ingenieurwesen“ |
| Bergmine | nur Pionier, 8 | 2 Gold je Runde für jede eigene Stadt im Umkreis von 3 | Gebirge im eigenen Gebiet, ab „Ingenieurwesen“ |
| Festung | nur Pionier, 4 | +6 Verteidigung, 20 Heilung | freies Land außer in fremdem Gebiet, nicht neben einer Festung, ab „Mauerwerk“ |
| Aufforsten | nur Pionier, 8 | Wald: +1 Produktion, +3 Verteidigung | freies Grasland, Ebene, Tundra, ab „Bildung“ |
| Abriss | nur Pionier, 1 | entfernt Straße und Festung | eigenes und freies Land, im Krieg beim Gegner samt Feldausbau |

Felder bestellen, Wald roden und Aufforsten geht nur im eigenen Gebiet. Arbeiter lassen sich pro Auftrag steuern oder arbeiten
automatisch. Automatische Arbeiter lassen den Wald stehen.

**Pioniere** gibt es ab „Straßenbau“. Sie sind zivil, so schnell wie Kundschafter und können:

- **Straße hierher bauen:** Man tippt auf ein Feld oder eine eigene Stadt, der Pionier baut die ganze Straße dorthin, ein
  Feld je Runde. Sie nutzt vorhandene Straßen mit und führt nur über bekanntes Land, nicht durch fremdes Gebiet.
- **Straßen bauen:** Er plant selbst und baut der Reihe nach:
  1. im Krieg Straßen für Truppen bis an die Grenze vor den Städten des Gegners,
  2. Verbindungen aller eigenen Städte derselben Landmasse mit der Hauptstadt,
  3. im Frieden Straßen bis an die Grenze vor fremden Städten, die höchstens 12 Felder von einer eigenen entfernt sind,
  4. Abkürzungen zwischen nahen eigenen Städten, wenn sie mindestens 4 Felder Umweg sparen,
  5. den Ausbau der Strecken zu allen Städten und Grenzen, erst zur Eisenbahn, dann zur Autobahn.

  Wo Feinde stehen, plant er keine Straße an die Grenze. „Straßenplan“ zeigt alle Vorschläge, dort lässt sich auch eine
  einzelne Straße auswählen.
- **Tunnel graben:** Man tippt auf ein Gebirge. Gegraben wird vom Nachbarfeld aus, bei mehreren Bergen hintereinander von
  innen weiter. Wer die Eisenbahn kennt, legt gleich Schienen hinein. In der Planung zählt ein Tunnel wie fünf Felder
  Straße, deshalb gräbt der Pionier von selbst nur, wo der Umweg weiter wäre. Ein Tunnel verdeckt weiter die Sicht, trägt
  weder Stadt noch Festung und lässt sich nicht abreißen.
- **Bergmine bauen:** Man tippt auf ein Gebirge oder wählt unter „Bauwerke“ einen der einträglichsten Berge. Gebaut wird
  vom Nachbarfeld aus. Die Mine braucht keinen Einwohner, das Gold zählt vor den Zuschlägen von Markt und Bank. Sie gehört
  dem Volk, dem das Gebiet gehört, und wechselt mit der Stadt den Besitzer. Ein Tunnel passt in denselben Berg, nur durch
  ihn kann ein Gegner im Krieg zur Mine und sie abreißen. Computervölker bauen Bergminen, sobald ihre Städte verbunden sind.
- **Bauwerke:** Festung, Aufforsten und Abriss auf dem Feld, auf dem er steht. Computervölker graben Tunnel
  und bauen Festungen an ihren Grenzen (siehe 3.10).
- **Erkunden:** Er deckt die Karte von selbst auf, bis ein Feind auftaucht oder nichts Erreichbares mehr fehlt. Das können
  auch Kundschafter.

Vor Feinden flieht ein bauender Pionier in die nächste Stadt und macht danach weiter. Computervölker planen und bauen
nach denselben Regeln. Straßen darf jeder benutzen, auch ein Angreifer.

**Eisenbahn und Autobahn** ersetzen vorhandene Straßen oder entstehen gleich neu. Zwischen zwei Feldern zählt der langsamere
Weg, durch Städte führt immer der schnellste. Mit der Eisenbahn legen Pioniere neue Strecken sofort als Eisenbahn an, weil sie
dafür nicht länger brauchen. Im Gebiet eines Kriegsgegners nützen beide nur so viel wie eine Straße, sonst rollten Angreifer
in einer Runde bis zur Hauptstadt. Lernt ein Volk eine der beiden Techniken, melden sich ruhende Pioniere wieder.

**Wege:** Jede Einheit nimmt den bekannten Weg mit der frühesten Ankunft. Gerechnet wird in ganzen Runden samt dem, was am
Rundenende an Bewegung verfällt, deshalb lohnt sich auch ein Umweg über eine Straße.

### 3.7 Technologien

| Zeitalter | Technologie | Voraussetzung | Kosten | Schaltet frei |
|---|---|---|---|---|
| Antike | Ackerbau | – | Start | Bauernhof |
| | Töpferei | Ackerbau | 20 | Kornspeicher |
| | Tierzucht | Ackerbau | 25 | Weide, Pferde sichtbar |
| | Bogenschießen | Ackerbau | 25 | Bogenschütze |
| | Bergbau | Ackerbau | 25 | Mine, Wald roden |
| | Schrift | Töpferei | 40 | Bibliothek |
| | Bronze | Bergbau | 40 | Speerkämpfer, Kaserne |
| | Seefahrt | Töpferei | 45 | Fahrt übers Meer (Kampfeinheiten mit Geleit), Galeere, Hafen |
| | Straßenbau | Bergbau | 45 | Pionier, Straße |
| Klassik | Mauerwerk | Bergbau | 110 | Stadtmauer, Theater, Festung |
| | Reiten | Tierzucht | 130 | Reiter |
| | Eisen | Bronze | 150 | Schwertkämpfer, Eisen sichtbar |
| | Währung | Schrift | 140 | Markt |
| | Philosophie | Schrift | 160 | Tempel |
| | Mathematik | Schrift, Mauerwerk | 180 | Katapult |
| Mittelalter | Ingenieurwesen | Mathematik | 650 | Werkstatt, Tunnel, Bergmine |
| | Rittertum | Reiten, Eisen | 560 | Ritter |
| | Mechanik | Mathematik, Eisen | 560 | Armbrustschütze |
| | Navigation | Mathematik, Seefahrt | 560 | Kogge, schnellere Fahrt übers Meer |
| | Bildung | Philosophie, Währung | 780 | Universität, Geheimdienst, Aufforsten |
| | Astronomie | Bildung, Ingenieurwesen | 1400 | kurz: Projekt „Große Sternwarte“, sonst: Akademie |
| Renaissance | Buchdruck | Bildung | 1500 | Druckerei |
| | Schießpulver | Mechanik, Ingenieurwesen | 1500 | Musketier |
| | Bankwesen | Bildung | 1500 | Bank |
| | Metallguss | Schießpulver | 1700 | Dragoner, Kanone |
| | Hochseefahrt | Navigation, Astronomie | 1500 | Fregatte |
| Industriezeitalter | Dampfkraft | Metallguss, Buchdruck | 2400 | Fabrik |
| | Medizin | Buchdruck, Astronomie | 2400 | Krankenhaus, Stadtpark |
| | Eisenbahn | Dampfkraft, Bankwesen | 2600 | Bahnhof, Eisenbahnstrecken |
| | Waffentechnik | Dampfkraft | 2400 | Schütze |
| | Stahl | Waffentechnik | 2600 | Artillerie, Panzerschiff |
| | Elektrizität | Medizin, Eisenbahn | 3200 | lang: Projekt „Weltausstellung“, episch: Kraftwerk |
| Moderne | Massenproduktion | Elektrizität, Stahl | 3600 | Infanterie, Montagewerk |
| | Chemie | Elektrizität | 3600 | Haubitze, Forschungslabor |
| | Rundfunk | Elektrizität | 3600 | Rundfunkhaus |
| | Antibiotika | Chemie | 3800 | Klinik |
| | Verbrennungsmotor | Stahl, Elektrizität | 3800 | Panzer, Zerstörer, Autobahn |
| | Luftfahrt | Verbrennungsmotor, Rundfunk | 4400 | Flughafen, Jagdflugzeug, Bomber |
| Raumfahrtzeitalter | Elektronik | Rundfunk, Massenproduktion | 5000 | Fernsehstudio |
| | Computer | Elektronik | 5400 | Rechenzentrum |
| | Kernkraft | Massenproduktion, Chemie | 5400 | Kernkraftwerk |
| | Raketentechnik | Luftfahrt, Chemie | 5400 | Raketenwerfer, Lenkwaffenkreuzer, Düsenjäger |
| | Verbundstoffe | Elektronik, Verbrennungsmotor | 5400 | Panzergrenadier, Kampfpanzer, Strahlbomber |
| | Satelliten | Raketentechnik, Computer | 6000 | Bodenstation, deckt die ganze Karte auf |
| | Raumfahrt | Satelliten, Kernkraft | 6800 | Projekt „Mondlandung“ |

**Partielänge:** Kurze Partien enden mit dem Mittelalter und haben 150 Runden, lange reichen bis zum
Industriezeitalter und haben 220 Runden, epische umfassen alle sieben Zeitalter und 300 Runden. Die Länge wählt man bei
einer neuen Partie, die allererste ist immer kurz.

**Jahreszahl:** Die Geschichte beginnt 4000 v. Chr. Je Runde vergehen erst 80 Jahre, ab Runde 41 noch 40, ab 71 noch 25, ab
111 noch 10, ab 141 noch 5 und ab Runde 181 (dem Jahr 1900) eines. Die Stufen folgen den Runden, in denen in Testpartien
aller Längen die ersten Völker ein neues Zeitalter erreichten. Das Jahr ist reine Anzeige und ändert keine Regel. Es steht
oben rechts über der Runde, dazu im Menü, bei den Spielständen und am Ende der Partie.

In simulierten Partien mit vier gleich starken Computervölkern, je zur Hälfte auf Festland und Inseln, gewannen:

| Länge | Partien | Ägypten | Rom | Kelten | Griechenland | Ende im Schnitt |
|---|---|---|---|---|---|---|
| Kurz | 224 | 27 % | 27 % | 23 % | 24 % | Runde 136 |
| Lang | 128 | 30 % | 28 % | 23 % | 19 % | Runde 192 |
| Episch | 16 | 4 | 7 | 3 | 2 | Runde 266 |

Fast alle endeten durch das wissenschaftliche Ziel. Bei „Episch“ stehen wegen der kleinen Zahl die Siege selbst; ob Rom
dort wirklich stärker ist, zeigt erst eine größere Messung. Die Moderne begann im Schnitt in Runde 188, das
Raumfahrtzeitalter in Runde 215. Flugzeuge verändern die Dauer kaum: Alle vier Völker zusammen bauten rund 20 je Partie. Die Zeilen „Kurz“ und „Lang“ stammen aus der Zeit vor Geleitpflicht und Zufriedenheit.
Mit beiden waren es in 160 kurzen Partien 33 % für Ägypten, 28 % für Griechenland, 21 % für die Kelten und 19 % für Rom,
mit dem Ende im Schnitt in Runde 134. Spione verlängern kurze Partien im Schnitt um etwa fünf Runden.

### 3.8 Sieg

- **Eroberung:** Du hältst die ursprünglichen Hauptstädte aller Gegner.
  Umgekehrt ist die Partie verloren, sobald dir keine Stadt und kein Siedler bleibt.
- **Wissenschaft:** Du vollendest die Große Sternwarte (600 Produktion), in langen Partien die Weltausstellung (1100), in
  epischen die Mondlandung (2400). Alle Gegner werden beim Baubeginn gewarnt und können die Stadt angreifen.
- **Punkte:** Nach Runde 150, in langen Partien nach Runde 220, in epischen nach Runde 300, gewinnt, wer aus Einwohnern, Städten, Technologien und Gebieten
  die meisten Punkte hat.

**Rückblick:** Nach dem Ende zeigt das Spiel die Punkte aller Völker Runde für Runde als Kurve, wer wann vorn lag, und die zwölf wichtigsten
Ereignisse: Eroberungen, Kriege, Bündnisse, ausgelöschte Völker, Weltwunder, neue Zeitalter, Siegvorhaben und die Weltumrundung. Ein Tipp auf ein
Ereignis springt in der Kurve zu seiner Runde. Während der Partie bleibt die Aufzeichnung verborgen, weil sie auch die anderen Völker
betrifft. Ältere Spielstände zeichnen ab der Runde auf, in der man sie weiterspielt.

### 3.9 Völker

| Volk | Vorteil |
|---|---|
| Rom | Gebäude kosten ein Drittel weniger, wenn sie in der Hauptstadt schon stehen |
| Ägypten | Bauernhöfe auf Grasland geben zusätzlich +1 Gold |
| Griechenland | erste Technologie jedes neuen Zeitalters kostet ein Drittel weniger |
| Kelten | keine erhöhten Bewegungskosten im Wald, Waldfelder geben zusätzlich +1 Gold |

**Krieg und Frieden:** Völker lernen sich kennen, sobald sie einander sehen, und leben dann zunächst in Frieden.
Im Frieden ist fremdes Gebiet gesperrt. Ein Krieg dauert mindestens sechs Runden, danach schützt ein Vertrag
zehn Runden lang. Erbeutete Siedler werden zu Arbeitern.

**Verträge:** Man verhandelt im Menü unter „Völker“. Computervölker antworten sofort und nennen den Grund, wenn sie ablehnen,
Menschen bekommen ein Angebot. Angebote der Computervölker gelten eine Runde.

| Vertrag | Wirkung | Bedingung |
|---|---|---|
| Durchzugsrecht | beide dürfen 20 Runden durch das Gebiet des anderen | 25 Gold, bei bestehendem Handel umsonst |
| Bündnis | 30 Runden Durchzug und Beistand: Wer einen angreift, hat beide gegen sich | zehn Runden Frieden, dazu Handel, Durchzug oder ein gemeinsamer Feind, halb so starkes Heer, ein drittes Volk; je Volk nur eines |
| Technologie | Kauf für 2 Gold je Forschungspunkt (Verbündete 1,5), Verkauf für 1, Tausch verrechnet beides | Voraussetzungen erfüllt, einmal in zehn Runden je Volk, Käufer höchstens 25 % mehr Punkte |
| Tribut | halbe Kasse, höchstens 15 + Runde/3 Gold, danach zehn Runden Frieden | doppelt so starkes Heer; das Volk schließt 20 Runden lang keine Verträge mit dem Erpresser |
| Erkaufter Frieden | sofortiger Frieden | ab der dritten Kriegsrunde, (20 + Runde/2) Gold mal Kräfteverhältnis; nicht, solange der Zahler am Siegvorhaben baut |

Aus Durchzug und Bündnis führt nur eine Kündigung in den Krieg, mit fünf Runden Abstand. Ein enttarnter Spion beendet beides sofort.
Verbündete treten nicht bei, wenn ein eigener Vertrag mit dem Angreifer sie bindet, und müssen bei Angriffen ihres Partners nicht mitziehen.
Will ein Computervolk einen Menschen angreifen, verlangt es erst Tribut. Ohne Zahlung folgt der Krieg in der nächsten Runde.
Untereinander schließen Computervölker nur Bündnisse. Ein Verbündeter des Gegners zählt bei ihrer Kriegsentscheidung mit.

### 3.10 Computergegner

Jedes Volk bewertet jede Runde seine Lage und verfolgt ein Ziel: ausbreiten, aufbauen, rüsten,
angreifen oder verteidigen. Einheiten und Städte wählen danach die Handlung mit dem höchsten Nutzen.

- Der Computer spielt nach denselben Regeln und sieht nur, was er aufgedeckt hat. Einzige Ausnahme: Vor einer
  Kriegserklärung oder einem Frieden kennt er die ungefähre Stärke der Heere.
- Baut ein Volk die Große Sternwarte, die Weltausstellung oder die Mondlandung, erklären ihm die anderen bei ausreichender Stärke den Krieg.
- **Grenzen:** Sobald ihre Städte verbunden sind, bauen Computervölker Festungen im eigenen Gebiet, zwei bis drei Felder vor einer
  Stadt auf der Seite des nächsten Nachbarn im Umkreis von 10 Feldern, der kein Verbündeter ist. Auf drei Städte kommt höchstens eine.
  Im Frieden besetzen freie Truppen sie, im Krieg nur, wenn dort Feinde stehen.
- **Angriff:** Das Heer rechnet vor jedem Angriff zusammen, was alle in dieser Runde ausrichten. Was gemeinsam fällt, geht vor. Eine Stadt
  stürmt es nur, wenn es ihr je Runde mindestens 22 % der Lebenspunkte nehmen kann. Im Krieg schießt die Hälfte der Truppen, bevorzugt
  Belagerungsgeschütze. Ein Ziel mit eigenen Truppen davor bleibt das Ziel, und einzelne Feinde im Land binden kein halbes Heer.
  In 70 gleichen Kriegen über 30 Runden eroberte ein Volk so 2,5 statt 1,6 Städte.
- **Auf Leicht** verzichten Computervölker auf Festungen und abgestimmte Angriffe. **Auf Schwer** sind sie kriegslustiger und unterhalten
  größere Heere.
- **Schwierigkeit:** Leicht (−20 %), Normal (gleiche Bedingungen), Schwer (+15 %). Das betrifft Produktion, Gold und
  Forschung der Computervölker, nicht ihre Nahrung. Wer nur den Vorschlägen des Spiels folgt, gewann gegen zwei
  Gegner in der Simulation auf Leicht 30 von 32, auf Normal 14 von 32 und auf Schwer 4 von 32 kurzen Partien, je zur
  Hälfte auf Festland und Inseln. Bei langen Partien waren es früher 22, 5 und 0 von 24
  (vor Geleitpflicht, Zufriedenheit und Spionen gemessen). In epischen Partien gewann er auf Leicht 2 von 8 und auf
  Normal 1 von 8, meist wurde er vorher erobert. Wer sie spielt, muss seine Städte also selbst gut verteidigen.
  Der Bonus wird im Spiel offen angezeigt.

### 3.11 Handel

- **Eröffnen:** Jede Stadt mit Markt oder Hafen darf einen Handelsweg zu einer Partnerstadt eröffnen, für einmalig
  30 Gold. Einen Händler, den man über die Karte schieben müsste, gibt es nicht.
- **Partner:** eigene Städte und die anderer Völker, die man kennt und mit denen Frieden herrscht. Der Weg führt über
  bekanntes Gelände, höchstens 16 Felder weit, mit „Navigation“ 24. Übers Meer braucht er „Seefahrt“.
- **Ertrag:** 1 Gold je Runde, 1 Gold mehr je 6 Felder und 2 Gold mehr bei einem fremden Volk. Die Partnerstadt erhält
  halb so viel, abgerundet.
- **Geleit:** Ein eigenes Schiff auf dem Seeweg bringt 2 Gold mehr und verhindert Plünderungen.
- **Plündern:** Steht im Krieg eine feindliche Kampfeinheit auf dem Weg, fließt der Ertrag an ihr Volk, bis sie
  vertrieben ist oder ein Geleitschiff kommt. Der Weg selbst bleibt bestehen.
- **Ende:** Eine Kriegserklärung beendet den Handel zwischen beiden Völkern, eine Eroberung den Handel der Stadt.
- **Vorschläge:** Der rote Knopf schlägt nur Wege vor, die sich in höchstens zehn Runden bezahlt machen.
- **Computervölker** handeln nach denselben Regeln, sichern Seewege, plündern im Krieg und greifen Handelspartner
  seltener an.

### 3.12 Zufriedenheit

Jede Stadt hat eine Zufriedenheit. Sie ergibt sich jede Runde neu aus der Lage, ein Vorrat wird nicht angespart.

| Hebt | | Senkt | |
|---|---|---|---|
| Grundwert | +5 | je Einwohner | −1 |
| Palast | +3 | Krieg seit 15 Runden, seit 30 Runden | −1, −2 |
| Tempel, Theater, Stadtpark | +2, +3, +4 | frisch erobert, alle 5 Runden 1 weniger | −3 |
| Kampfeinheit in der Stadt | +1 | | |
| Handelsweg, eigener oder fremder, nicht geplündert | +1 | fremde Aufwiegler, 8 Runden lang | −3 |

- **Über 0** wächst die Stadt. **Ab +3** und 5 Einwohnern feiert sie und bringt 10 % mehr Produktion, Gold und Forschung.
- **Bei 0** wächst sie nicht weiter, hat aber keinen Nachteil. Ihre Einwohner arbeiten dann eher für Produktion und Gold.
  Der Nahrungsspeicher bleibt voll, bis es weitergeht.
- **Unter 0** herrscht Unruhe: kein Wachstum und 25 % weniger Erträge. Allein durch Wachstum kommt es dazu nie, nur durch
  Krieg, Eroberung, fremde Spione, den Verlust eines Handelswegs oder wenn die Besatzung abzieht. Städte fallen nicht ab.
- **Eigene Städte zurückerobern** löst keinen Unmut aus.
- **Ohne Routineklicks:** Es gibt keine Regler. Ein Knopf in der Stadt zeigt alle Gründe und was hilft, Gebäude lassen sich
  dort gleich in Auftrag geben. Der Bauvorschlag sorgt vor, bevor eine größere Stadt an ihre Grenze stößt. Beginn und Ende
  einer Unruhe werden gemeldet, auf der Karte trägt die Stadt so lange ein Ausrufezeichen.
- **Ältere Partien:** Städte, die beim Umstieg schon zu groß sind, erhalten einen bleibenden Ausgleich.
- Für Computervölker gelten dieselben Regeln.

### 3.13 Spione

- **Ausbilden:** Jede Stadt kann ab „Mathematik“ Spione ausbilden, für 50 Produktion. Ein Volk darf ab der Klassik je
  erreichtem Zeitalter einen haben. Ein Spion ist keine Figur auf der Karte, man schickt ihn direkt in eine Stadt.
- **Ziele:** alle bekannten Städte anderer Völker, im Frieden wie im Krieg. Die Reise dauert 3 Runden. Danach sieht man
  die Stadt, ihr Umland und was sie gerade baut.

| Auftrag | Dauer | Grundchance | Wirkung |
|---|---|---|---|
| Technologie stehlen | 10 Runden | 50 % | die wertvollste, die man selbst schon erforschen könnte |
| Gold stehlen | 6 Runden | 70 % | 15 Gold und 5 je Einwohner, höchstens was das Volk besitzt |
| Sabotage | 10 Runden | 55 % | zerstört die Hälfte der angesammelten Produktion, höchstens 50 |
| Unruhe stiften | 6 Runden | 65 % | 8 Runden lang 3 Zufriedenheit weniger |
| Beobachten | unbegrenzt | – | nur Sicht, ohne Gefahr |

- **Abwehr:** Jeder Spion, der zu Hause bleibt, senkt die Chance fremder Aufträge um 15 Prozentpunkte, höchstens zwei
  zählen. Ein Palast senkt sie um 10, ein Geheimdienst in der Stadt um 40, übrig bleiben immer mindestens 10 %. Die Chance wird vor dem Auftrag angezeigt.
- **Geheimdienst:** Er schützt nur seine eigene Stadt. Baukosten, laufende Kosten und der steigende Preis sorgen dafür, dass
  er sich nur in wichtigen Städten lohnt. Computervölker schützen zuerst ihre Hauptstadt.
- **Fehlschlag:** In der Hälfte der Fälle fliegt der Spion auf, in einer Stadt mit Geheimdienst in 90 %. Dann ist er verloren, das andere Volk erfährt den
  Auftraggeber, und ein laufender Friedensvertrag endet. Krieg bricht dadurch nicht von selbst aus. Bei Erfolg erfährt
  das Opfer nur, was geschehen ist.
- **Ohne Routineklicks:** Ein Spion wiederholt seinen Auftrag, bis man ihn ändert oder nichts mehr zu holen ist. Der rote
  Knopf legt alle freien Spione zusammen genau einmal vor, auch über einen Neustart hinweg. „Alle einsetzen“ schickt jeden
  dorthin, wo es sich am meisten lohnt.
- **Computervölker** spionieren nach denselben Regeln. Baut jemand am wissenschaftlichen Sieg, sabotieren sie dort.

### 3.14 Zu zweit

*Programmiert und örtlich getestet, im veröffentlichten Spiel sichtbar, sobald der Server eingerichtet ist (siehe [ONLINE.md](ONLINE.md)).*

- Zwei Menschen spielen auf zwei Geräten in derselben Welt, dazu auf Wunsch ein oder zwei Computervölker. Einer eröffnet die Partie und wählt Karte, Länge und Gegner, der andere tritt mit einem sechsstelligen Raumcode oder über den Einladungslink bei und wählt sein Volk.
- Beide ziehen **gleichzeitig**. Die Runde endet, wenn beide sie beendet haben, erst dann ziehen die Computervölker. Bis dahin lässt sich das eigene Rundenende zurücknehmen.
- Wird man nach dem eigenen Rundenende vom Mitspieler angegriffen, ist die Runde wieder offen und man kann antworten.
- Man muss nicht zur selben Zeit spielen. Der Server hebt die Partie auf und fasst bei der Rückkehr zusammen, was geschehen ist. Ist der andere einen ganzen Tag nicht da, darf man die Runde ohne ihn beenden.
- Zwischen Menschen gilt Frieden erst, wenn beide zustimmen. Ein Angebot bleibt bis zum Ende der nächsten Runde stehen.
- Der Schwierigkeitsgrad gilt nur für die Computervölker. Ist ein Mensch besiegt, sieht er zu, und der andere spielt weiter. Wer aussteigt, übergibt sein Volk dem Computer.
- „Zurücknehmen“ gibt es zu zweit nicht, weil der andere den Zug schon gesehen haben kann.
- Die eigene Partie bleibt daneben erhalten, bis zu sechs gemeinsame Partien können gleichzeitig laufen.

## 4. Bedienung auf dem iPhone

```
┌─────────────────────────┐
│ ● 42 (+5)  ⚗ 12  1400  │  Gold, Forschung, Jahr (darunter die Runde)
├─────────────────────────┤
│                         │
│                         │
│    Karte: schieben,     │
│    zoomen, antippen     │
│                         │
│                         │
├─────────────────────────┤
│ Krieger  100/100  ▸▸    │  Leiste zur Auswahl
│ [Verschanzen] [Warten]  │
├─────────────────────────┤
│ Forschung  [ Weiter ▸ ] │  großer Knopf in Daumennähe
└─────────────────────────┘
```

- **Zwei Tipper statt Fehlgriff:** Der erste Tipp auf ein Zielfeld zeigt Weg oder Kampfvorschau,
  der zweite führt aus.
- Bewegungen lassen sich zurücknehmen, solange dabei nichts Neues aufgedeckt wurde.
- **Übersicht:** Links oben zeigt eine kleine Weltkarte Gelände, Gebiete, Städte, eigene Einheiten und sichtbare Feinde, dazu
  rot umrandet den aktuellen Ausschnitt. Tippen oder Ziehen verschiebt ihn. Ein Knopf blendet sie aus und wieder ein, die
  Wahl bleibt gespeichert. In der Stadtansicht verschwindet sie, damit sie keine Felder verdeckt. Unbekanntes bleibt grau.
- **Einheiten finden:** Der Listenknopf darunter und ein Menüpunkt öffnen alle eigenen Einheiten, geordnet nach zivilen,
  Kampfeinheiten, Schiffen und Flugzeugen, mit Aufgabe und Ort. Ein Tipp wählt die Einheit aus und springt zu ihr.
- **Standort:** Neben dem Namen der gewählten Einheit bringt ein Knopf die Karte zu ihr zurück, auch aus der Gesamtansicht
  und während ein Ziel vorgemerkt ist. Vorgemerkte Befehle bleiben dabei bestehen.
- Bedienflächen sind mindestens 44 × 44 Punkt groß, Aussparung und Home-Balken bleiben frei.
- Hochformat ist die Hauptansicht, Querformat funktioniert ebenfalls.
- Völker unterscheiden sich durch Farbe **und** Symbol, damit Farbsehschwäche kein Hindernis ist.
- Die ersten Runden erklären sich durch kurze Hinweise, die sich abschalten lassen. Sie erscheinen erst, wenn sie
  gebraucht werden, heben den passenden Knopf hervor und verschwinden, sobald man sie befolgt hat.
- Der rote Knopf legt jede Einheit pro Runde nur einmal vor, danach geht es weiter bis zum Rundenende.
- Nach dem Ende einer Partie liegt die ganze Welt offen. Man kann alle Städte antippen oder über „Alle Städte“ anspringen und
  ihre Erträge, Gebäude und Truppen ansehen.

**Töne:** kurze, im Gerät erzeugte Klänge für Schritte, Kämpfe und wichtige Ereignisse. Es klingt immer nur das
wichtigste Ereignis. Sie lassen sich im Menü abschalten.

**Grafik:** eigene, flache Zeichnungen im Stil einer Landkarte, direkt im Code erzeugt.
Name, Grafiken und Texte von Civilization werden nicht verwendet; Spielideen wie Städte, Runden und
Technologiebaum darf man aufgreifen.

## 5. Technik

### 5.1 Entscheidung: Web-App statt App-Store-App

| | Web-App (gewählt) | Native App mit Swift |
|---|---|---|
| Entwicklung | auf jedem Rechner, auch hier in der Cloud | Mac mit Xcode nötig |
| Aufs iPhone | Link in Safari öffnen, „Zum Home-Bildschirm“ | App Store oder TestFlight, kostenpflichtiges Entwicklerkonto |
| Updates | sofort | über Apple |
| Offline, Vollbild | ja | ja |
| Schwächen | keine Vibration, kein App-Store-Eintrag | |

Für ein rundenbasiertes 2D-Spiel reicht die Leistung von Safari. Soll das Spiel später in den App
Store, lässt sich derselbe Code mit Capacitor als App verpacken. Dafür werden dann Mac und
Entwicklerkonto gebraucht.

### 5.2 Aufbau

TypeScript, Vite, Zeichnung mit Canvas 2D, Menüs mit HTML/CSS, Tests mit Vitest. Keine Spiele-Engine.

```
src/
  engine/   Spielregeln, ohne jede Anzeige
  data/     Einheiten, Gebäude, Technologien als Tabellen
  ai/       Computergegner, nutzt dieselben Befehle wie der Mensch
  ui/       Karte, Gesten, Menüs
  storage/  Spielstände
tests/
```

Drei Grundsätze:

1. **Regeln getrennt von der Anzeige.** Jede Handlung ist ein Befehl, etwa `moveUnit` oder
   `foundCity`, den die Engine prüft und ausführt. So lassen sich die Regeln ohne iPhone testen.
2. **Wiederholbarer Zufall.** Gleicher Startwert und gleiche Befehle ergeben dieselbe Partie.
   Fehler lassen sich dadurch exakt nachstellen.
3. **Balance durch Simulation.** Computervölker spielen viele Partien ohne Anzeige gegeneinander.
   Daraus sehen wir, ob ein Volk, eine Einheit oder ein Siegweg zu stark ist.

### 5.3 Spielstände

Gespeichert wird nach jeder Handlung auf dem Gerät (IndexedDB): ein automatischer Stand und drei
eigene. Weil Browserdaten verloren gehen können, lässt sich ein Spielstand als Datei sichern und
wieder laden. Es gibt keine Konten und keine Werbung. Wer für sich allein spielt, überträgt keine Daten.

### 5.4 Partien zu zweit

Ein kleiner Server führt dasselbe Regelwerk aus wie das Spiel und entscheidet, was gilt. Beide Geräte rechnen jeden bestätigten
Zug nach. Gespeichert werden dort nur Spielstand, Raumcode und je Platz ein zufälliger Schlüssel. Einzelheiten stehen in [ONLINE.md](ONLINE.md).

## 6. Etappen

**Stand:** Etappe 1 bis 4 sind programmiert, aus Etappe 5 die Schiffe und Inseln, der Handel, vier weitere Zeitalter, die Zufriedenheit und die Spione. Partien zu zweit sind programmiert, ihr Server ist noch nicht eingerichtet.

Jede Etappe endet mit einem Stand, den du auf dem iPhone ausprobieren kannst.

| Etappe | Inhalt | Fertig, wenn … |
|---|---|---|
| 1. Karte | Projektgerüst, Kartenerzeugung, Schieben und Zoomen, Einheiten bewegen, verdeckte Karte | das Spiel offline vom Home-Bildschirm startet und ein Kundschafter die Karte aufdeckt |
| 2. Aufbau | Städte, Wachstum, Produktion, Arbeiter, Forschung, Speichern | man 150 Runden allein durchspielen und jederzeit fortsetzen kann |
| 3. Gegner | Kampf, Computervölker, Krieg und Frieden, alle Siegwege | eine Partie gewonnen und verloren werden kann |
| 4. Feinschliff | Balance, Einstiegshilfe, Töne, Schwierigkeitsgrade | jemand ohne Erklärung eine Partie spielen kann |
| 5. Erweiterungen | Schiffe und Inseln, Zufriedenheit, Handel, Spione, weitere Zeitalter | nach Wunsch |

**Größte Risiken:** ein überzeugender Computergegner (deshalb früh in Simulationen testen) und
Übersicht auf dem kleinen Bildschirm (deshalb schon Etappe 1 auf dem echten Gerät prüfen).

## 7. Deine Entscheidungen

Ohne andere Rückmeldung gilt jeweils die Vorgabe.

| Frage | Vorgabe | Alternative |
|---|---|---|
| Verteilung | Web-App | App Store |
| Ausrichtung | Hochformat zuerst | Querformat zuerst |
| Partielänge | 1,5–2 Stunden, beim Start auch lang wählbar | nur lange Partien |
| Szenario | historische Völker | Fantasy oder Weltraum |
| Name | Zeitalter | dein Vorschlag |
