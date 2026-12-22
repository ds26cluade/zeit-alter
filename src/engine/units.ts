import { UNITS } from '../data/units';
import type { UnitTypeId } from '../data/units';
import type { GameEvent } from './events';
import { neighbors } from './hex';
import { findPath } from './path';
import { moveCost, sharesSlot, stepCost } from './state';
import type { GameState, Unit } from './state';
import { reveal } from './visibility';

export function addUnit(state: GameState, type: UnitTypeId, owner: number, pos: number): Unit {
  const { moves, sight } = UNITS[type];
  const unit: Unit = {
    id: state.nextId++, type, owner, pos, hp: 100, moves,
    goto: null, skipped: false, resting: false, work: null, auto: false,
  };
  state.units.push(unit);
  reveal(state, owner, pos, sight);
  return unit;
}

/** Freier Platz für eine neue Einheit: das Feld selbst oder ein Nachbar, sonst `null`. */
export function freeSpot(state: GameState, type: UnitTypeId, tile: number): number | null {
  const taken = (i: number) => state.units.some((u) => u.pos === i && sharesSlot(u.type, type));
  return [tile, ...neighbors(state.map, tile)].find((i) => moveCost(state.map.tiles[i]!) !== null && !taken(i)) ?? null;
}

/**
 * Zieht Feld für Feld Richtung Ziel, bis die Bewegungspunkte verbraucht sind. Nach jedem Schritt
 * wird neu geplant, weil unterwegs entdecktes Gelände den Weg ändern kann.
 */
export function march(state: GameState, unit: Unit, events: GameEvent[]): void {
  while (unit.goto !== null) {
    const path = findPath(state, unit, unit.goto);
    if (!path) {
      unit.goto = null;
      events.push({ type: 'orderBlocked', unitId: unit.id });
      return;
    }
    if (unit.moves <= 0) return;
    // Nachbarfelder sind immer aufgedeckt, der nächste Schritt ist also sicher betretbar.
    const to = path[0]!.tile;
    const from = unit.pos;
    unit.moves = Math.max(0, unit.moves - stepCost(state.map, from, to)!);
    unit.pos = to;
    const revealed = reveal(state, unit.owner, to, UNITS[unit.type].sight);
    events.push({ type: 'step', unitId: unit.id, from, to, revealed });
    if (to === unit.goto) {
      unit.goto = null;
      events.push({ type: 'arrived', unitId: unit.id });
    }
  }
}
