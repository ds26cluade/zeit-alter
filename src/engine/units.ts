import { UNITS } from '../data/units';
import type { UnitTypeId } from '../data/units';
import type { GameEvent } from './events';
import { distance, neighbors } from './hex';
import { findPath } from './path';
import { atWar, moveCost, sharesSlot, stepCost } from './state';
import type { GameState, Unit } from './state';
import { reveal, visibleTiles } from './visibility';

export function addUnit(state: GameState, type: UnitTypeId, owner: number, pos: number): Unit {
  const { moves, sight } = UNITS[type];
  const unit: Unit = {
    id: state.nextId++, type, owner, pos, hp: 100, moves,
    goto: null, skipped: false, resting: false, work: null, auto: false,
    xp: 0, promotions: [], dug: 0, acted: false,
  };
  state.units.push(unit);
  reveal(state, owner, pos, sight);
  return unit;
}

/** Freier Platz für eine neue Einheit: das Feld selbst oder ein Nachbar, sonst `null`. */
export function freeSpot(state: GameState, type: UnitTypeId, owner: number, tile: number): number | null {
  const taken = (i: number) => state.units.some((u) => u.pos === i && (u.owner !== owner || sharesSlot(u.type, type)));
  return [tile, ...neighbors(state.map, tile)].find((i) => moveCost(state.map.tiles[i]!) !== null && !taken(i)) ?? null;
}

/** Feindliche Kampfeinheiten, die das Volk gerade sieht, mit höchstens `range` Feldern Abstand. */
export function hostilesNear(state: GameState, player: number, tile: number, range: number, visible?: Set<number>): Unit[] {
  const near = state.units.filter(
    (u) => u.owner !== player && !UNITS[u.type].civil && distance(state.map, u.pos, tile) <= range && atWar(state, player, u.owner),
  );
  if (!near.length) return near;
  const seen = visible ?? visibleTiles(state, player);
  return near.filter((u) => seen.has(u.pos));
}

/**
 * Zieht Feld für Feld Richtung Ziel, bis die Bewegungspunkte verbraucht sind. Nach jedem Schritt
 * wird neu geplant, weil unterwegs entdecktes Gelände den Weg ändern kann. Taucht dabei ein neuer
 * Feind in der Nähe auf, hält die Einheit an und wartet auf eine Entscheidung.
 */
export function march(state: GameState, unit: Unit, events: GameEvent[]): void {
  const { civ } = state.players[unit.owner]!;
  const known = new Set(hostilesNear(state, unit.owner, unit.pos, 4).map((u) => u.id));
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
    unit.moves = Math.max(0, unit.moves - stepCost(state.map, from, to, civ)!);
    unit.pos = to;
    unit.acted = true;
    unit.dug = 0;
    const revealed = reveal(state, unit.owner, to, UNITS[unit.type].sight);
    events.push({ type: 'step', unitId: unit.id, owner: unit.owner, from, to, revealed });
    if (to === unit.goto) {
      unit.goto = null;
      events.push({ type: 'arrived', unitId: unit.id });
    } else if (hostilesNear(state, unit.owner, to, 3).some((u) => !known.has(u.id))) {
      unit.goto = null;
      events.push({ type: 'orderBlocked', unitId: unit.id, owner: unit.owner, reason: 'enemy' });
    }
  }
}
