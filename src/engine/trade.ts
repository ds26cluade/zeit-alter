import { UNITS } from '../data/units';
import type { GameEvent } from './events';
import { isAir } from './air';
import { neighbors } from './hex';
import { canSail, isShip, isWater } from './sea';
import { hasWonder, atWar, cityAt, cityById, moveCost, relation } from './state';
import type { City, GameState, Route, Unit } from './state';

export const ROUTE_COST = 30;
/** Goldertrag je Runde: Grundwert, je angefangene Strecke, Zuschläge für fremde Partner und Geleit. */
const BASE_GOLD = 1;
const STRETCH = 6;
const FOREIGN_GOLD = 2;
export const ESCORT_GOLD = 2;
/** Reichweite in Feldern, mit „Navigation“ mehr. */
const RANGE = 16;
const FAR_RANGE = 24;

export const routeOf = (state: GameState, city: City): Route | undefined => state.routes.find((r) => r.city === city.id);
/** Zuschlag des Großen Basars je eigenem Handelsweg. */
const BAZAAR_GOLD = 2;

const routeOwner = (state: GameState, r: Route): number => cityById(state, r.city)!.owner;

/** Markt oder Hafen erlauben der Stadt einen eigenen Handelsweg. */
export const canTrade = (city: City): boolean => city.buildings.includes('market') || city.buildings.includes('harbor');

export const isSeaRoute = (state: GameState, path: readonly number[]): boolean => path.some((i) => isWater(state.map.tiles[i]!));

/** Eigenes Schiff, das auf dem Seeweg steht und ihn sichert. */
export const escortOf = (state: GameState, r: Route): Unit | undefined => {
  const owner = routeOwner(state, r);
  return state.units.find((u) => u.owner === owner && isShip(u.type) && isWater(state.map.tiles[u.pos]!) && r.path.includes(u.pos));
};

/** Ertrag ohne Geleit für die Stadt, die den Weg eröffnet, und für ihren Partner. */
function baseYield(path: readonly number[], foreign: boolean): { gold: number; partner: number } {
  const gold = BASE_GOLD + Math.floor(path.length / STRETCH) + (foreign ? FOREIGN_GOLD : 0);
  return { gold, partner: Math.floor(gold / 2) };
}

/** Feindliche Kampfeinheit auf dem Weg. Ein Geleitschiff hält sie vom Plündern ab. */
export function raiderOf(state: GameState, r: Route): Unit | undefined {
  if (!state.relations.some((x) => x.war)) return undefined;
  const owner = routeOwner(state, r);
  const raider = state.units.find((u) => u.owner !== owner && !UNITS[u.type].civil && !isAir(u.type) && r.path.includes(u.pos) && atWar(state, owner, u.owner));
  return raider && !escortOf(state, r) ? raider : undefined;
}

function peacefulYield(state: GameState, r: Route): { gold: number; partner: number } {
  const { gold, partner } = baseYield(r.path, cityById(state, r.to)!.owner !== routeOwner(state, r));
  return { gold: gold + (escortOf(state, r) ? ESCORT_GOLD : 0) + (hasWonder(state, routeOwner(state, r), 'bazaar') ? BAZAAR_GOLD : 0), partner };
}

/** Ertrag eines Handelswegs. Wird er geplündert, gehen beide Städte leer aus. */
export const routeYield = (state: GameState, r: Route): { gold: number; partner: number } =>
  raiderOf(state, r) ? { gold: 0, partner: 0 } : peacefulYield(state, r);

/** Gold, das einer Stadt aus eigenen und fremden Handelswegen zufließt. */
export function tradeGold(state: GameState, city: City): number {
  let sum = 0;
  for (const r of state.routes) {
    if (r.city === city.id) sum += routeYield(state, r).gold;
    if (r.to === city.id) sum += routeYield(state, r).partner;
  }
  return sum;
}

