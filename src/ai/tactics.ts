import { UNITS } from '../data/units';
import { assignCitizens } from '../engine/city';
import { attackOptions } from '../engine/combat';
import type { Forecast } from '../engine/combat';
import { distance } from '../engine/hex';
import { allied, moveCost, possibleWorks } from '../engine/state';
import type { City, GameState, Unit } from '../engine/state';
import { hostilesNear } from '../engine/units';

/** So nah muss eine fremde Stadt sein, damit sich an dieser Grenze eine Festung lohnt. */
const BORDER_RANGE = 10;
/** Umkreis, in dem eine Festung eine Stadt schützt. */
const SHELTER = 3;
/** Auf so viele Städte kommt höchstens eine Festung. */
const FORT_SHARE = 3;

/** Nächste bekannte Stadt eines Volkes, mit dem kein Bündnis besteht. */
function rivalCity(state: GameState, me: number, tile: number): City | undefined {
  const { explored } = state.players[me]!;
  return state.cities.filter((c) => c.owner !== me && explored[c.pos] && !allied(state, me, c.owner) && distance(state.map, c.pos, tile) <= BORDER_RANGE)
    .sort((a, b) => distance(state.map, a.pos, tile) - distance(state.map, b.pos, tile) || a.id - b.id)[0];
}

/** Festungen im eigenen Gebiet an einer Grenze, von der Gefahr drohen kann. */
export function borderForts(state: GameState, me: number): number[] {
  const own = new Set(state.cities.filter((c) => c.owner === me).map((c) => c.id));
  return state.map.tiles.flatMap((t, i) => (t.fort && t.city !== undefined && own.has(t.city) && rivalCity(state, me, i) ? [i] : []));
}

/** Bestes Feld für eine neue Festung: im eigenen Gebiet, auf der Seite des Nachbarn, möglichst auf einem Hügel. */
export function fortSite(state: GameState, me: number): number | null {
  const own = state.cities.filter((c) => c.owner === me);
  // Mehr Festungen, als Truppen übrig sind, nützen nur dem Feind.
  if (borderForts(state, me).length >= own.length / FORT_SHARE) return null;
  const danger = own[0] ? hostilesNear(state, me, own[0].pos, Infinity) : [];
  const sites: { tile: number; value: number }[] = [];
  for (const city of own) {
    const rival = rivalCity(state, me, city.pos);
    if (!rival) continue;
    const wide = distance(state.map, city.pos, rival.pos);
    const worked = new Set(assignCitizens(state, city).tiles);
    const near = state.map.tiles.flatMap((t, i) => (distance(state.map, i, city.pos) <= SHELTER ? [{ t, i }] : []));
    if (near.some(({ t }) => t.fort)) continue;
    for (const { t, i } of near) {
      const gap = distance(state.map, i, rival.pos);
      if (t.city !== city.id || worked.has(i) || distance(state.map, i, city.pos) < 2 || gap >= wide || moveCost(t) === null) continue;
      if (!possibleWorks(state, me, i).includes('fort') || danger.some((u) => distance(state.map, u.pos, i) <= 3)) continue;
      sites.push({ tile: i, value: wide + gap - (t.terrain === 'hill' || t.forest ? 2 : 0) + (t.resource ? 4 : 0) });
    }
  }
  return sites.sort((a, b) => a.value - b.value || a.tile - b.tile)[0]?.tile ?? null;
}

/** Schaden, den das ganze Heer in dieser Runde noch an jedem Ziel anrichten kann. */
export class Volley {
  private readonly options = new Map<number, Map<number, Forecast>>();

  constructor(state: GameState, units: Unit[], visible: Set<number>) {
    for (const u of units) this.options.set(u.id, attackOptions(state, u, visible));
  }

  /** Anteil der Lebenspunkte, den alle zusammen noch nehmen können. Ab 1 fällt das Ziel, eine Stadt nur mit einem Nahkämpfer. */
  share(state: GameState, tile: number, hp: number, isCity: boolean): number {
    let sum = 0;
    let melee = false;
    for (const [id, options] of this.options) {
      const f = options.get(tile);
      const u = f && state.units.find((x) => x.id === id);
      if (!f || !u) continue;
      sum += f.dealt;
      melee ||= UNITS[u.type].ranged === undefined;
    }
    return melee || !isCity ? sum / hp : Math.min(0.99, sum / hp);
  }

  /** Die Einheit hat angegriffen oder verzichtet. */
  spend(unitId: number): void {
    this.options.delete(unitId);
  }
}
