import type { History } from './history';
import { BUILDINGS, WONDER_IDS } from '../data/buildings';
import type { BuildId, BuildingId, WonderId } from '../data/buildings';
import type { MissionId } from '../data/missions';
import type { CivId } from '../data/civs';
import type { DifficultyId } from '../data/difficulty';
import { SPEED, WORKS } from '../data/improvements';
import type { ImprovementId, WayId, WorkId } from '../data/improvements';
import { LENGTHS } from '../data/lengths';
import type { LengthId } from '../data/lengths';
import { TECHS } from '../data/techs';
import type { TechId } from '../data/techs';
import { FOREST, RESOURCES, TERRAIN } from '../data/terrain';
import type { ResourceId, TerrainId, Yields } from '../data/terrain';
import { UNITS } from '../data/units';
import type { UnitTypeId } from '../data/units';
import type { WorldId } from '../data/worlds';
import { neighbors } from './hex';
import type { Grid } from './hex';
import { isAir } from './air';
import { canSail, isShip, isWater } from './sea';

export const SAVE_VERSION = 11;

export interface Tile {
  terrain: TerrainId;
  forest?: true;
  resource?: ResourceId;
  improvement?: ImprovementId;
  road?: true;
  /** Ausgebaute Straße. */
  way?: 'rail' | 'motorway';
  /** Durch dieses Gebirge führt ein Tunnel. */
  tunnel?: true;
  fort?: true;
  /** Stadt, zu deren Gebiet das Feld gehört. */
  city?: number;
}

export interface GameMap extends Grid {
  tiles: Tile[];
}

export interface Unit {
  id: number;
  type: UnitTypeId;
  owner: number;
  pos: number;
  hp: number;
  /** Übrige Bewegungspunkte in dieser Runde, auf Straßen auch halbe. */
  moves: number;
  /** Ziel eines Marsches über mehrere Runden. */
  goto: number | null;
  /** In dieser Runde bewusst übersprungen. */
  skipped: boolean;
  /** Verschanzt oder schlafend, bis ein neuer Befehl kommt. */
  resting: boolean;
  /** Laufender Auftrag eines Arbeiters. */
  /** `tile` steht nur bei Tunnel und Bergmine dabei, denn die gräbt der Pionier vom Nachbarfeld aus. */
  work: { kind: WorkId; left: number; tile?: number } | null;
  /** Arbeiter sucht sich seine Aufträge selbst, ein Pionier verbindet die eigenen Städte. */
  auto: boolean;
  /** Auftrag über mehrere Runden: eine Straße bauen, die Karte erkunden, in eine Stadt ziehen und sie bewachen die Welt umrunden oder die Ladung an Land bringen. */
  task?: { kind: 'road'; from: number; to: number; direct?: true; way?: WayId } | { kind: 'explore' } | { kind: 'station' } | { kind: 'circle' } | { kind: 'land'; tile: number } | { kind: 'shaft'; tile: number };
  xp: number;
  promotions: PromotionId[];
  /** Runden in Verschanzung, höchstens 2. */
  dug: number;
  /** Hat in dieser Runde gezogen oder gekämpft und heilt deshalb nicht. */
  acted: boolean;
  /** Jäger, der in dieser Runde schon einen Angriff abgefangen hat. */
  flown?: true;
  /** Schiffe: Spalten, um die es weiter nach Osten (oder negativ nach Westen) gekommen ist, solange die Welt nicht umrundet ist. */
  lap?: number;
}

export type PromotionId = 'attack' | 'defense' | 'healing';

export type Focus = 'balanced' | 'growth' | 'production' | 'gold' | 'science';

