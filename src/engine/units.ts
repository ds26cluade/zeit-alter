import { UNITS } from '../data/units';
import type { UnitTypeId } from '../data/units';
import { hangarObstacle, isAir } from './air';
import type { GameEvent } from './events';
import { distance, neighbors } from './hex';
import { findPath, knownCosts } from './path';
import type { PathStep } from './path';
import { logVoyage } from './voyage';
import { cargoOf, carry, crossesShore, fullMoves, isShip, isWater, openSea, shipUnder } from './sea';
import { atWar, hasRoom, moveCost, roundMoves, stepCost } from './state';
import type { GameState, Unit } from './state';
import { reveal, visibleTiles } from './visibility';

export function addUnit(state: GameState, type: UnitTypeId, owner: number, pos: number): Unit {
  const { sight } = UNITS[type];
  const unit: Unit = {
    id: state.nextId++, type, owner, pos, hp: 100, moves: fullMoves(state, { type, owner }, pos),
    goto: null, skipped: false, resting: false, work: null, auto: false,
    xp: 0, promotions: [], dug: 0, acted: false,
  };
  state.units.push(unit);
  reveal(state, owner, pos, sight);
  return unit;
}

/** Freier Platz für eine neue Einheit: das Feld selbst oder ein Nachbar, sonst `null`. Schiffe laufen gleich aus. */
export function freeSpot(state: GameState, type: UnitTypeId, owner: number, tile: number): number | null {
  if (isAir(type)) {
    const city = state.cities.find((c) => c.pos === tile);
    return city && !hangarObstacle(state, city) ? tile : null;
  }
  const taken = (i: number) => state.units.some((u) => u.pos === i && u.owner !== owner) || !hasRoom(state, owner, i, [{ type }]);
  const around = neighbors(state.map, tile);
  if (isShip(type)) return [...around.filter((i) => openSea(state.map).has(i)), tile].find((i) => !taken(i)) ?? null;
  return [tile, ...around].find((i) => moveCost(state.map.tiles[i]!) !== null && !taken(i)) ?? null;
}

/** Feindliche Kampfeinheiten, die das Volk gerade sieht, mit höchstens `range` Feldern Abstand. */
export function hostilesNear(state: GameState, player: number, tile: number, range: number, visible?: Set<number>): Unit[] {
  const near = state.units.filter(
    (u) => u.owner !== player && !UNITS[u.type].civil && !isAir(u.type) && distance(state.map, u.pos, tile) <= range && atWar(state, player, u.owner),
  );
  if (!near.length) return near;
  const seen = visible ?? visibleTiles(state, player);
  return near.filter((u) => seen.has(u.pos));
}

/** Wer vom Schiff aus jetzt an Land gehen kann. */
export const landingParty = (state: GameState, ship: Unit): Unit[] => cargoOf(state, ship).filter((u) => u.moves > 0);

/** Grund, warum die Einheiten an Bord nicht auf das Feld gehen können, oder `null`. */
export function landingObstacle(state: GameState, ship: Unit, tile: number): string | null {
  if (!cargoOf(state, ship).length) return 'Auf diesem Schiff ist niemand.';
  const target = state.map.tiles[tile];
  if (!target || isWater(target) || moveCost(target) === null) return 'Hier kann niemand an Land gehen.';
  if (!state.players[ship.owner]!.explored[tile]) return 'Hier kann niemand an Land gehen.';
  if (!neighbors(state.map, tile).some((i) => isWater(state.map.tiles[i]!))) return 'Dieses Feld liegt nicht am Wasser. Tippe auf ein Feld an der Küste.';
  const route = landingRoute(state, ship, tile);
  if (!route) return 'Dorthin führt kein Seeweg.';
  const berth = route.at(-2)?.tile ?? ship.pos;
  const fits = cargoOf(state, ship).some((u) => hasRoom(state, u.owner, tile, [u]) && knownCosts(state, { ...u, pos: berth })(berth, tile) !== null);
  return fits ? null : 'Dort ist kein Platz, oder das Feld ist gesperrt.';
}

/** Fahrt des Schiffs neben das Feld und als letzter Schritt die Landung, oder `null`, wenn kein Seeweg hinführt. */
export function landingRoute(state: GameState, ship: Unit, tile: number): PathStep[] | null {
  const ready = cargoOf(state, ship).every((u) => u.moves > 0) ? 0 : 1;
  if (distance(state.map, ship.pos, tile) === 1) return [{ tile, turn: ready }];
  const routes = neighbors(state.map, tile).filter((i) => isWater(state.map.tiles[i]!)).flatMap((i) => {
    const path = findPath(state, ship, i);
    return path ? [path] : [];
  });
  const best = routes.sort((a, b) => a.at(-1)!.turn - b.at(-1)!.turn || a.length - b.length || a.at(-1)!.tile - b.at(-1)!.tile)[0];
  return best ? [...best, { tile, turn: Math.max(best.at(-1)!.turn, ready) }] : null;
}

/** Schickt alle nach Plan an Land. Unterwegs Entdecktes ändert daran nichts, die Felder liegen direkt am Schiff. */
export function disembark(state: GameState, plan: Landing[], events: GameEvent[]): void {
  for (const { tile, units } of plan) for (const u of units) {
    u.resting = false;
    u.goto = tile;
    march(state, u, events);
    u.goto = null;
  }
}

