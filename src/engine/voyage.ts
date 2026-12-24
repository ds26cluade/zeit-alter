import type { GameEvent } from './events';
import { colOf, indexAt, neighbor, rowOf } from './hex';
import { knownCosts } from './path';
import type { PathStep } from './path';
import { fullMoves, isShip } from './sea';
import type { GameMap, GameState, Unit } from './state';

/** Lohn für das erste Volk, dessen Schiff die Welt umrundet. Dazu ziehen alle seine Schiffe ein Feld weiter. */
export const VOYAGE_GOLD = 100;

/** Spalten nach Osten zwischen zwei Nachbarfeldern, auch über die Nahtstelle: -1, 0 oder 1. */
function eastward(map: GameMap, from: number, to: number): number {
  const d = colOf(map, to) - colOf(map, from);
  return d > 1 ? d - map.width : d < -1 ? d + map.width : d;
}

/** Zählt mit, wie weit ein Schiff um die Welt gekommen ist. Wer hin- und herfährt, kommt nicht voran. */
export function logVoyage(state: GameState, unit: Unit, from: number, to: number, events: GameEvent[]): void {
  if (!isShip(unit.type) || state.circled) return;
  unit.lap = (unit.lap ?? 0) + eastward(state.map, from, to);
  if (Math.abs(unit.lap) < state.map.width) return;
  state.circled = { player: unit.owner, turn: state.turn };
  state.players[unit.owner]!.gold += VOYAGE_GOLD;
  for (const u of state.units) {
    delete u.lap;
    if (u.task?.kind === 'circle') delete u.task;
    if (u.owner === unit.owner && isShip(u.type) && !u.acted) u.moves++;
  }
  events.push({ type: 'worldCircled', owner: unit.owner, unitId: unit.id });
}

/** Rest der Weltumrundung in die günstigere Richtung, nach dem Wissen des Volkes, oder `null`, wenn kein Weg herumführt. */
export function voyagePath(state: GameState, unit: Unit): PathStep[] | null {
  if (!isShip(unit.type) || state.circled) return null;
  const { width } = state.map;
  const lap = unit.lap ?? 0;
  const cost = knownCosts(state, unit);
  const east = sail(state.map, unit.pos, 1, width - lap, cost);
  const west = sail(state.map, unit.pos, -1, width + lap, cost);
  const tiles = east && (!west || east.length <= west.length) ? east : west;
  const full = fullMoves(state, unit, unit.pos);
  return tiles && tiles.map((tile, k) => ({ tile, turn: k < unit.moves ? 0 : 1 + Math.floor((k - unit.moves) / full) }));
}

/** So viele Spalten darf der Weg zwischendurch zurückführen, etwa um aus einer Bucht herauszukommen. */
const DETOUR = 12;

/** Kürzeste Fahrt, die `goal` Spalten in eine Richtung vorankommt. Gesucht wird auf der abgerollten Karte, dort ist jede Runde ein neuer Ort. */
function sail(map: GameMap, start: number, dir: 1 | -1, goal: number, cost: (from: number, to: number) => number | null): number[] | null {
  const span = DETOUR + goal + 1;
  const home = colOf(map, start);
  const tileOf = (n: number) => indexAt(map, home + dir * ((n % span) - DETOUR), Math.floor(n / span));
  const first = rowOf(map, start) * span + DETOUR;
  const prev = new Map([[first, first]]);
  for (const [n] of prev) {
    const at = (n % span) - DETOUR;
    if (at >= goal) {
      const out: number[] = [];
      for (let k = n; k !== first; k = prev.get(k)!) out.push(tileOf(k));
      return out.reverse();
    }
    const from = tileOf(n);
    for (let d = 0; d < 6; d++) {
      const to = neighbor(map, from, d);
      if (to < 0) continue;
      const column = at + dir * eastward(map, from, to);
      const next = rowOf(map, to) * span + column + DETOUR;
      if (column < -DETOUR || prev.has(next) || cost(from, to) === null) continue;
      prev.set(next, n);
    }
  }
  return null;
}

/** Grund, warum die Einheit nicht zur Weltumrundung aufbrechen kann, oder `null`. */
export function voyageObstacle(state: GameState, unit: Unit): string | null {
  if (!isShip(unit.type)) return 'Die Welt umrunden nur Schiffe.';
  if (state.circled) return 'Die Welt ist schon umrundet.';
  return voyagePath(state, unit) ? null : 'Von hier führt kein Seeweg um die Welt.';
}
