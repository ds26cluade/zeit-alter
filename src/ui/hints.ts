import { suggestEscort, suggestRoute } from '../ai/advisor';
import { isAir } from '../engine/air';
import { neighbors } from '../engine/hex';
import { UNITS } from '../data/units';
import { WONDER_IDS } from '../data/buildings';
import { buildObstacle, buyPrice } from '../engine/city';
import { researchPrice } from '../engine/research';
import { hasGarrison, mood } from '../engine/mood';
import { guards } from '../engine/orders';
import { openPromotions } from '../engine/combat';
import { canSail, cargoOf, isShip, isWater, needsEscort } from '../engine/sea';
import { landingPlan } from '../engine/units';
import type { Command } from '../engine/commands';
import { ROUTE_COST } from '../engine/trade';
import { voyageObstacle } from '../engine/voyage';
import { upgradeObstacle, upgradeOption } from '../engine/upgrade';
import { inhabitants } from '../engine/state';
import type { City, GameState, Unit } from '../engine/state';
import { getSetting, setSetting } from './settings';

/** Was der Spieler gerade vor sich hat. */
export interface HintContext {
  game: GameState;
  player: number;
  unit: Unit | null;
  city: City | null;
  /** Weg vorgemerkt, Ziele in Reichweite, empfohlener Stadtplatz. */
  pending: boolean;
  targets: number;
  site: number | null;
  next: string;
}

export interface Hint {
  id: string;
  text: string;
  when: (c: HintContext) => boolean;
  /** Anfang der Beschriftung des Knopfes, der dazu hervorgehoben wird. */
  button?: string;
  /** Wer das einmal getan hat, braucht den Hinweis nicht mehr. */
  learned?: Command['type'][];
}

const own = (c: HintContext) => c.game.cities.filter((x) => x.owner === c.player);
const wars = (c: HintContext) => c.game.relations.some((r) => r.war && (r.a === c.player || r.b === c.player));
const ready = (u: Unit | null): u is Unit => !!u && u.moves > 0 && u.goto === null && !u.work && !u.auto && !u.task;

const nearWater = (game: GameState, tile: number): boolean => neighbors(game.map, tile).some((i) => isWater(game.map.tiles[i]!));

