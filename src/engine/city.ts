import { DIFFICULTIES } from '../data/difficulty';
import { BUILDINGS, BUILD_IDS, buildDef, isBuilding, isGoal, isUnit, isWonder } from '../data/buildings';
import type { BuildId, BuildingId } from '../data/buildings';
import type { Yields } from '../data/terrain';
import type { ResourceId } from '../data/terrain';
import { UNITS } from '../data/units';
import { hangarObstacle, isAir } from './air';
import { distance, neighbors, withinRange } from './hex';
import { canGrow, mood, moodPercent } from './mood';
import { isHarborSite, isShip, isWater } from './sea';
import { shaftGold } from './shafts';
import { spiesOf, spyLimit } from './spies';
import { tradeGold } from './trade';
import { cityById, empireBonus, inhabitants, wonderCity, isHuman, playerYields, tileOwner } from './state';
import type { City, Focus, GameState } from './state';

export const CITY_SIGHT = 2;
export const MIN_CITY_DISTANCE = 3;
/** Gelehrte bearbeiten kein Feld und liefern zusätzliche Forschung. */
const SCHOLAR_SCIENCE = 2;
const GOLD_PER_PRODUCTION = 3;

export const growthCost = (pop: number): number => 8 + 6 * (pop - 1);
export const borderCost = (claimed: number): number => 3 + Math.ceil(claimed / 2);
export const workRadius = (pop: number): number => (pop >= 6 ? 3 : 2);

const WEIGHTS: Record<Focus, { food: number; production: number; gold: number; surplus: number }> = {
  balanced: { food: 1.1, production: 1.2, gold: 0.7, surplus: 3 },
  growth: { food: 3, production: 0.8, gold: 0.4, surplus: 3 },
  production: { food: 0.6, production: 3, gold: 0.4, surplus: 0 },
  gold: { food: 0.6, production: 0.7, gold: 3, surplus: 0 },
  science: { food: 1.2, production: 1, gold: 0.7, surplus: 1 },
};

/** Ertrag eines Feldes, wenn diese Stadt es bearbeitet. */
export function yieldsAt(state: GameState, city: City, tile: number): Yields {
  const t = state.map.tiles[tile]!;
  const y = playerYields(state.players[city.owner]!, t);
  return isWater(t) && city.buildings.includes('harbor') ? { ...y, food: y.food + 1 } : y;
}

/** Felder, die die Stadt bearbeiten darf. */
export function workableTiles(state: GameState, city: City): number[] {
  return withinRange(state.map, city.pos, workRadius(inhabitants(state, city))).filter(
    (i) => i !== city.pos && state.map.tiles[i]!.city === city.id,
  );
}

/**
 * Verteilt die Einwohner nach dem Schwerpunkt. Festgelegte Felder haben Vorrang, danach zählt der
 * Ertrag, zuletzt wird gegen Nahrung getauscht, bis die Stadt nicht mehr hungert.
 */
export function assignCitizens(state: GameState, city: City): { tiles: number[]; scholars: number } {
  const pop = inhabitants(state, city);
  // Wächst die Stadt ohnehin nicht, muss sie nur satt werden. Der Rest arbeitet.
  const w = canGrow(state, city) ? WEIGHTS[city.focus] : { ...WEIGHTS[city.focus], food: 0.3, surplus: 0 };
  const available = workableTiles(state, city).map((i) => ({ i, y: yieldsAt(state, city, i) }));
  const value = (y: { food: number; production: number; gold: number }) => y.food * w.food + y.production * w.production + y.gold * w.gold;
  available.sort((a, b) => value(b.y) - value(a.y) || a.i - b.i);
  const fixed = available.filter((a) => city.locked.includes(a.i)).slice(0, pop);
  const free = available.filter((a) => !fixed.includes(a));
  const flatFood = 2 + city.buildings.reduce((n, b) => n + (BUILDINGS[b].flat?.food ?? 0), 0);

  const fill = (slots: number) => {
    const chosen = free.slice(0, slots);
    const spare = free.slice(slots);
    const surplus = () => flatFood + [...fixed, ...chosen].reduce((n, a) => n + a.y.food, 0) - 2 * pop;
    while (surplus() < w.surplus) {
      let best: { out: number; into: number; loss: number } | null = null;
      chosen.forEach((c, out) =>
        spare.forEach((s, into) => {
          const gain = s.y.food - c.y.food;
          if (gain <= 0) return;
          const loss = (value(c.y) - value(s.y)) / gain;
          if (!best || loss < best.loss) best = { out, into, loss };
        }),
      );
      if (!best) break;
      const { out, into } = best as { out: number; into: number };
      [chosen[out], spare[into]] = [spare[into]!, chosen[out]!];
    }
    return { tiles: [...fixed, ...chosen].map((a) => a.i), surplus: surplus() };
  };

  const open = pop - fixed.length;
  let slots = Math.min(open, free.length);
  let result = fill(slots);
  if (city.focus === 'science') {
    // Bis zur Hälfte der Einwohner forscht, solange die Stadt sich ernähren kann.
    while (pop - fixed.length - slots < Math.floor(pop / 2) && slots > 0) {
      const next = fill(slots - 1);
      if (next.surplus < 0) break;
      slots--;
      result = next;
    }
  }
  return { tiles: result.tiles, scholars: pop - result.tiles.length };
}

