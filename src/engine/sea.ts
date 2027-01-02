import { UNITS } from '../data/units';
import type { UnitTypeId } from '../data/units';
import { isAir } from './air';
import { neighbors } from './hex';
import { hasWonder } from './state';
import type { GameMap, GameState, Tile, Unit } from './state';

/** Bewegungspunkte von Landeinheiten auf dem Wasser, mit „Navigation“ einer mehr. */
const SEA_MOVES = 3;
/** Landeinheiten kämpfen auf dem Wasser und beim Angriff vom Wasser aus schwächer. */
export const SEA_PENALTY = 10;

export const isWater = (t: Tile): boolean => t.terrain === 'coast';
export const isShip = (type: UnitTypeId): boolean => !!UNITS[type].ship;
export const canSail = (state: GameState, player: number): boolean => state.players[player]!.techs.includes('seefahrt');

/** Kampfeinheiten zu Land schiffen sich nur neben einem eigenen Schiff ein. Alle anderen fahren allein. */
export const needsEscort = (type: UnitTypeId): boolean => !UNITS[type].civil && !isShip(type) && !isAir(type) && type !== 'scout';

/** Wasserfelder auf und neben eigenen Schiffen. Nur dort können Kampfeinheiten an Bord gehen. */
export function boardingTiles(state: GameState, player: number): Set<number> {
  const out = new Set<number>();
  for (const u of state.units) {
    if (u.owner !== player || !isShip(u.type)) continue;
    for (const i of [u.pos, ...neighbors(state.map, u.pos)]) if (isWater(state.map.tiles[i]!)) out.add(i);
  }
  return out;
}

/** Eigenes Schiff auf demselben Wasserfeld. */
export const shipUnder = (state: GameState, u: Unit): Unit | undefined =>
  isAfloat(state.map, u) ? state.units.find((s) => s.pos === u.pos && s.owner === u.owner && isShip(s.type)) : undefined;

/** Einheiten, die das Schiff mitnimmt: alle auf seinem Wasserfeld, die nicht selbst zu einem Ziel unterwegs sind. */
export const cargoOf = (state: GameState, ship: Unit): Unit[] => (isShip(ship.type) && isWater(state.map.tiles[ship.pos]!)
  ? state.units.filter((u) => u.pos === ship.pos && u.owner === ship.owner && !isShip(u.type) && u.goto === null && !u.auto && !u.task)
  : []);

/** Bringt die Ladung zum neuen Feld des Schiffs. Im Hafen steigt sie aus und wartet auf Befehle. */
export function carry(state: GameState, cargo: Unit[], to: number): number[] {
  const ashore = !isWater(state.map.tiles[to]!);
  for (const u of cargo) {
    u.pos = to;
    u.acted = true;
    if (ashore) Object.assign(u, { moves: 0, resting: false });
  }
  return cargo.map((u) => u.id);
}

/** Landeinheit, die gerade auf dem Wasser ist. */
export const isAfloat = (map: GameMap, u: Unit): boolean => isWater(map.tiles[u.pos]!) && !isShip(u.type);

/** Ein- und Ausschiffen beendet die Bewegung. */
export const crossesShore = (map: GameMap, type: UnitTypeId, from: number, to: number): boolean =>
  !isShip(type) && isWater(map.tiles[from]!) !== isWater(map.tiles[to]!);

/** Volle Bewegungspunkte der Einheit, wenn sie eine Runde auf dem Feld beginnt. */
export function fullMoves(state: GameState, u: Pick<Unit, 'type' | 'owner'>, tile: number): number {
  // Wer als Erster die Welt umrundet hat, segelt schneller.
  if (isShip(u.type)) return UNITS[u.type].moves + (state.circled?.player === u.owner ? 1 : 0) + (hasWonder(state, u.owner, 'lighthouse') ? 1 : 0);
  if (!isWater(state.map.tiles[tile]!)) return UNITS[u.type].moves;
  return SEA_MOVES + (state.players[u.owner]!.techs.includes('navigation') ? 1 : 0);
}

const seaCache = new WeakMap<GameMap, Set<number>>();

/** Offenes Meer: alles Wasser, das mit dem Kartenrand verbunden ist. Binnenseen zählen nicht. */
export function openSea(map: GameMap): Set<number> {
  let sea = seaCache.get(map);
  if (sea) return sea;
  const edge = map.tiles.findIndex(isWater);
  sea = new Set(edge < 0 ? [] : [edge]);
  for (const i of sea) for (const n of neighbors(map, i)) if (isWater(map.tiles[n]!)) sea.add(n);
  seaCache.set(map, sea);
  return sea;
}

/** Liegt das Feld am offenen Meer? */
export function isHarborSite(map: GameMap, tile: number): boolean {
  const sea = openSea(map);
  return neighbors(map, tile).some((n) => sea.has(n));
}