/** Nach Dringlichkeit geordnet: Der erste passende, noch nicht gelernte Hinweis erscheint. */
export const HINTS: Hint[] = [
  {
    id: 'gruenden', button: 'Stadt gründen', learned: ['foundCity'],
    text: 'Willkommen! Das ist dein Siedler. Gründe mit ihm deine erste Stadt, am besten gleich hier.',
    when: (c) => c.unit?.type === 'settler' && !own(c).length,
  },
  {
    id: 'ziel', learned: ['moveUnit'],
    text: 'Die Zahl am Ziel sagt, in wie vielen Runden die Einheit ankommt. Tippe noch einmal darauf, dann zieht sie los.',
    when: (c) => c.pending,
  },
  {
    id: 'angriff', learned: ['attack'],
    text: 'Rote Ecken zeigen Gegner in Reichweite. Tippe darauf, um den erwarteten Schaden zu sehen. Erst ein zweiter Tipp greift an.',
    when: (c) => !!c.unit && c.targets > 0,
  },
  {
    id: 'beschuss', learned: ['cityAttack'],
    text: 'Deine Stadt kann den markierten Gegner beschießen. Tippe auf ihn. Vergisst du es, schießt sie am Rundenende von selbst.',
    when: (c) => !!c.city && c.targets > 0,
  },
  {
    id: 'befoerdern', button: '★', learned: ['promote'],
    text: 'Diese Einheit hat genug Kampferfahrung für eine Beförderung. Wähle einen der Vorteile.',
    when: (c) => !!c.unit && openPromotions(c.unit) > 0,
  },
  {
    id: 'bauen', button: 'Bauauftrag', learned: ['setBuild'],
    text: 'Jede Stadt braucht einen Bauauftrag. Der Vorschlag oben in der Liste ist immer eine gute Wahl.',
    when: (c) => !!c.city && !c.city.build,
  },
  {
    id: 'ziehen', learned: ['moveUnit'],
    text: 'Diese Einheit kann ziehen. Tippe auf ein Feld innerhalb der roten Linie und dann noch einmal. So deckst du die Karte auf.',
    when: (c) => ready(c.unit) && !UNITS[c.unit.type].civil && !isAir(c.unit.type) && own(c).length > 0,
  },
  {
    id: 'forschen', button: 'Forschung', learned: ['setResearch'],
    text: 'Forschung schaltet Gebäude, Einheiten und Feldarbeiten frei. Wähle deine erste Technologie.',
    when: (c) => c.next === 'Forschung wählen',
  },
  {
    id: 'insel',
    text: 'Du lebst auf einer Insel. Mit der Technologie „Seefahrt“ erreichen deine Einheiten andere Inseln und Völker.',
    when: (c) => c.game.world === 'islands' && !canSail(c.game, c.player) && c.game.turn > 5 && c.next === 'Forschung wählen',
  },
  {
    id: 'seefahrt',
    text: 'Diese Einheit kann jetzt übers Meer. Tippe einfach auf ein Wasserfeld. Beim Ein- und Aussteigen endet ihre Bewegung.',
    when: (c) => ready(c.unit) && !isShip(c.unit.type) && !isAir(c.unit.type) && !needsEscort(c.unit.type) && canSail(c.game, c.player),
  },
  {
    id: 'geleitpflicht',
    text: 'Übers Meer brauchen Kampfeinheiten ein Schiff. Lege eine Galeere ans Ufer, tippe sie mit gewählter Einheit an und bringe sie an Bord.',
    when: (c) => ready(c.unit) && needsEscort(c.unit.type) && canSail(c.game, c.player) && nearWater(c.game, c.unit.pos),
  },
  {
    id: 'landen', button: 'Alle an Land', learned: ['land'],
    text: '„Alle an Land“ setzt alle Truppen auf einmal ab, dort, wohin die Pfeile zeigen. Willst du ein anderes Feld, tippe es an.',
    when: (c) => !!c.unit && !c.pending && landingPlan(c.game, c.unit).length > 0,
  },
  {
    id: 'anbord',
    text: 'Das Schiff nimmt alle an Bord mit. Tippe auf ein Feld an einer Küste: Das Schiff fährt hin und setzt alle ab.',
    when: (c) => !!c.unit && cargoOf(c.game, c.unit).length > 0,
  },
  {
    id: 'umrunden', button: 'Welt umrunden', learned: ['circle'],
    text: 'Die Welt ist rund. Das erste Volk, dessen Schiff sie umrundet, bekommt Gold und schnellere Schiffe. Mit „Welt umrunden“ fährt es von selbst.',
    when: (c) => ready(c.unit) && isShip(c.unit.type) && !c.pending && !c.targets && !wars(c) && !cargoOf(c.game, c.unit).length && voyageObstacle(c.game, c.unit) === null,
  },
  {
    id: 'schiff',
    text: 'Galeeren kämpfen nur gegen Ziele auf dem Wasser. Spätere Schiffe beschießen auch Küsten und Städte. Einnehmen können Städte nur Landeinheiten.',
    when: (c) => !!c.unit && isShip(c.unit.type),
  },
  {
    id: 'runde', button: 'Runde beenden', learned: ['endTurn'],
    text: 'Alles ist entschieden. Beende die Runde: Deine Stadt wächst und baut, danach können alle Einheiten wieder ziehen.',
    when: (c) => c.next === 'Runde beenden',
  },
  {
    id: 'mithelfen', button: 'In ', learned: ['station'],
    text: 'Für eine neue Stadt ist hier kein guter Platz mehr. Dafür kann der Siedler in einer Stadt als Einwohner mithelfen.',
    when: (c) => ready(c.unit) && c.unit.type === 'settler' && own(c).length > 0 && c.site === null && !c.pending,
  },
  {
    id: 'siedeln', button: 'Zum empfohlenen',
    text: 'Mehr Städte bedeuten mehr von allem. Die grüne Fahne zeigt einen guten Platz für die nächste.',
    when: (c) => c.unit?.type === 'settler' && own(c).length > 0 && c.site !== null && c.site !== c.unit.pos,
  },
  {
    id: 'angekommen', button: 'Stadt gründen',
    text: 'Dein Siedler steht an einem guten Platz. Gründe hier die nächste Stadt.',
    when: (c) => ready(c.unit) && c.unit.type === 'settler' && own(c).length > 0 && c.site === c.unit.pos,
  },
  {
    id: 'arbeiter', button: 'Automatisch', learned: ['automate'],
    text: 'Arbeiter verbessern die Felder um deine Städte. Mit „Automatisch“ suchen sie sich ihre Arbeit selbst.',
    when: (c) => ready(c.unit) && c.unit.type === 'worker',
  },
  {
    id: 'tunnel', button: 'Bauwerke',
    text: 'Pioniere können jetzt Bergminen bauen, die Gold bringen, und Tunnel graben: Tippe auf ein Gebirge oder auf „Bauwerke“.',
    when: (c) => ready(c.unit) && c.unit.type === 'pioneer' && !c.pending && c.game.players[c.player]!.techs.includes('ingenieurwesen'),
  },
  {
    id: 'eisenbahn', button: 'Straßen bauen', learned: ['automate', 'buildRoad'],
    text: 'Pioniere können jetzt Eisenbahnen bauen, auf denen alle dreimal so weit kommen. Mit „Straßen bauen“ rüsten sie dein Netz von selbst um.',
    when: (c) => ready(c.unit) && c.unit.type === 'pioneer' && !c.pending && c.game.players[c.player]!.techs.includes('eisenbahn'),
  },
  {
    id: 'pionier', button: 'Straßen bauen', learned: ['automate', 'buildRoad'],
    text: 'Pioniere bauen Straßen, auf denen alle doppelt so weit kommen. Mit „Straßen bauen“ verbinden sie Städte und Grenzen von selbst.',
    when: (c) => ready(c.unit) && c.unit.type === 'pioneer' && !c.pending,
  },
  {
    id: 'erkunden', button: 'Erkunden', learned: ['explore'],
    text: 'Mit „Erkunden“ zieht der Kundschafter von selbst los, bis er Feinde sieht oder nichts mehr zu entdecken ist.',
    when: (c) => ready(c.unit) && c.unit.type === 'scout' && !c.pending && c.game.turn >= 3,
  },
  {
    id: 'stationieren', button: 'Stationieren', learned: ['restUnit', 'station'],
    text: '„Stationieren“ lässt die Einheit als Besatzung hier. Sie macht die Stadt stärker und zufriedener und fragt nicht mehr nach Befehlen.',
    when: (c) => ready(c.unit) && needsEscort(c.unit.type) && c.game.turn >= 4 && own(c).some((x) => x.pos === c.unit!.pos),
  },
  {
    id: 'einheiten',
    text: 'Einheit aus den Augen verloren? Der Knopf mit der Liste links oben zeigt alle und springt zu ihnen.',
    when: (c) => !c.city && c.game.turn >= 12 && c.game.units.filter((u) => u.owner === c.player && (u.auto || u.task || u.work || u.goto !== null)).length >= 2,
  },
  {
    id: 'verschanzen', button: 'Verschanzen', learned: ['restUnit'],
    text: '„Verschanzen“ lässt die Einheit stehen. Sie verteidigt sich besser, heilt und fragt nicht mehr nach Befehlen.',
    when: (c) => ready(c.unit) && c.unit.type !== 'scout' && !UNITS[c.unit.type].civil && !isWater(c.game.map.tiles[c.unit.pos]!) && c.game.turn >= 4 && !own(c).some((x) => x.pos === c.unit!.pos),
  },
  {
    id: 'sternwarte',
    text: 'Du kannst jetzt die Große Sternwarte bauen. Wer sie zuerst vollendet, gewinnt. Die anderen erfahren davon, also schütze die Stadt gut.',
    when: (c) => c.game.length === 'short' && c.game.players[c.player]!.techs.includes('astronomie'),
  },
  {
    id: 'weltausstellung',
    text: 'Du kannst jetzt die Weltausstellung bauen. Wer sie zuerst vollendet, gewinnt. Die anderen erfahren davon, also schütze die Stadt gut.',
    when: (c) => c.game.length === 'long' && c.game.players[c.player]!.techs.includes('elektrizitaet'),
  },
  {
    id: 'flugzeug', learned: ['restUnit'], button: 'Bereitschaft',
    text: 'Flugzeuge greifen rot markierte Ziele an und kehren zurück. Jäger in Bereitschaft fangen feindliche Flugzeuge von selbst ab.',
    when: (c) => ready(c.unit) && isAir(c.unit.type),
  },
  {
    id: 'mondlandung',
    text: 'Du kannst jetzt die Mondlandung vorbereiten. Wer sie zuerst vollendet, gewinnt. Die anderen erfahren davon, also schütze die Stadt gut.',
    when: (c) => c.game.length === 'epic' && c.game.players[c.player]!.techs.includes('raumfahrt'),
  },
  {
    id: 'besatzung', button: 'Besatzung', learned: ['station'],
    text: 'Diese Stadt hat keine Besatzung. Tippe auf „Besatzung“ und wähle eine Kampfeinheit, die sie bewachen soll.',
    when: (c) => !!c.city && c.game.players.length > 1 && c.game.turn >= 8 && !hasGarrison(c.game, c.city) && guards(c.game, c.city).length > 0,
  },
  {
    id: 'modernisieren', button: 'Modernisieren', learned: ['upgrade', 'upgradeAll'],
    text: 'Diese Einheit ist veraltet. Im eigenen Gebiet rüstest du sie gegen Gold um. „Alle modernisieren“ macht das für alle auf einmal und ist oft billiger.',
    when: (c) => !!c.unit && !upgradeObstacle(c.game, c.unit) && upgradeOption(c.game, c.unit)!.price <= c.game.players[c.player]!.gold,
  },
  {
    id: 'krieg',
    text: 'Du bist im Krieg. Am sichersten sind Städte mit einer verschanzten Einheit und einer Stadtmauer. Frieden schließt du im Menü unter „Völker“.',
    when: wars,
  },
  {
    id: 'zufriedenheit', button: 'Zufriedenheit',
    text: 'Diese Stadt wächst nicht mehr, weil ihre Einwohner unzufrieden sind. Tippe auf „Zufriedenheit“, um zu sehen, was hilft.',
    when: (c) => !!c.city && inhabitants(c.game, c.city) > 1 && mood(c.game, c.city) <= 0,
  },
  {
    id: 'handel', button: 'Handelsweg', learned: ['openRoute'],
    text: 'Diese Stadt kann einen Handelsweg eröffnen. Er bringt jede Runde Gold, am meisten mit fernen Städten anderer Völker.',
    when: (c) => c.next.startsWith('Handelsweg') || (!!c.city && c.game.players[c.player]!.gold >= ROUTE_COST && suggestRoute(c.game, c.city) !== null),
  },
  {
    id: 'geleit', button: 'Handelsweg sichern',
    text: 'Ein Schiff auf einem deiner Seewege bringt 2 Gold je Runde und verhindert Plünderungen. Dort kann es vor Anker liegen.',
    when: (c) => ready(c.unit) && isShip(c.unit.type) && suggestEscort(c.game, c.unit) !== null,
  },
  {
    id: 'spion', button: 'Spion', learned: ['sendSpy'],
    text: 'Dein erster Spion ist bereit. Schicke ihn in eine fremde Stadt, oder lass ihn zu Hause, dann schützt er dein Volk vor fremden Spionen.',
    when: (c) => c.next.startsWith('Spion'),
  },
  {
    id: 'voelker',
    text: 'Du kennst jetzt ein anderes Volk. Sein Gebiet ist im Frieden gesperrt. Krieg und Frieden findest du im Menü unter „Völker“.',
    when: (c) => c.game.relations.some((r) => r.met && (r.a === c.player || r.b === c.player)),
  },
  {
    id: 'bauliste', button: 'Bauliste', learned: ['setQueue', 'autoBuild'],
    text: 'Plane voraus: Auf die „Bauliste“ passen fünf weitere Aufträge. Dort kannst du die Stadt auch selbst entscheiden lassen.',
    when: (c) => !!c.city?.build && c.game.cities.filter((x) => x.owner === c.player).length >= 3,
  },
  {
    id: 'weltwunder',
    text: 'Weltwunder gibt es nur einmal auf der Welt. Sie helfen deinem ganzen Reich. Du findest sie beim Bauauftrag und im Menü.',
    when: (c) => !!c.city && c.city.buildings.length >= 3 && WONDER_IDS.some((id) => !buildObstacle(c.game, c.city!, id)),
  },
  {
    id: 'vertraege', learned: ['propose'],
    text: 'Mit anderen Völkern kannst du verhandeln: über Durchzug, Bündnisse, Technologien und Tribut. Öffne dazu im Menü „Völker“.',
    when: (c) => c.game.turn >= 25 && c.game.relations.some((r) => r.met && !r.war && (r.a === c.player || r.b === c.player)),
  },
  {
    id: 'kaufen', button: 'Kaufen', learned: ['buy'],
    text: 'Du hast genug Gold, um diesen Auftrag zu kaufen. Dann ist er schon nächste Runde fertig.',
    when: (c) => !!c.city && (buyPrice(c.game, c.city) ?? Infinity) <= c.game.players[c.player]!.gold,
  },
  {
    id: 'forschungkaufen', learned: ['buyResearch'],
    text: 'Dein Gold reicht, um die laufende Forschung zu kaufen. Tippe dazu oben auf die Forschung.',
    when: (c) => (researchPrice(c.game, c.player) ?? Infinity) <= c.game.players[c.player]!.gold,
  },
  {
    id: 'felder', learned: ['toggleTile'],
    text: 'Weiße Scheiben zeigen, welche Felder deine Einwohner bearbeiten. Tippe auf ein anderes Feld, um es selbst festzulegen.',
    when: (c) => !!c.city?.build && c.game.turn >= 5,
  },
];