export interface CityYields {
  food: number;
  /** Nahrung nach Abzug des Verbrauchs. */
  surplus: number;
  production: number;
  gold: number;
  science: number;
}

export function cityYields(state: GameState, city: City): CityYields {
  const pop = inhabitants(state, city);
  const { tiles, scholars } = assignCitizens(state, city);
  const sum = { food: 2, production: 1, gold: 0, science: pop + scholars * SCHOLAR_SCIENCE };
  for (const i of tiles) {
    const y = yieldsAt(state, city, i);
    sum.food += y.food;
    sum.production += y.production;
    sum.gold += y.gold;
  }
  if (city.buildings.includes('library')) sum.science += Math.floor(pop / 2);
  sum.gold += tradeGold(state, city) + shaftGold(state, city);
  const spirit = 100 + moodPercent(mood(state, city), pop);
  const percent = { production: spirit, gold: spirit, science: spirit };
  let upkeep = 0;
  for (const b of city.buildings) {
    const { flat, percent: p, upkeep: running } = BUILDINGS[b];
    upkeep += running ?? 0;
    sum.food += flat?.food ?? 0;
    sum.production += flat?.production ?? 0;
    sum.gold += flat?.gold ?? 0;
    sum.science += flat?.science ?? 0;
    percent.production += p?.production ?? 0;
    percent.gold += p?.gold ?? 0;
    percent.science += p?.science ?? 0;
  }
  const wonders = empireBonus(state, city.owner);
  sum.production += wonders.production;
  sum.gold += wonders.gold;
  sum.science += wonders.science;
  // Der Schwierigkeitsgrad ändert nur die Erträge der Computervölker. Aus einem Ertrag wird dabei nie null.
  const level = isHuman(state, city.owner) ? 100 : DIFFICULTIES[state.difficulty].percent;
  const scale = (n: number, p: number) => {
    const base = Math.floor((n * p) / 100);
    return base && Math.max(1, Math.round((base * level) / 100));
  };
  const production = scale(sum.production, percent.production);
  const trading = city.build === 'trade';
  return {
    food: sum.food,
    surplus: sum.food - 2 * pop,
    production: trading ? 0 : production,
    gold: scale(sum.gold, percent.gold) + (trading ? Math.floor(production / 2) : 0) - upkeep,
    science: scale(sum.science, percent.science),
  };
}

/** Die n-te Stadt kostet n − 1 Gold pro Runde. */
export const cityUpkeep = (cities: number): number => (cities * (cities - 1)) / 2;

export function playerIncome(state: GameState, player: number): { gold: number; science: number } {
  const cities = state.cities.filter((c) => c.owner === player);
  let gold = -cityUpkeep(cities.length);
  let science = 0;
  for (const c of cities) {
    const y = cityYields(state, c);
    gold += y.gold;
    science += y.science;
  }
  // Fehlendes Gold bremst die Forschung, Schulden gibt es nicht.
  const missing = Math.max(0, -(state.players[player]!.gold + gold));
  return { gold, science: Math.max(0, science - missing) };
}

/** Liegt das Vorkommen im Gebiet des Volkes? */
export const ownsResource = (state: GameState, player: number, resource: ResourceId): boolean =>
  state.map.tiles.some((t) => t.resource === resource && cityById(state, t.city)?.owner === player);

