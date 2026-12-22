import type { BuildId, BuildingId } from '../data/buildings';
import { WORKS } from '../data/improvements';
import type { ImprovementId, WorkId } from '../data/improvements';
import type { TechId } from '../data/techs';
import { FOREST, RESOURCES, TERRAIN } from '../data/terrain';
import type { ResourceId, TerrainId, Yields } from '../data/terrain';
import { UNITS } from '../data/units';
import type { UnitTypeId } from '../data/units';
import type { Grid } from './hex';

export const SAVE_VERSION = 2;
export const LAST_TURN = 150;

export interface Tile {
  terrain: TerrainId;
  forest?: true;
  resource?: ResourceId;
  improvement?: ImprovementId;
  road?: true;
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
  work: { kind: WorkId; left: number } | null;
  /** Arbeiter sucht sich seine Aufträge selbst. */
  auto: boolean;
}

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
  buildings: BuildingId[];
  focus: Focus;
  /** Von Hand festgelegte Felder. */
  locked: number[];
  /** Fortschritt bis zum nächsten Feld und Anzahl bisher gewonnener Felder. */
  border: number;
  claimed: number;
}

export interface Player {
  name: string;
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

export type Outcome = { reason: 'science' | 'time'; player: number };

/** Vollständiger Spielstand, enthält nur JSON-taugliche Werte. */
export interface GameState {
  version: typeof SAVE_VERSION;
  seed: number;
  /** Fortlaufender Zufallszustand für Spielereignisse. */
  rng: number;
  turn: number;
  map: GameMap;
  players: Player[];
  units: Unit[];
  cities: City[];
  nextId: number;
  outcome: Outcome | null;
}

/** Bewegungskosten des Feldes ohne Straße, `null` heißt nicht betretbar. */
export function moveCost(tile: Tile): number | null {
  const base = TERRAIN[tile.terrain].moveCost;
  return base !== null && tile.forest ? Math.max(base, FOREST.moveCost) : base;
}

/** Kosten eines Schritts. Zwischen zwei Straßenfeldern halbieren sie sich. */
export function stepCost(map: GameMap, from: number, to: number): number | null {
  const cost = moveCost(map.tiles[to]!);
  return cost !== null && map.tiles[from]!.road && map.tiles[to]!.road ? cost / 2 : cost;
}

/** Vorkommen, soweit der Spieler es mit seinen Technologien erkennt. */
export function knownResource(player: Player, tile: Tile): ResourceId | undefined {
  const by = tile.resource && RESOURCES[tile.resource].revealedBy;
  return by && !player.techs.includes(by) ? undefined : tile.resource;
}

export function tileYields(tile: Tile, resource: ResourceId | undefined): Yields {
  const t = TERRAIN[tile.terrain];
  const r = resource ? RESOURCES[resource] : { food: 0, production: 0, gold: 0 };
  const built = tile.improvement;
  return {
    food: t.food + r.food + (built === 'farm' ? 1 : 0),
    production: t.production + r.production + (tile.forest ? FOREST.production : 0) + (built && built !== 'farm' ? 1 : 0),
    gold: t.gold + r.gold,
  };
}

export const cityAt = (state: GameState, tile: number): City | undefined => state.cities.find((c) => c.pos === tile);
export const cityById = (state: GameState, id: number | undefined): City | undefined => state.cities.find((c) => c.id === id);

/** Spieler, dem das Feld gehört. */
export function tileOwner(state: GameState, tile: number): number | null {
  return cityById(state, state.map.tiles[tile]!.city)?.owner ?? null;
}

/** Einheit wartet noch auf eine Entscheidung. */
export function needsOrders(u: Unit): boolean {
  return u.moves > 0 && !u.skipped && !u.resting && !u.auto && u.goto === null && u.work === null;
}

/** Auf jedem Feld ist Platz für eine Kampf- und eine zivile Einheit. */
export function sharesSlot(a: UnitTypeId, b: UnitTypeId): boolean {
  return !!UNITS[a].civil === !!UNITS[b].civil;
}

/** Arbeiten, die ein Arbeiter auf dem Feld jetzt beginnen kann. */
export function possibleWorks(state: GameState, player: number, tile: number): WorkId[] {
  const t = state.map.tiles[tile]!;
  const p = state.players[player]!;
  if (cityAt(state, tile) || moveCost(t) === null) return [];
  const own = tileOwner(state, tile) === player;
  const foreign = !own && tileOwner(state, tile) !== null;
  const fits: Record<WorkId, boolean> = {
    farm: own && !t.improvement && !t.forest && (t.terrain === 'grass' || t.terrain === 'plains') && knownResource(p, t) !== 'horses',
    mine: own && !t.improvement && t.terrain === 'hill',
    pasture: own && t.improvement !== 'pasture' && !t.forest && knownResource(p, t) === 'horses',
    clear: own && !!t.forest,
    road: !foreign && !t.road,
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

export function score(state: GameState, player: number) {
  const cities = state.cities.filter((c) => c.owner === player);
  const ids = new Set(cities.map((c) => c.id));
  const parts = {
    people: 3 * cities.reduce((n, c) => n + c.pop, 0),
    cities: 5 * cities.length,
    techs: 4 * (state.players[player]!.techs.length - 1),
    land: state.map.tiles.filter((t) => t.city !== undefined && ids.has(t.city)).length,
  };
  return { ...parts, total: parts.people + parts.cities + parts.techs + parts.land };
}
