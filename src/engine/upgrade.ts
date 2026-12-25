import { UNITS } from '../data/units';
import { TECHS } from '../data/techs';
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

/** Pauschale für alle Einheiten zusammen, je Zeitalter der modernsten neuen Fassung. */
export const FLAT_PRICE = 100;

/** Alle veralteten Einheiten eines Volkes und der Preis, sie auf einmal umzurüsten: die Pauschale oder weniger, wenn es einzeln billiger ist. */
export function upgradeAllOption(state: GameState, player: number): { plans: { unit: Unit; to: UnitTypeId }[]; price: number; single: number } | null {
  let single = 0;
  let era = 1;
  const plans = state.units.filter((u) => u.owner === player).flatMap((unit) => {
    const option = upgradeOption(state, unit);
    if (!option) return [];
    single += option.price;
    era = Math.max(era, TECHS[UNITS[option.to].tech!].era);
    return [{ unit, to: option.to }];
  });
  return plans.length ? { plans, price: Math.min(single, FLAT_PRICE * era), single } : null;
}

/** Rüstet alle veralteten Einheiten auf einmal um, egal wo sie stehen und ob sie schon gehandelt haben. */
export function upgradeAll(state: GameState, owner: number, events: GameEvent[]): string | null {
  const option = upgradeAllOption(state, owner);
  if (!option) return 'Alle Einheiten sind auf dem neuesten Stand.';
  const player = state.players[owner]!;
  if (player.gold < option.price) return 'Dafür reicht das Gold nicht.';
  player.gold -= option.price;
  for (const { unit, to } of option.plans) convert(unit, to, events);
  return null;
}

function convert(unit: Unit, to: UnitTypeId, events: GameEvent[]): void {
  events.push({ type: 'upgraded', unitId: unit.id, owner: unit.owner, from: unit.type, to });
  unit.type = to;
  unit.moves = 0;
}

/** Rüstet die Einheit um. Leben, Erfahrung und Beförderungen bleiben, die Runde ist für sie vorbei. */
export function upgradeUnit(state: GameState, unit: Unit, events: GameEvent[]): string | null {
  const obstacle = upgradeObstacle(state, unit);
  if (obstacle) return obstacle;
  const { to, price } = upgradeOption(state, unit)!;
  const player = state.players[unit.owner]!;
  if (player.gold < price) return 'Dafür reicht das Gold nicht.';
  player.gold -= price;
  convert(unit, to, events);
  return null;
}