/** Grund, warum die Stadt etwas nicht bauen kann, oder `null`. */
export function buildObstacle(state: GameState, city: City, id: BuildId): string | null {
  const player = state.players[city.owner]!;
  const { tech, only } = buildDef(id);
  if (only && !only.includes(state.length)) return 'gibt es in dieser Partie nicht';
  if (tech && !player.techs.includes(tech)) return 'Technologie fehlt';
  if ((id === 'harbor' || id === 'lighthouse' || (isUnit(id) && isShip(id))) && !isHarborSite(state.map, city.pos)) return 'braucht eine Stadt am Meer';
  if (isUnit(id) && isAir(id)) return hangarObstacle(state, city);
  if (id === 'spy') return spiesOf(state, city.owner).length >= spyLimit(state, city.owner) ? 'im nächsten Zeitalter wieder' : null;
  if (isWonder(id)) {
    const site = wonderCity(state, id);
    if (site) return player.explored[site.pos] ? `steht schon in ${site.name}` : 'schon errichtet';
    const other = state.cities.find((c) => c.owner === city.owner && c.id !== city.id && c.build === id);
    return other ? `im Bau in ${other.name}` : null;
  }
  if (isBuilding(id)) return id === 'palace' || city.buildings.includes(id) ? 'schon vorhanden' : null;
  if (isUnit(id)) {
    if (id === 'settler' && city.pop < 2) return 'braucht 2 Einwohner';
    const need = UNITS[id].resource;
    if (need && !ownsResource(state, city.owner, need)) return need === 'iron' ? 'braucht Eisen im eigenen Gebiet' : 'braucht Pferde im eigenen Gebiet';
  }
  return null;
}

export function buildOptions(state: GameState, city: City): BuildId[] {
  return BUILD_IDS.filter((id) => !buildObstacle(state, city, id));
}

/** Kosten eines Auftrags in dieser Stadt. Manche Gebäude werden mit jedem weiteren teurer. Rom baut billiger, was die Hauptstadt schon hat. */
export function buildCost(state: GameState, city: City, id: BuildId): number {
  const rising = isBuilding(id) ? BUILDINGS[id].rising : undefined;
  const cost = buildDef(id).cost + (rising ? rising * state.cities.filter((c) => c.owner === city.owner && c.id !== city.id && c.buildings.includes(id as BuildingId)).length : 0);
  if (state.players[city.owner]!.civ !== 'rome' || !isBuilding(id)) return cost;
  const capital = state.cities.find((c) => c.owner === city.owner && c.buildings.includes('palace'));
  return capital && capital.id !== city.id && capital.buildings.includes(id) ? Math.floor((cost * 2) / 3) : cost;
}

/** Runden bis zur Fertigstellung, `null`, wenn es kein Ende gibt. */
export function turnsToBuild(state: GameState, city: City, id: BuildId): number | null {
  const cost = buildCost(state, city, id);
  if (!Number.isFinite(cost)) return null;
  const { production } = cityYields(state, { ...city, build: id });
  return Math.max(1, Math.ceil((cost - city.production) / production));
}

/** Gold, um den laufenden Auftrag sofort zu bezahlen, `null`, wenn das nicht geht. */
export function buyPrice(state: GameState, city: City): number | null {
  if (!city.build || isGoal(city.build) || isWonder(city.build)) return null;
  const missing = buildCost(state, city, city.build) - city.production;
  return Number.isFinite(missing) && missing > 0 ? missing * GOLD_PER_PRODUCTION : null;
}

/** Runden bis zum nächsten Einwohner, `null` bei Stillstand oder Hunger. */
export function turnsToGrow(state: GameState, city: City): number | null {
  if (!canGrow(state, city)) return null;
  const { surplus } = cityYields(state, city);
  return surplus > 0 ? Math.max(1, Math.ceil((growthCost(inhabitants(state, city)) - city.food) / surplus)) : null;
}

/** Nächstes Feld, um das die Stadtgrenze wächst. */
export function nextClaim(state: GameState, city: City): number | null {
  const { map } = state;
  let best: number | null = null;
  let bestScore = -Infinity;
  for (const i of withinRange(map, city.pos, 3)) {
    if (map.tiles[i]!.city !== undefined) continue;
    if (!neighbors(map, i).some((n) => map.tiles[n]!.city === city.id)) continue;
    const y = yieldsAt(state, city, i);
    const s = -100 * distance(map, city.pos, i) + 2 * y.food + 2 * y.production + y.gold + (map.tiles[i]!.resource ? 6 : 0);
    if (s > bestScore) {
      best = i;
      bestScore = s;
    }
  }
  return best;
}

/** Grund, warum hier keine Stadt entstehen kann, oder `null`. */
export function foundingObstacle(state: GameState, player: number, tile: number): string | null {
  if (isWater(state.map.tiles[tile]!)) return 'Städte brauchen festen Boden.';
  if (state.map.tiles[tile]!.terrain === 'mountain') return 'Im Gebirge ist kein Platz für eine Stadt.';
  if (state.cities.some((c) => distance(state.map, c.pos, tile) < MIN_CITY_DISTANCE)) return 'Zu nah an einer anderen Stadt.';
  const owner = tileOwner(state, tile);
  return owner !== null && owner !== player ? 'Das Gebiet gehört einem anderen Volk.' : null;
}