export interface RouteOption {
  to: City;
  path: number[];
  gold: number;
  partner: number;
}

/** Mögliche Partnerstädte über bekanntes Gelände, einträglichste zuerst. */
export function routeOptions(state: GameState, city: City): RouteOption[] {
  if (!canTrade(city) || routeOf(state, city)) return [];
  const { owner } = city;
  const { explored, techs } = state.players[owner]!;
  const range = techs.includes('navigation') ? FAR_RANGE : RANGE;
  const sail = canSail(state, owner);
  const prev = new Map<number, number>([[city.pos, -1]]);
  const out: RouteOption[] = [];
  let edge = [city.pos];
  for (let d = 1; d <= range && edge.length; d++) {
    const next: number[] = [];
    for (const i of edge) {
      for (const n of neighbors(state.map, i)) {
        const t = state.map.tiles[n]!;
        if (prev.has(n) || !explored[n] || (isWater(t) ? !sail : moveCost(t) === null)) continue;
        prev.set(n, i);
        const to = cityAt(state, n);
        if (to && isPartner(state, city, to)) {
          const path: number[] = [];
          for (let k = n; k !== city.pos; k = prev.get(k)!) path.unshift(k);
          out.push({ to, path, ...baseYield(path, to.owner !== owner) });
        }
        // Durch fremde Städte führt kein Weg hindurch.
        if (!to || to.owner === owner) next.push(n);
      }
    }
    edge = next;
  }
  return out.sort((a, b) => b.gold - a.gold || a.path.length - b.path.length || a.to.id - b.to.id);
}

function isPartner(state: GameState, city: City, to: City): boolean {
  if (to.owner === city.owner) return !state.routes.some((r) => r.city === to.id && r.to === city.id);
  return !!relation(state, city.owner, to.owner)?.met && !atWar(state, city.owner, to.owner);
}

export function openRoute(state: GameState, city: City, to: number, events: GameEvent[]): string | null {
  if (!canTrade(city)) return 'Dafür braucht die Stadt einen Markt oder einen Hafen.';
  if (routeOf(state, city)) return 'Diese Stadt hat schon einen Handelsweg.';
  const option = routeOptions(state, city).find((o) => o.to.id === to);
  if (!option) return 'Dorthin führt kein Handelsweg.';
  const player = state.players[city.owner]!;
  if (player.gold < ROUTE_COST) return 'Dafür reicht das Gold nicht.';
  player.gold -= ROUTE_COST;
  state.routes.push({ city: city.id, to, path: option.path, raided: false });
  events.push({ type: 'routeOpened', cityId: city.id, to });
  return null;
}

/** Beendet alle Handelswege, für die `ends` gilt. */
export function closeRoutes(state: GameState, ends: (r: Route) => boolean, reason: 'war' | 'captured', events: GameEvent[]): void {
  state.routes = state.routes.filter((r) => {
    if (!ends(r)) return true;
    events.push({ type: 'routeClosed', owner: routeOwner(state, r), cityId: r.city, to: r.to, reason });
    return false;
  });
}

/** Handel zwischen zwei Völkern in beiden Richtungen. */
export const tradesWith = (state: GameState, a: number, b: number) => (r: Route): boolean => {
  const [x, y] = [routeOwner(state, r), cityById(state, r.to)!.owner];
  return (x === a && y === b) || (x === b && y === a);
};

/** Am Rundenende fließt der Ertrag geplünderter Handelswege an die Plünderer. */
export function plunderRoutes(state: GameState, events: GameEvent[]): void {
  for (const r of state.routes) {
    const raider = raiderOf(state, r);
    if (raider) {
      const { gold, partner } = peacefulYield(state, r);
      state.players[raider.owner]!.gold += gold + partner;
      if (!r.raided) events.push({ type: 'routeRaided', owner: routeOwner(state, r), by: raider.owner, cityId: r.city, to: r.to });
    }
    r.raided = !!raider;
  }
}