export interface City {
  id: number;
  owner: number;
  name: string;
  pos: number;
  pop: number;
  /** Nahrungsspeicher für das nächste Wachstum. */
  food: number;
  /** Angesammelte Produktion, bleibt beim Wechsel des Auftrags erhalten. */
  production: number;
  build: BuildId | null;
  /** Was danach gebaut wird, der nächste Auftrag zuerst. Fehlt, wenn nichts geplant ist. */
  queue?: BuildId[];
  /** Ist die Bauliste leer, entscheidet die Stadt selbst. */
  auto?: true;
  buildings: BuildingId[];
  focus: Focus;
  /** Von Hand festgelegte Felder. */
  locked: number[];
  /** Fortschritt bis zum nächsten Feld und Anzahl bisher gewonnener Felder. */
  border: number;
  claimed: number;
  hp: number;
  /** Hat in dieser Runde schon geschossen. */
  fired: boolean;
  /** Wurde in dieser Runde angegriffen und erholt sich deshalb nicht. */
  hit: boolean;
  /** Volk, dessen ursprüngliche Hauptstadt das ist. */
  capitalOf: number | null;
  /** Volk, das die Stadt gegründet hat. Es wird bei einer Rückkehr nicht als Eroberer empfangen. */
  founder: number;
  /** Runde der letzten Eroberung durch ein fremdes Volk. */
  taken: number | null;
  /** Unruhe zu Beginn der Runde, damit nur ihr Beginn und ihr Ende gemeldet werden. */
  restless: boolean;
  /** Ausgleich für Städte aus Partien, die vor der Zufriedenheit begonnen haben. */
  grace?: number;
  /** Bis zu dieser Runde schüren fremde Spione Unmut. */
  agitated?: number;
}

export interface Player {
  civ: CivId;
  techs: TechId[];
  research: TechId | null;
  /** Angesammelte Forschung, bleibt beim Wechsel des Ziels erhalten. */
  science: number;
  gold: number;
  /** Anzahl je gegründeter Städte, bestimmt den nächsten Namen. */
  founded: number;
  /** Je Feld 1, sobald es einmal gesehen wurde. */
  explored: number[];
}

/** Handelsweg einer Stadt, höchstens einer je Stadt. Er gehört dem Volk der Stadt `city`. */
export interface Route {
  city: number;
  to: number;
  /** Felder ohne die eigene Stadt, das letzte ist die Partnerstadt. */
  path: number[];
  /** Wurde in der letzten Runde geplündert. */
  raided: boolean;
}

/** Spion. Ohne Stadt ist er zu Hause und schützt das eigene Volk. */
export interface Spy {
  id: number;
  owner: number;
  /** Fremde Stadt, in der er arbeitet oder zu der er reist. */
  city: number | null;
  mission: MissionId | null;
  arrived: boolean;
  /** Runden bis zur Ankunft oder bis zum Ende des laufenden Versuchs. */
  left: number;
}

/** Verhältnis zweier Völker, `a` ist der kleinere Index. */
export interface Relation {
  a: number;
  b: number;
  met: boolean;
  war: boolean;
  /** Runde, in der der jetzige Zustand begann. */
  since: number;
  /** Bis zu dieser Runde schützt ein Friedensvertrag. */
  truce: number;
  /** Runde, in der das gegenseitige Durchzugsrecht oder das Bündnis endet. */
  pass?: number;
  ally?: number;
  /** Bis dahin trägt ein Volk dem anderen einen Tribut nach. */
  grudge?: number;
  /** Runde des letzten Technologiegeschäfts, des letzten Angebots und der letzten Drohung eines Computervolks an einen Menschen. */
  dealt?: number;
  asked?: number;
  demand?: number;
}

/** Vertrag aus Sicht dessen, der ihn vorschlägt: `want` bekommt er, `give` gibt er her. */
export type Deal =
  | { kind: 'pass' }
  | { kind: 'ally' }
  | { kind: 'tech'; want?: TechId; give?: TechId }
  | { kind: 'tribute' }
  /** Frieden gegen Gold. */
  | { kind: 'ransom' };

/** Angebot von `by` an `to` aus der Runde `turn`. Ohne `deal` geht es um Frieden. Ein negativer Preis ist Gold für `by`. */
export interface Offer {
  by: number;
  to: number;
  turn: number;
  deal?: Deal;
  price?: number;
}

/** `player` ist der Sieger. Bei `eliminated` hat er den letzten Menschen ausgelöscht. */
export type Outcome = { reason: 'science' | 'time' | 'conquest' | 'eliminated'; player: number };

/** Vollständiger Spielstand, enthält nur JSON-taugliche Werte. */
export interface GameState {
  version: typeof SAVE_VERSION;
  seed: number;
  /** Fortlaufender Zufallszustand für Spielereignisse. Neu laden ändert Kämpfe deshalb nicht. */
  rng: number;
  turn: number;
  map: GameMap;
  /** Gewählte Weltform, allen Völkern bekannt. */
  world: WorldId;
  /** Bestimmt Zeitalter, Rundenzahl und wissenschaftliches Ziel. */
  length: LengthId;
  /** Wirkt nur auf die Computervölker. */
  difficulty: DifficultyId;
  players: Player[];
  /** Völker, die von Menschen geführt werden. In einer Partie für sich allein ist das Volk 0. */
  humans: number[];
  relations: Relation[];
  /** Offene Angebote an Menschen. */
  offers: Offer[];
  units: Unit[];
  cities: City[];
  routes: Route[];
  spies: Spy[];
  nextId: number;
  /** Volk, das als erstes die Welt umrundet hat. */
  circled?: { player: number; turn: number };
  /** Aufzeichnung für den Rückblick am Ende. Ältere Partien beginnen damit erst beim Weiterspielen. */
  history?: History;
  outcome: Outcome | null;
}

