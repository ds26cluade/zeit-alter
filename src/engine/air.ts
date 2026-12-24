import { UNITS } from '../data/units';
import type { UnitTypeId } from '../data/units';
import { distance } from './hex';
import type { City, GameState, Unit } from './state';

/** So viele Flugzeuge haben auf einem Flughafen Platz. */
export const HANGAR = 2;
/** Jäger schützen alles, was höchstens so weit von ihrem Flughafen entfernt ist. */
export const PATROL = 4;
/** Angeschlagene Jäger bleiben am Boden. */
const FIT = 50;

export const isAir = (type: UnitTypeId): boolean => UNITS[type].air !== undefined;

export const planesAt = (state: GameState, tile: number): Unit[] => state.units.filter((u) => u.pos === tile && isAir(u.type));

/** Grund, warum in der Stadt kein weiteres Flugzeug Platz hat, oder `null`. */
export function hangarObstacle(state: GameState, city: City): string | null {
  if (!city.buildings.includes('airport')) return 'braucht einen Flughafen';
  return planesAt(state, city.pos).length >= HANGAR ? 'Flughafen ist voll' : null;
}

/** Verlegen geht doppelt so weit wie ein Angriff, weil der Rückflug entfällt. */
export function rebaseObstacle(state: GameState, unit: Unit, city: City | undefined): string | null {
  if (!isAir(unit.type) || city?.owner !== unit.owner || city.pos === unit.pos) return 'Flugzeuge lassen sich nur in eine andere eigene Stadt mit Flughafen verlegen.';
  if (unit.moves <= 0) return 'Dieses Flugzeug war in dieser Runde schon in der Luft.';
  if (!city.buildings.includes('airport')) return `${city.name} hat keinen Flughafen.`;
  // Ein Flugzeug im Bau behält seinen Platz.
  const building = city.build && city.build in UNITS && isAir(city.build as UnitTypeId) ? 1 : 0;
  if (planesAt(state, city.pos).length + building >= HANGAR) return `Der Flughafen von ${city.name} ist voll.`;
  return distance(state.map, unit.pos, city.pos) > 2 * UNITS[unit.type].air! ? `${city.name} ist zu weit entfernt.` : null;
}

export const rebaseOptions = (state: GameState, unit: Unit): City[] => state.cities.filter((c) => !rebaseObstacle(state, unit, c));

/** Jäger, der einen Angriff auf das Feld abfängt. Jeder steigt dafür nur einmal je Runde auf. */
export function interceptorFor(state: GameState, defender: number, tile: number): Unit | null {
  return state.units
    .filter((u) => u.owner === defender && UNITS[u.type].intercepts && !u.flown && u.hp >= FIT && distance(state.map, u.pos, tile) <= PATROL)
    .sort((a, b) => UNITS[b.type].strength - UNITS[a.type].strength || b.hp - a.hp || a.id - b.id)[0] ?? null;
}
