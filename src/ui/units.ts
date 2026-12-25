import { UNITS } from '../data/units';
import type { UnitTypeId } from '../data/units';
import { isAir } from '../engine/air';
import { distance } from '../engine/hex';
import { isShip } from '../engine/sea';
import { needsOrders, roomFor } from '../engine/state';
import type { GameState, Unit } from '../engine/state';
import { upgradeAllOption } from '../engine/upgrade';
import { show } from './choosers';

const kindOf = (type: UnitTypeId): number => (UNITS[type].civil || type === 'scout' ? 0 : isShip(type) ? 2 : isAir(type) ? 3 : 1);
const HEADINGS = ['Zivil und Erkundung', 'Kampfeinheiten', 'Schiffe', 'Flugzeuge'];
/** Arbeiter sind meist zahlreich und stehen deshalb hinter den Einzelgängern. */
const CIVIL: UnitTypeId[] = ['settler', 'pioneer', 'scout', 'worker'];

/** Eigene Einheiten nach Art geordnet, gleiche stehen beieinander, die modernsten zuerst. */
export function unitGroups(state: GameState, player: number): { heading: string; units: Unit[] }[] {
  const types = Object.keys(UNITS) as UnitTypeId[];
  const rank = (t: UnitTypeId) => (CIVIL.includes(t) ? CIVIL.indexOf(t) : -types.indexOf(t));
  const own = state.units.filter((u) => u.owner === player).sort((a, b) => rank(a.type) - rank(b.type) || a.id - b.id);
  return HEADINGS.map((name, k) => {
    const units = own.filter((u) => kindOf(u.type) === k);
    return { heading: `${name} (${units.length})`, units };
  }).filter((g) => g.units.length);
}

/** Ort einer Einheit, bezogen auf die nächste eigene Stadt. */
export function whereabouts(state: GameState, unit: Unit): string {
  const gap = (pos: number) => distance(state.map, unit.pos, pos);
  const city = state.cities.filter((c) => c.owner === unit.owner).sort((a, b) => gap(a.pos) - gap(b.pos) || a.id - b.id)[0];
  if (!city) return '';
  const n = gap(city.pos);
  return n === 0 ? `in ${city.name}` : `${n === 1 ? '1 Feld' : `${n} Felder`} von ${city.name}`;
}

/** Alle eigenen Einheiten auf einem Feld, zum Umschalten. */
export function showStack(state: GameState, player: number, tile: number, selected: number | null, status: (u: Unit) => string, pick: (u: Unit) => void): void {
  const units = unitGroups(state, player).flatMap((g) => g.units).filter((u) => u.pos === tile && !isAir(u.type));
  show('Einheiten auf diesem Feld', `Platz ist für ${roomFor(state, tile, 'fighter')} Kampfeinheiten, 3 zivile und ein Schiff.`, [{
    options: units.map((u) => ({
      name: UNITS[u.type].name, right: u.hp < 100 ? `${u.hp} Leben` : '', detail: status(u), current: u.id === selected, pick: () => pick(u),
    })),
  }]);
}

/** Liste aller eigenen Einheiten. Die gewählte ist umrandet, ein Tipp springt zu ihr. */
export function showUnits(state: GameState, player: number, selected: number | null, status: (u: Unit) => string, pick: (u: Unit) => void, upgradeAll: () => void): void {
  const all = upgradeAllOption(state, player);
  const groups = unitGroups(state, player);
  show('Einheiten', groups.length ? 'Tippe auf eine Einheit, dann springt die Karte zu ihr.' : 'Du hast zurzeit keine Einheiten.', [...(all ? [{ options: [{
    name: 'Alle modernisieren', right: `${all.price} Gold`, disabled: all.price > state.players[player]!.gold, pick: upgradeAll,
    detail: `${all.plans.length === 1 ? '1 Einheit ist' : `${all.plans.length} Einheiten sind`} veraltet${all.price > state.players[player]!.gold ? `, dafür fehlen noch ${all.price - state.players[player]!.gold} Gold` : ''}`,
  }] }] : []), ...groups.map((g) => ({
    heading: g.heading,
    options: g.units.map((u) => ({
      name: UNITS[u.type].name,
      right: needsOrders(u) ? 'wartet' : u.hp < 100 ? `${u.hp} Leben` : '',
      detail: [whereabouts(state, u), status(u)].filter(Boolean).join(' · '),
      current: u.id === selected,
      pick: () => pick(u),
    })),
  }))]);
}
