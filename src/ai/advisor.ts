import type { BuildId } from '../data/buildings';
import type { TechId } from '../data/techs';
import { buildOptions, cityUpkeep, cityYields, foundingObstacle, playerIncome } from '../engine/city';
import { distance, neighbors, withinRange } from '../engine/hex';
import { findPath } from '../engine/path';
import { researchOptions } from '../engine/research';
import { knownResource, moveCost, possibleWorks, tileYields } from '../engine/state';
import type { City, GameState, Unit } from '../engine/state';

/**
 * Vorschläge für Bau, Forschung und Stadtplätze. Sie erscheinen als Empfehlung in den Menüs und
 * nutzen nur, was der Spieler selbst sehen kann.
 */
const RESEARCH_ORDER: TechId[] = [
  'toepferei', 'bergbau', 'schrift', 'tierzucht', 'waehrung', 'philosophie', 'bildung', 'mauerwerk',
  'mathematik', 'ingenieurwesen', 'astronomie', 'reiten', 'bronze', 'eisen', 'bogenschiessen', 'mechanik', 'rittertum',
];

export function suggestResearch(state: GameState, player: number): TechId | null {
  const options = researchOptions(state.players[player]!);
  return RESEARCH_ORDER.find((t) => options.includes(t)) ?? null;
}

/** Güte eines Stadtplatzes nach bekanntem Umland. */
function siteValue(state: GameState, player: number, tile: number): number {
  const p = state.players[player]!;
  let sum = 0;
  for (const i of withinRange(state.map, tile, 2)) {
    const t = state.map.tiles[i]!;
    if (!p.explored[i] || (t.city !== undefined && i !== tile)) continue;
    const r = knownResource(p, t);
    const y = tileYields(t, r);
    const near = distance(state.map, tile, i) <= 1 ? 1.4 : 1;
    sum += near * (y.food + 1.1 * y.production + 0.6 * y.gold + (r ? 1.5 : 0));
  }
  return sum;
}

/** Bester bekannter Platz in der Nähe eines Feldes, `null`, wenn keiner lohnt. */
export function suggestSite(state: GameState, player: number, from: number, unit?: Unit): number | null {
  const p = state.players[player]!;
  const first = !state.cities.some((c) => c.owner === player);
  const claimed = state.units.filter((u) => u.type === 'settler' && u.owner === player && u.id !== unit?.id).map((u) => u.goto ?? -1);
  const sites = withinRange(state.map, from, first ? 3 : 9)
    .filter((i) => {
      const t = state.map.tiles[i]!;
      return p.explored[i] && moveCost(t) !== null && !foundingObstacle(state, player, i)
        && !claimed.some((c) => c >= 0 && distance(state.map, c, i) < 4);
    })
    // Die erste Stadt soll nicht lange auf sich warten lassen.
    .map((i) => ({ i, v: siteValue(state, player, i) - distance(state.map, from, i) * (first ? 3 : 0.8) }))
    .filter((s) => first || s.v > 14)
    .sort((a, b) => b.v - a.v || a.i - b.i);
  return sites.find((s) => !unit || s.i === unit.pos || findPath(state, unit, s.i))?.i ?? null;
}

export function suggestBuild(state: GameState, city: City): BuildId {
  const options = buildOptions(state, city);
  const can = (id: BuildId) => options.includes(id);
  const { owner } = city;
  const cities = state.cities.filter((c) => c.owner === owner);
  if (can('observatory') && !cities.some((c) => c.id !== city.id && c.build === 'observatory')) {
    // Nur in einer der stärksten Städte, sonst zieht sich der Bau zu lange hin.
    const output = (c: City) => cityYields(state, { ...c, build: null }).production;
    if (output(city) >= 0.8 * Math.max(...cities.map(output))) return 'observatory';
  }
  const units = state.units.filter((u) => u.owner === owner);
  const planned = (id: BuildId) => cities.filter((c) => c.id !== city.id && c.build === id).length;
  const income = playerIncome(state, owner).gold;

  const settlers = units.filter((u) => u.type === 'settler').length + planned('settler');
  const upkeepGrowth = cityUpkeep(cities.length + settlers + 1) - cityUpkeep(cities.length);
  const affordable = income - upkeepGrowth >= -Math.min(4, state.players[owner]!.gold / 12);
  if (can('settler') && city.pop >= 2 && settlers < 1 + cities.length / 3 && affordable && state.turn < 100
    && suggestSite(state, owner, city.pos) !== null) return 'settler';

  const workers = units.filter((u) => u.type === 'worker').length + planned('worker');
  const jobs = state.map.tiles.filter((t, i) => cities.some((c) => c.id === t.city)
    && possibleWorks(state, owner, i).some((w) => w !== 'road' && w !== 'clear')).length;
  if (workers < cities.length * 0.7 && jobs > 2 * workers) return 'worker';

  const order: BuildId[] = income < 2 ? ['market', 'granary', 'library'] : ['granary', 'library', 'market'];
  const building = [...order, 'temple' as const, 'university' as const, 'workshop' as const].find(can);
  if (building) return building;
  // Noch nichts freigeschaltet: Arbeiter und Späher nützen früh mehr als Handel.
  if (state.turn < 60) {
    if (workers < cities.length) return 'worker';
    if (units.filter((u) => u.type === 'scout').length + planned('scout') < 2) return 'scout';
    if (units.filter((u) => u.type === 'warrior').length + planned('warrior') < cities.length) return 'warrior';
  }
  return 'trade';
}

/** Nächstgelegenes begehbares Feld, von dem aus es Unbekanntes zu entdecken gibt. */
export function suggestScouting(state: GameState, unit: Unit): number | null {
  const { explored } = state.players[unit.owner]!;
  const targets = state.map.tiles
    .map((t, i) => ({ t, i }))
    .filter(({ t, i }) => i !== unit.pos && explored[i] && moveCost(t) !== null && !neighborsKnown(state, explored, i))
    .map(({ i }) => ({ i, d: distance(state.map, unit.pos, i) }))
    .sort((a, b) => a.d - b.d || a.i - b.i);
  return targets.find(({ i }) => findPath(state, unit, i))?.i ?? null;
}

function neighborsKnown(state: GameState, explored: number[], tile: number): boolean {
  return neighbors(state.map, tile).every((n) => explored[n] === 1);
}