/** Feld neben dem Schiff und wer dort an Land geht. */
export interface Landing {
  tile: number;
  units: Unit[];
}

/**
 * Verteilt alle an Bord auf die Landfelder neben dem Schiff, auf möglichst wenige. Ist ein Feld gewünscht, wird es zuerst
 * gefüllt. Unter gleich guten gewinnt die eigene Stadt, dann das Feld mit weniger Feinden daneben, dann Deckung.
 */
export function landingPlan(state: GameState, ship: Unit, wish?: number): Landing[] {
  const { map, cities } = state;
  let left = landingParty(state, ship);
  if (!left.length) return [];
  const spots = neighbors(map, ship.pos).filter((i) => !isWater(map.tiles[i]!) && moveCost(map.tiles[i]!) !== null);
  const visible = spots.length ? visibleTiles(state, ship.owner) : undefined;
  // Je Feld zählt für gleiche Einheiten dieselbe Antwort.
  const free = new Map<string, boolean>();
  const canGo = (u: Unit, tile: number): boolean => {
    const key = `${u.type} ${tile}`;
    if (!free.has(key)) free.set(key, findPath(state, u, tile)?.length === 1);
    return free.get(key)!;
  };
  const worth = new Map(spots.map((i) => [i, (cities.some((c) => c.pos === i && c.owner === ship.owner) ? 50 : 0)
    - 5 * hostilesNear(state, ship.owner, i, 1, visible).length + (map.tiles[i]!.forest || map.tiles[i]!.terrain === 'hill' ? 1 : 0)]));
  const plan: Landing[] = [];
  while (left.length) {
    const options = spots.filter((i) => !plan.some((l) => l.tile === i)).map((tile) => {
      const going: Unit[] = [];
      for (const u of left) if (hasRoom(state, ship.owner, tile, [...going, u]) && canGo(u, tile)) going.push(u);
      return { tile, units: going };
    }).filter((l) => l.units.length);
    const rank = (l: Landing) => (l.tile === wish ? 1e6 : 0) + 100 * l.units.length + worth.get(l.tile)!;
    const best = options.sort((a, b) => rank(b) - rank(a) || a.tile - b.tile)[0];
    if (!best) break;
    plan.push(best);
    left = left.filter((u) => !best.units.includes(u));
  }
  return plan;
}

/**
 * Zieht Feld für Feld Richtung Ziel, bis die Bewegungspunkte verbraucht sind. Nach jedem Schritt
 * wird neu geplant, weil unterwegs entdecktes Gelände den Weg ändern kann. Taucht dabei ein neuer
 * Feind in der Nähe auf, hält die Einheit an und wartet auf eine Entscheidung.
 */
export function march(state: GameState, unit: Unit, events: GameEvent[]): void {
  const stationed = unit.task?.kind === 'station';
  const target = unit.goto;
  advance(state, unit, events);
  if (!stationed || unit.goto !== null) return;
  // Angekommen hilft ein Siedler mit, solange der Auftrag besteht. Andere verschanzen sich, Aufgehaltene fragen nach neuen Befehlen.
  if (unit.type === 'settler' && unit.pos === target) return;
  delete unit.task;
  unit.resting = unit.pos === target;
}

function advance(state: GameState, unit: Unit, events: GameEvent[]): void {
  const known = new Set(hostilesNear(state, unit.owner, unit.pos, 4).map((u) => u.id));
  // Wer eine Landung befiehlt, rechnet mit Feinden an Land. Dann halten nur Feinde auf dem Wasser das Schiff auf.
  const alarming = (u: Unit) => !known.has(u.id) && (unit.task?.kind !== 'land' || isWater(state.map.tiles[u.pos]!));
  while (unit.goto !== null) {
    const path = findPath(state, unit, unit.goto);
    if (!path) {
      unit.goto = null;
      events.push({ type: 'orderBlocked', unitId: unit.id, owner: unit.owner, reason: 'terrain' });
      return;
    }
    if (unit.moves <= 0) return;
    // Nachbarfelder sind immer aufgedeckt, der nächste Schritt ist also sicher betretbar.
    const to = path[0]!.tile;
    const from = unit.pos;
    unit.moves = crossesShore(state.map, unit.type, from, to) ? 0 : Math.max(0, roundMoves(unit.moves - stepCost(state, unit, from, to)!));
    const cargo = carry(state, cargoOf(state, unit), to);
    unit.pos = to;
    unit.acted = true;
    unit.dug = 0;
    const revealed = reveal(state, unit.owner, to, UNITS[unit.type].sight);
    events.push({ type: 'step', unitId: unit.id, owner: unit.owner, from, to, revealed, ...(cargo.length ? { cargo } : {}) });
    logVoyage(state, unit, from, to, events);
    if (to === unit.goto) {
      unit.goto = null;
      // An Bord wartet die Einheit still, bis das Schiff am Ziel ist.
      if (shipUnder(state, unit)) unit.resting = true;
      events.push({ type: 'arrived', unitId: unit.id });
    } else if (hostilesNear(state, unit.owner, to, 3).some(alarming)) {
      unit.goto = null;
      events.push({ type: 'orderBlocked', unitId: unit.id, owner: unit.owner, reason: 'enemy' });
    }
  }
}
