import { FOREST, RESOURCES, TERRAIN } from '../data/terrain';
import type { ResourceId, TerrainId, Yields } from '../data/terrain';
import type { UnitTypeId } from '../data/units';
import type { Grid } from './hex';

export interface Tile {
  terrain: TerrainId;
  forest?: true;
  resource?: ResourceId;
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
  /** Übrige Bewegungspunkte in dieser Runde. */
  moves: number;
  /** Ziel eines Marsches über mehrere Runden. */
  goto: number | null;
  /** In dieser Runde bewusst übersprungen. */
  skipped: boolean;
}

export interface Player {
  name: string;
  techs: string[];
  /** Je Feld 1, sobald es einmal gesehen wurde. */
  explored: number[];
}

/** Vollständiger Spielstand, enthält nur JSON-taugliche Werte. */
export interface GameState {
  version: 1;
  seed: number;
  /** Fortlaufender Zufallszustand für Spielereignisse. */
  rng: number;
  turn: number;
  map: GameMap;
  players: Player[];
  units: Unit[];
  nextUnitId: number;
}

/** Bewegungskosten des Feldes, `null` heißt nicht betretbar. */
export function moveCost(tile: Tile): number | null {
  const base = TERRAIN[tile.terrain].moveCost;
  return base !== null && tile.forest ? Math.max(base, FOREST.moveCost) : base;
}

/** Vorkommen, soweit der Spieler es mit seinen Technologien erkennt. */
export function knownResource(player: Player, tile: Tile): ResourceId | undefined {
  const by = tile.resource && RESOURCES[tile.resource].revealedBy;
  return by && !player.techs.includes(by) ? undefined : tile.resource;
}

export function tileYields(tile: Tile, resource: ResourceId | undefined): Yields {
  const t = TERRAIN[tile.terrain];
  const r = resource ? RESOURCES[resource] : { food: 0, production: 0, gold: 0 };
  return {
    food: t.food + r.food,
    production: t.production + r.production + (tile.forest ? FOREST.production : 0),
    gold: t.gold + r.gold,
  };
}

/** Einheit wartet noch auf eine Entscheidung. */
export function needsOrders(u: Unit): boolean {
  return u.moves > 0 && !u.skipped && u.goto === null;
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