/** Führt ein Mensch dieses Volk? */
export const isHuman = (state: GameState, player: number): boolean => state.humans.includes(player);

/** Letzte Runde der Partie. */
export const lastTurn = (state: GameState): number => LENGTHS[state.length].turns;

/** Technischer Stand für die Wehrkraft der Städte: Technologien ab der Renaissance zählen doppelt. */
export const techLevel = (player: Player): number => player.techs.reduce((n, t) => n + (TECHS[t].era >= 3 ? 2 : 1), 0);

/** Bewegungskosten des Feldes zu Fuß und ohne Straße, `null` heißt nicht betretbar. */
export function moveCost(tile: Tile, civ?: CivId): number | null {
  if (tile.tunnel) return 1;
  const base = TERRAIN[tile.terrain].moveCost;
  return base !== null && tile.forest && civ !== 'celts' ? Math.max(base, FOREST.moveCost) : base;
}

/** Bester Weg auf dem Feld oder `null`. */
export const wayOf = (t: Tile): WayId | null => (t.road ? t.way ?? 'road' : null);

/** Tempo auf dem Feld. Durch Städte führt immer der schnellste Weg hindurch. */
export function speedAt(state: GameState, tile: number): number {
  const way = wayOf(state.map.tiles[tile]!);
  return !way ? 1 : way === 'road' && cityAt(state, tile) ? SPEED.motorway : SPEED[way];
}

/**
 * Tempo zwischen zwei Nachbarfeldern, das langsamere Ende zählt. Eisenbahnen und Autobahnen eines Kriegsgegners nützen
 * nicht mehr als eine Straße.
 */
function speedBetween(state: GameState, player: number, from: number, to: number): number {
  const [a, b] = [state.map.tiles[from]!, state.map.tiles[to]!];
  if (!a.road || !b.road) return 1;
  if (!a.way && !b.way) return SPEED.road;
  const speed = Math.min(speedAt(state, from), speedAt(state, to));
  const hostile = [from, to].some((i) => {
    const owner = tileOwner(state, i);
    return owner !== null && owner !== player && atWar(state, player, owner);
  });
  return hostile ? Math.min(speed, SPEED.road) : speed;
}

/** Kleinster Teil eines Bewegungspunkts. Hälften, Drittel und Viertel gehen darin glatt auf. */
export const STEP_PARTS = 12;
export const roundMoves = (moves: number): number => Math.round(moves * STEP_PARTS) / STEP_PARTS;

/** Kosten eines Schritts der Einheit. Auf Straße, Eisenbahn und Autobahn sinken sie auf die Hälfte, ein Drittel, ein Viertel. */
export function stepCost(state: GameState, unit: Pick<Unit, 'type' | 'owner'>, from: number, to: number): number | null {
  const { map } = state;
  // Flugzeuge ziehen nicht über Land, sie werden verlegt.
  if (isAir(unit.type)) return null;
  const water = isWater(map.tiles[to]!);
  if (isShip(unit.type)) return water || cityAt(state, to)?.owner === unit.owner ? 1 : null;
  if (water) return canSail(state, unit.owner) ? 1 : null;
  const cost = moveCost(map.tiles[to]!, state.players[unit.owner]!.civ);
  return cost === null ? null : cost / speedBetween(state, unit.owner, from, to);
}

/** Vorkommen, soweit der Spieler es mit seinen Technologien erkennt. */
export function knownResource(player: Player, tile: Tile): ResourceId | undefined {
  const by = tile.resource && RESOURCES[tile.resource].revealedBy;
  return by && !player.techs.includes(by) ? undefined : tile.resource;
}

