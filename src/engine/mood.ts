import { BUILDINGS } from '../data/buildings';
import { needsEscort } from './sea';
import { AGITATION } from './spies';
import { empireBonus, inhabitants } from './state';
import type { City, GameState } from './state';
import { raiderOf } from './trade';

/** Ab hier feiert eine Stadt, wenn sie groß genug ist. */
export const FEAST_MOOD = 3;
export const FEAST_POP = 5;
/** Zu- und Abschlag auf Produktion, Gold und Forschung in Prozent. */
export const FEAST_PERCENT = 10;
export const UNREST_PERCENT = -25;

const BASE = 5;
const PALACE = 3;
/** Nach so vielen Kriegsrunden sinkt die Zufriedenheit um 1, nach doppelt so vielen um 2. */
const WAR_ROUNDS = 15;
const CONQUEST = 3;
/** Alle so viele Runden lässt der Unmut über eine Eroberung um 1 nach. */
const CONQUEST_ROUNDS = 5;

export type MoodReason = 'base' | 'palace' | 'buildings' | 'wonder' | 'garrison' | 'trade' | 'grace' | 'people' | 'war' | 'conquest' | 'agitation';

export const hasGarrison = (state: GameState, city: City): boolean =>
  state.units.some((u) => u.pos === city.pos && u.owner === city.owner && needsEscort(u.type));

const trades = (state: GameState, city: City): boolean =>
  state.routes.some((r) => (r.city === city.id || r.to === city.id) && !raiderOf(state, r));

/** Kriegsmüdigkeit eines Volkes, der längste laufende Krieg zählt. */
function weariness(state: GameState, player: number): number {
  let longest = 0;
  for (const r of state.relations) if (r.war && (r.a === player || r.b === player)) longest = Math.max(longest, state.turn - r.since);
  return Math.min(2, Math.floor(longest / WAR_ROUNDS));
}

/** Alles, was die Zufriedenheit der Stadt gerade bestimmt. Die Summe ist ihr Wert. */
export function moodParts(state: GameState, city: City): [MoodReason, number][] {
  const conquest = city.taken === null ? 0 : Math.max(0, CONQUEST - Math.floor((state.turn - city.taken) / CONQUEST_ROUNDS));
  const parts: [MoodReason, number][] = [
    ['base', BASE],
    ['palace', city.buildings.includes('palace') ? PALACE : 0],
    ['buildings', city.buildings.reduce((n, b) => n + (BUILDINGS[b].mood ?? 0), 0)],
    ['wonder', empireBonus(state, city.owner).mood],
    ['garrison', hasGarrison(state, city) ? 1 : 0],
    ['trade', trades(state, city) ? 1 : 0],
    ['grace', city.grace ?? 0],
    ['people', -inhabitants(state, city)],
    ['war', -weariness(state, city.owner)],
    ['conquest', -conquest],
    ['agitation', state.turn < (city.agitated ?? 0) ? -AGITATION : 0],
  ];
  return parts.filter(([, n]) => n !== 0);
}

export const mood = (state: GameState, city: City): number => moodParts(state, city).reduce((sum, [, n]) => sum + n, 0);

/** Bei 0 ist Schluss mit dem Wachstum. So gerät keine Stadt allein durch ihre Größe in Unruhe. */
export const canGrow = (state: GameState, city: City): boolean => mood(state, city) > 0;

export const moodPercent = (value: number, pop: number): number =>
  value < 0 ? UNREST_PERCENT : value >= FEAST_MOOD && pop >= FEAST_POP ? FEAST_PERCENT : 0;
