import { UNITS } from '../data/units';
import { findPath } from './path';
import { moveCost } from './state';
import type { GameState, Unit } from './state';
import { reveal } from './visibility';

export type Command =
  | { type: 'moveUnit'; unitId: number; target: number }
  | { type: 'skipUnit'; unitId: number }
  | { type: 'cancelOrder'; unitId: number }
  | { type: 'endTurn' };

export type GameEvent =
  /** Ein Schritt auf ein Nachbarfeld samt den dabei entdeckten Feldern. */
  | { type: 'step'; unitId: number; from: number; to: number; revealed: number[] }
  | { type: 'arrived'; unitId: number }
  | { type: 'orderBlocked'; unitId: number }
  | { type: 'turnStarted'; turn: number };

export type CommandResult =
  | { ok: true; state: GameState; events: GameEvent[] }
  | { ok: false; reason: string };

/**
 * Einziger Weg, einen Spielstand zu verändern. Der übergebene Stand bleibt unberührt,
 * dadurch kann die Oberfläche Züge zurücknehmen, indem sie den alten Stand behält.
 */
export function applyCommand(prev: GameState, player: number, cmd: Command): CommandResult {
  const state = structuredClone(prev);
  const events: GameEvent[] = [];

  if (cmd.type === 'endTurn') {
    startNextTurn(state, events);
    return { ok: true, state, events };
  }

  const unit = state.units.find((u) => u.id === cmd.unitId);
  if (!unit || unit.owner !== player) return { ok: false, reason: 'Diese Einheit gehört dir nicht.' };

  switch (cmd.type) {
    case 'moveUnit':
      if (!state.map.tiles[cmd.target] || !findPath(state, unit, cmd.target)) {
        return { ok: false, reason: 'Dorthin führt kein Weg.' };
      }
      unit.goto = cmd.target;
      unit.skipped = false;
      march(state, unit, events);
      break;
    case 'skipUnit':
      unit.skipped = true;
      break;
    case 'cancelOrder':
      unit.goto = null;
      break;
  }
  return { ok: true, state, events };
}

function startNextTurn(state: GameState, events: GameEvent[]): void {
  state.turn++;
  for (const u of state.units) {
    u.moves = UNITS[u.type].moves;
    u.skipped = false;
  }
  events.push({ type: 'turnStarted', turn: state.turn });
  for (const u of state.units) if (u.goto !== null) march(state, u, events);
}

/**
 * Zieht Feld für Feld Richtung Ziel, bis die Bewegungspunkte verbraucht sind. Nach jedem Schritt
 * wird neu geplant, weil unterwegs entdecktes Gelände den Weg ändern kann.
 */
function march(state: GameState, unit: Unit, events: GameEvent[]): void {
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
    unit.moves = Math.max(0, unit.moves - moveCost(state.map.tiles[to]!)!);
    unit.pos = to;
    const revealed = reveal(state, unit.owner, to, UNITS[unit.type].sight);
    events.push({ type: 'step', unitId: unit.id, from, to, revealed });
    if (to === unit.goto) {
      unit.goto = null;
      events.push({ type: 'arrived', unitId: unit.id });
    }
  }
}
