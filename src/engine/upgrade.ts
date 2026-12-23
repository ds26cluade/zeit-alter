import { UNITS } from '../data/units';
import type { UnitTypeId } from '../data/units';
import { ownsResource } from './city';
import type { GameEvent } from './events';
import { fullMoves, isAfloat } from './sea';
import { tileOwner } from './state';
import type { GameState, Unit } from './state';

/** Alle späteren Fassungen einer Einheit, die nächste zuerst. */
export function successors(type: UnitTypeId): UnitTypeId[] {
  const next = UNITS[type].next;
  return next ? [next, ...successors(next)] : [];
}

/** Modernste Fassung, die das Volk ausrüsten kann, und ihr Preis in Gold. */
export function upgradeOption(state: GameState, unit: Unit): { to: UnitTypeId; price: number } | null {
  const { techs } = state.players[unit.owner]!;
  const to = successors(unit.type).reverse().find((id) => {
    const { tech, resource } = UNITS[id];
    return techs.includes(tech!) && (!resource || ownsResource(state, unit.owner, resource));
  });
  return to ? { to, price: 10 + 2 * (UNITS[to].cost - UNITS[unit.type].cost) } : null;
}

/** Grund, warum die Einheit gerade nicht modernisiert werden kann, vom Gold abgesehen. */
export function upgradeObstacle(state: GameState, unit: Unit): string | null {
  if (!upgradeOption(state, unit)) return 'Für diese Einheit gibt es noch nichts Moderneres.';
  if (tileOwner(state, unit.pos) !== unit.owner || isAfloat(state.map, unit)) return 'Das geht nur im eigenen Gebiet.';
  return unit.moves < fullMoves(state, unit, unit.pos) ? 'Die Einheit hat in dieser Runde schon gehandelt.' : null;
}

/** Rüstet die Einheit um. Leben, Erfahrung und Beförderungen bleiben, die Runde ist für sie vorbei. */
export function upgradeUnit(state: GameState, unit: Unit, events: GameEvent[]): string | null {
  const obstacle = upgradeObstacle(state, unit);
  if (obstacle) return obstacle;
  const { to, price } = upgradeOption(state, unit)!;
  const player = state.players[unit.owner]!;
  if (player.gold < price) return 'Dafür reicht das Gold nicht.';
  player.gold -= price;
  events.push({ type: 'upgraded', unitId: unit.id, owner: unit.owner, from: unit.type, to });
  unit.type = to;
  unit.moves = 0;
  return null;
}