export function tileYields(tile: Tile, resource: ResourceId | undefined): Yields {
  const t = TERRAIN[tile.terrain];
  const r = resource ? RESOURCES[resource] : { food: 0, production: 0, gold: 0 };
  // Bergminen brauchen keinen Einwohner, ihr Gold rechnet die Stadt selbst.
  const built = tile.terrain === 'mountain' ? undefined : tile.improvement;
  return {
    food: t.food + r.food + (built === 'farm' ? 1 : 0),
    production: t.production + r.production + (tile.forest ? FOREST.production : 0) + (built && built !== 'farm' ? 1 : 0),
    gold: t.gold + r.gold,
  };
}

/** Ertrag eines Feldes für ein Volk: nur bekannte Vorkommen, mit Volksvorteil. */
export function playerYields(player: Player, tile: Tile): Yields {
  const y = tileYields(tile, knownResource(player, tile));
  const bonus = player.civ === 'egypt' ? tile.improvement === 'farm' && tile.terrain === 'grass' : player.civ === 'celts' && tile.forest;
  return bonus ? { ...y, gold: y.gold + 1 } : y;
}

export const cityAt = (state: GameState, tile: number): City | undefined => state.cities.find((c) => c.pos === tile);
/** Siedler, der in dieser Stadt stationiert ist und dort als Einwohner mithilft. */
export const isHelper = (u: Unit, city: City): boolean =>
  u.type === 'settler' && u.pos === city.pos && u.owner === city.owner && u.goto === null && u.task?.kind === 'station';
export const helpersOf = (state: GameState, city: City): Unit[] => state.units.filter((u) => isHelper(u, city));

/** Alle, die in der Stadt leben, samt mithelfenden Siedlern. Nur was die Stadt auf Dauer verliert, rechnet allein mit `pop`. */
export const inhabitants = (state: GameState, city: City): number => city.pop + helpersOf(state, city).length;

export const cityById = (state: GameState, id: number | undefined): City | undefined => state.cities.find((c) => c.id === id);

/** Spieler, dem das Feld gehört. */
export function tileOwner(state: GameState, tile: number): number | null {
  return cityById(state, state.map.tiles[tile]!.city)?.owner ?? null;
}

export function relation(state: GameState, a: number, b: number): Relation | undefined {
  const [x, y] = a < b ? [a, b] : [b, a];
  return state.relations.find((r) => r.a === x && r.b === y);
}

export const atWar = (state: GameState, a: number, b: number): boolean => !!relation(state, a, b)?.war;
export const allied = (state: GameState, a: number, b: number): boolean => (relation(state, a, b)?.ally ?? 0) > state.turn;
/** Dürfen die Völker im Frieden durch das Gebiet des anderen ziehen? Im Bündnis immer. */
export const mayPass = (state: GameState, a: number, b: number): boolean => (relation(state, a, b)?.pass ?? 0) > state.turn || allied(state, a, b);

/** Einheit wartet noch auf eine Entscheidung. */
export function needsOrders(u: Unit): boolean {
  return u.moves > 0 && !u.skipped && !u.resting && !u.auto && !u.task && u.goto === null && u.work === null;
}

export type Slot = 'civil' | 'fighter' | 'ship';
/** So viele eigene Einheiten jeder Art haben auf einem Feld Platz. */
const SLOTS: Record<Slot, number> = { civil: 3, fighter: 3, ship: 1 };
/** Kampfeinheiten, die in einer Stadt mit Kaserne Platz haben. */
export const BARRACKS_ROOM = 20;

/** Platz für eigene Einheiten dieser Art auf dem Feld. */
export function roomFor(state: GameState, tile: number, slot: Slot): number {
  return slot === 'fighter' && cityAt(state, tile)?.buildings.includes('barracks') ? BARRACKS_ROOM : SLOTS[slot];
}

/** Platz, den eine Einheit auf dem Feld belegt. Flugzeuge stehen auf dem Flughafen und zählen nicht mit. */
export const slotOf = (type: UnitTypeId): Slot | null =>
  isAir(type) ? null : UNITS[type].civil ? 'civil' : UNITS[type].ship ? 'ship' : 'fighter';

/** Haben die Einheiten auf dem Feld neben den eigenen Platz, die dort schon stehen? */
export function hasRoom(state: GameState, owner: number, tile: number, coming: { type: UnitTypeId }[]): boolean {
  const there = state.units.filter((u) => u.pos === tile && u.owner === owner);
  const count = (list: { type: UnitTypeId }[], slot: Slot) => list.filter((u) => slotOf(u.type) === slot).length;
  return (Object.keys(SLOTS) as Slot[]).every((s) => !count(coming, s) || count(there, s) + count(coming, s) <= roomFor(state, tile, s));
}