export class Hints {
  private done = new Set((getSetting('hinweise-gelernt') ?? '').split(',').filter(Boolean));
  private enabled = getSetting('hinweise') !== 'aus';
  /** Runde, in der ein Hinweis zuerst erschien. Danach gilt er als gelesen. */
  private shownIn = new Map<string, number>();

  get on(): boolean {
    return this.enabled;
  }

  /** Beim Einschalten beginnt die Einführung von vorn. */
  toggle(on: boolean): void {
    this.enabled = on;
    setSetting('hinweise', on ? 'an' : 'aus');
    if (!on) return;
    this.done.clear();
    this.shownIn.clear();
    setSetting('hinweise-gelernt', '');
  }

  pick(c: HintContext): Hint | null {
    if (!this.enabled || c.game.outcome) return null;
    for (const [id, turn] of this.shownIn) if (c.game.turn > turn + 1) this.finish(id);
    const hint = HINTS.find((h) => !this.done.has(h.id) && h.when(c)) ?? null;
    if (hint && !this.shownIn.has(hint.id)) this.shownIn.set(hint.id, c.game.turn);
    return hint;
  }

  finish(id: string): void {
    this.shownIn.delete(id);
    if (this.done.has(id)) return;
    this.done.add(id);
    setSetting('hinweise-gelernt', [...this.done].join(','));
  }

  learn(type: Command['type']): void {
    for (const h of HINTS) if (h.learned?.includes(type)) this.finish(h.id);
  }

  /** Eine neue Partie zählt ihre Runden wieder von eins. */
  restart(): void {
    this.shownIn.clear();
  }
}