/** Gebirge, durch das noch kein Weg führt. */
export const isUndug = (t: Tile): boolean => t.terrain === 'mountain' && !t.tunnel;

/** Arbeiten, die auf dem Feld jetzt möglich sind, von Arbeitern oder Pionieren. */
export function possibleWorks(state: GameState, player: number, tile: number): WorkId[] {
  const t = state.map.tiles[tile]!;
  const p = state.players[player]!;
  const owner = tileOwner(state, tile);
  const own = owner === player;
  const foreign = !own && owner !== null;
  const shaft = own && t.terrain === 'mountain' && !t.improvement;
  if (isUndug(t)) return (['tunnel', 'shaft'] as const).filter((w) => (w === 'shaft' ? shaft : !foreign) && p.techs.includes(WORKS[w].tech));
  if (cityAt(state, tile) || moveCost(t) === null) return [];
  const enemy = foreign && atWar(state, player, owner);
  const fits: Record<WorkId, boolean> = {
    farm: own && !t.fort && !t.improvement && !t.forest && (t.terrain === 'grass' || t.terrain === 'plains') && knownResource(p, t) !== 'horses',
    mine: own && !t.fort && !t.improvement && t.terrain === 'hill',
    pasture: own && !t.fort && t.improvement !== 'pasture' && !t.forest && knownResource(p, t) === 'horses',
    clear: own && !!t.forest,
    road: !foreign && !t.road,
    rail: !foreign && !t.way,
    motorway: !foreign && t.way !== 'motorway',
    tunnel: false,
    shaft,
    // Zwischen zwei Festungen bleibt mindestens ein Feld frei.
    fort: !foreign && !t.fort && !t.tunnel && !t.improvement && !neighbors(state.map, tile).some((n) => state.map.tiles[n]!.fort),
    plant: own && !t.forest && !t.fort && !t.improvement && (t.terrain === 'grass' || t.terrain === 'plains' || t.terrain === 'tundra'),
    raze: (!foreign || enemy) && ((!!t.road && !t.tunnel) || !!t.fort || (enemy && !!t.improvement)),
  };
  return (Object.keys(fits) as WorkId[]).filter((w) => fits[w] && p.techs.includes(WORKS[w].tech));
}

/** Anteil des begehbaren Landes, das der Spieler gesehen hat (0–1). */
export function exploredShare(state: GameState, player: number): number {
  const { explored } = state.players[player]!;
  let land = 0;
  let seen = 0;
  state.map.tiles.forEach((t, i) => {
    if (moveCost(t) === null) return;
    land++;
    seen += explored[i]!;
  });
  return seen / land;
}

/** Stadt, in der das Weltwunder steht. */
export const wonderCity = (state: GameState, id: WonderId): City | undefined => state.cities.find((c) => c.buildings.includes(id));
export const hasWonder = (state: GameState, player: number, id: WonderId): boolean => wonderCity(state, id)?.owner === player;
export const wondersOf = (state: GameState, player: number): WonderId[] => WONDER_IDS.filter((id) => hasWonder(state, player, id));
/** Summe der Zuschläge, die Weltwunder jeder Stadt des Volkes bringen. */
export function empireBonus(state: GameState, player: number): Required<NonNullable<(typeof BUILDINGS)['palace']['empire']>> {
  const sum = { production: 0, gold: 0, science: 0, mood: 0, strength: 0 };
  for (const c of state.cities) {
    if (c.owner !== player) continue;
    for (const b of c.buildings) {
      const { empire } = BUILDINGS[b];
      if (empire) for (const k of Object.keys(empire) as (keyof typeof sum)[]) sum[k] += empire[k]!;
    }
  }
  return sum;
}

/** Punkte je Weltwunder. */
export const WONDER_POINTS = 15;

export function score(state: GameState, player: number) {
  const cities = state.cities.filter((c) => c.owner === player);
  const ids = new Set(cities.map((c) => c.id));
  const parts = {
    people: 3 * cities.reduce((n, c) => n + inhabitants(state, c), 0),
    cities: 5 * cities.length,
    techs: 4 * (state.players[player]!.techs.length - 1),
    land: state.map.tiles.filter((t) => t.city !== undefined && ids.has(t.city)).length,
    wonders: WONDER_POINTS * wondersOf(state, player).length,
  };
  return { ...parts, total: parts.people + parts.cities + parts.techs + parts.land + parts.wonders };
}
