import { SPEED, WORKS } from '../data/improvements';
import type { WayId } from '../data/improvements';
import { TECHS } from '../data/techs';
import { distance, neighbors, withinRange } from './hex';
import { atWar, cityAt, isUndug, moveCost, possibleWorks, speedAt, tileOwner } from './state';
import type { City, GameState, Unit } from './state';
import { hostilesNear } from './units';
import { pavingTurns } from './worker';

/** Planungskosten eines Feldes: Vorhandene Straßen sind fast umsonst, neue Felder teuer, schweres Gelände etwas teurer. */
const PAVED = 1;
const UNPAVED = 8;
/** Für Abkürzungen zählt vor allem die Länge. */
const PAVED_DIRECT = 7;
/** Beim Ausbau folgt die neue Strecke meist der alten Straße. */
const REBUILD = 7;
/** Ein Tunnel dauert so lange wie fünf Felder Straße. Vorher lohnt sich der Umweg. */
const DIG = 45;

/** Günstigste Strecken der gewünschten Art ab einem Feld über bekanntes Land, ohne fremdes Gebiet. */
function survey(state: GameState, player: number, from: number, way: WayId = 'road', direct = false): { dist: Int32Array; prev: Int32Array } {
  const { map } = state;
  const { explored, techs } = state.players[player]!;
  const digs = techs.includes(WORKS.tunnel.tech);
  const dist = new Int32Array(map.tiles.length).fill(-1);
  const prev = new Int32Array(map.tiles.length).fill(-1);
  const cost = (i: number): number | null => {
    const t = map.tiles[i]!;
    const owner = tileOwner(state, i);
    const terrain = moveCost(t);
    if (!explored[i] || (owner !== null && owner !== player)) return null;
    if (digs && isUndug(t)) return DIG;
    if (terrain === null) return null;
    if (!t.road) return UNPAVED + terrain;
    if (way !== 'road' && speedAt(state, i) < SPEED[way]) return REBUILD;
    return direct ? PAVED_DIRECT : PAVED;
  };
  dist[from] = 0;
  const buckets: number[][] = [[from]];
  for (let d = 0; d < buckets.length; d++) {
    for (const i of buckets[d] ?? []) {
      if (dist[i] !== d) continue;
      for (const n of neighbors(map, i)) {
        const c = cost(n);
        if (c === null || (dist[n]! >= 0 && d + c >= dist[n]!)) continue;
        dist[n] = d + c;
        prev[n] = i;
        (buckets[d + c] ??= []).push(n);
      }
    }
  }
  return { dist, prev };
}

function trace(prev: Int32Array, from: number, to: number): number[] {
  const out = [to];
  for (let i = to; i !== from; ) out.push((i = prev[i]!));
  return out.reverse();
}

/** Verlauf einer Straße samt Anfang und Ende oder `null`, wenn es keinen Landweg gibt. */
export function roadPath(state: GameState, player: number, { from, to, direct, way }: Road): number[] | null {
  const { dist, prev } = survey(state, player, from, way, direct);
  return dist[to]! < 0 ? null : trace(prev, from, to);
}

/** Felder des Verlaufs, denen noch ein Weg dieser Art oder ein Tunnel fehlt. */
export const missingRoads = (state: GameState, player: number, path: number[], way: WayId = 'road'): number[] =>
  path.filter((i) => possibleWorks(state, player, i).some((w) => w === way || w === 'tunnel'));

/** Runden, die der Bau dieser Felder ohne Laufwege dauert. */
export const buildTime = (state: GameState, sites: number[], way: WayId = 'road'): number =>
  sites.reduce((n, i) => n + (isUndug(state.map.tiles[i]!) ? WORKS.tunnel.turns : pavingTurns(way)), 0);

/** Alle Felder, die über Straßen mit diesem verbunden sind, mit der Zahl der Schritte dorthin. */
function roadSteps(state: GameState, from: number): Map<number, number> {
  const seen = new Map([[from, 0]]);
  for (const [i, d] of seen) for (const n of neighbors(state.map, i)) if (state.map.tiles[n]!.road && !seen.has(n)) seen.set(n, d + 1);
  return seen;
}

const linked = (state: GameState, from: number): Set<number> => new Set(roadSteps(state, from).keys());

/** Straße, Eisenbahn oder Autobahn von `from` nach `to`. Mit `direct` führt sie möglichst gerade, statt vorhandene Straßen mitzunutzen. */
export interface Road {
  from: number;
  to: number;
  direct?: true;
  /** Ohne Angabe eine Straße. */
  way?: WayId;
}

/** Vorgeschlagene Strecke: zu einer eigenen Stadt, an die Grenze vor einer fremden, als Abkürzung oder als Ausbau. */
export interface RoadPlan extends Road {
  kind: 'link' | 'front' | 'shortcut' | 'upgrade';
  city: City;
}

/** Bis zu dieser Entfernung lohnt sich eine Straße an die Grenze vor einer fremden Stadt. */
const FRONT_RANGE = 12;
/** So nah muss die Straße der fremden Stadt kommen, sonst liegt zu viel dazwischen. */
const FRONT_REACH = 5;
/** Jedes Feld näher an der fremden Stadt ist so viel Bauaufwand wert. */
const FRONT_PULL = 14;
/** Längste Strecke von der Hauptstadt bis dorthin. Nah sein kann eine Stadt auch jenseits des Meeres. */
const FRONT_LENGTH = 24;
/** Nachbarstädte bekommen eine eigene Straße, wenn der Umweg über das Netz mindestens so viele Felder ausmacht. */
const DETOUR = 4;
const SHORTCUT_RANGE = 8;

const canPave = (state: GameState, player: number, way: WayId = 'road'): boolean => state.players[player]!.techs.includes(WORKS[way].tech);

/** Eigene Städte je Landmasse, die Hauptstadt oder die älteste zuerst. */
function landmasses(state: GameState, player: number, way: WayId = 'road'): { hub: City; cities: City[]; dist: Int32Array; prev: Int32Array }[] {
  const open = new Set(state.cities.filter((c) => c.owner === player)
    .sort((a, b) => Number(b.buildings.includes('palace')) - Number(a.buildings.includes('palace')) || a.id - b.id));
  const out = [];
  for (const hub of open) {
    const { dist, prev } = survey(state, player, hub.pos, way);
    const cities = [...open].filter((c) => dist[c.pos]! >= 0);
    for (const c of cities) open.delete(c);
    out.push({ hub, cities, dist, prev });
  }
  return out;
}

/** Eigene Städte, die noch keine Straße zur Hauptstadt ihrer Landmasse haben, die nächste zuerst. */
export function cityLinks(state: GameState, player: number): RoadPlan[] {
  if (!canPave(state, player) || state.cities.filter((c) => c.owner === player).length < 2) return [];
  return landmasses(state, player).flatMap(({ hub, cities, dist }) => {
    const net = linked(state, hub.pos);
    return cities.filter((c) => !net.has(c.pos)).sort((a, b) => dist[a.pos]! - dist[b.pos]! || a.id - b.id)
      .map((city): RoadPlan => ({ kind: 'link', from: hub.pos, to: city.pos, city }));
  });
}

/** Nächste Straße, die eine eigene Stadt an die Hauptstadt anschließt. */
export const nextLink = (state: GameState, player: number): RoadPlan | null => cityLinks(state, player)[0] ?? null;

/**
 * Straßen für Truppen: vom eigenen Netz bis an die Grenze vor nahen fremden Städten, Kriegsgegner zuerst. Wo Feinde
 * stehen, wird nicht gebaut.
 */
export function frontRoads(state: GameState, player: number, way: WayId = 'road'): RoadPlan[] {
  if (!canPave(state, player, way)) return [];
  const { explored } = state.players[player]!;
  const own = state.cities.filter((c) => c.owner === player);
  const gap = (c: City) => Math.min(...own.map((o) => distance(state.map, o.pos, c.pos)));
  const foreign = state.cities.filter((c) => c.owner !== player && explored[c.pos] && own.length && gap(c) <= FRONT_RANGE);
  if (!foreign.length) return [];
  const danger = hostilesNear(state, player, own[0]!.pos, Infinity);
  const masses = landmasses(state, player, way);
  return foreign
    .sort((a, b) => Number(atWar(state, player, b.owner)) - Number(atWar(state, player, a.owner)) || gap(a) - gap(b) || a.id - b.id)
    .flatMap((city): RoadPlan[] => {
      const spots = masses.flatMap(({ hub, dist, prev }) => withinRange(state.map, city.pos, FRONT_REACH).filter((i) => dist[i]! >= 0)
        .map((to) => ({ hub, prev, to, value: dist[to]! + FRONT_PULL * distance(state.map, to, city.pos) })));
      const best = spots.sort((a, b) => a.value - b.value || a.to - b.to)[0];
      if (!best) return [];
      const path = trace(best.prev, best.hub.pos, best.to);
      if (path.length > FRONT_LENGTH) return [];
      const missing = missingRoads(state, player, path, way);
      if (!missing.length || missing.some((i) => danger.some((u) => distance(state.map, u.pos, i) <= 3))) return [];
      return [{ kind: 'front', from: best.hub.pos, to: best.to, city, ...(way === 'road' ? {} : { way }) }];
    });
}

/** Abkürzungen zwischen nahen eigenen Städten, die bisher nur über einen weiten Umweg verbunden sind, der größte Umweg zuerst. */
export function shortcuts(state: GameState, player: number): RoadPlan[] {
  if (!canPave(state, player)) return [];
  const own = state.cities.filter((c) => c.owner === player);
  return own.flatMap((a, k) => {
    const near = own.slice(k + 1).filter((b) => distance(state.map, a.pos, b.pos) <= SHORTCUT_RANGE);
    if (!near.length) return [];
    const steps = roadSteps(state, a.pos);
    const { dist, prev } = survey(state, player, a.pos, 'road', true);
    return near.flatMap((b) => {
      if (!steps.has(b.pos) || dist[b.pos]! < 0) return [];
      const saved = steps.get(b.pos)! - (trace(prev, a.pos, b.pos).length - 1);
      return saved >= DETOUR ? [{ saved, plan: { kind: 'shortcut', from: a.pos, to: b.pos, direct: true, city: b } satisfies RoadPlan }] : [];
    });
  }).sort((x, y) => y.saved - x.saved || x.plan.from - y.plan.from || x.plan.to - y.plan.to).map((x) => x.plan);
}

/** Ausbau der Strecken von der Hauptstadt zu den anderen Städten ihrer Landmasse, der kürzeste zuerst. */
export function upgrades(state: GameState, player: number, way: 'rail' | 'motorway'): RoadPlan[] {
  if (!canPave(state, player, way)) return [];
  return landmasses(state, player, way).flatMap(({ hub, cities, prev }) => cities.filter((c) => c !== hub)
    .map((city) => ({ city, open: missingRoads(state, player, trace(prev, hub.pos, city.pos), way).length }))
    .filter((x) => x.open).sort((a, b) => a.open - b.open || a.city.id - b.city.id)
    .map(({ city }): RoadPlan => ({ kind: 'upgrade', from: hub.pos, to: city.pos, city, way })));
}

/** Alle sinnvollen Straßen in der Reihenfolge, in der Pioniere sie von selbst bauen. Im Krieg gehen Wege zum Gegner vor. */
export function roadPlans(state: GameState, player: number): RoadPlan[] {
  const fronts = frontRoads(state, player);
  const urgent = fronts.filter((p) => atWar(state, player, p.city.owner));
  return [...urgent, ...cityLinks(state, player), ...fronts.filter((p) => !urgent.includes(p)), ...shortcuts(state, player),
    ...upgrades(state, player, 'rail'), ...frontRoads(state, player, 'rail'), ...upgrades(state, player, 'motorway'), ...frontRoads(state, player, 'motorway')];
}

/** Die nächste Straße, die ein automatischer Pionier baut. Teure Suchen laufen nur, wenn nichts Dringenderes ansteht. */
export function nextRoad(state: GameState, player: number): RoadPlan | null {
  const war = state.relations.some((r) => r.war && (r.a === player || r.b === player));
  const urgent = war ? frontRoads(state, player).find((p) => atWar(state, player, p.city.owner)) : undefined;
  return urgent ?? nextLink(state, player) ?? frontRoads(state, player)[0] ?? shortcuts(state, player)[0]
    ?? upgrades(state, player, 'rail')[0] ?? frontRoads(state, player, 'rail')[0]
    ?? upgrades(state, player, 'motorway')[0] ?? frontRoads(state, player, 'motorway')[0] ?? null;
}

/** Offene Felder einer Straße, das nächste zur Einheit zuerst. */
export function openSites(state: GameState, unit: Unit, road: Road): number[] | null {
  const path = roadPath(state, unit.owner, road);
  return path && missingRoads(state, unit.owner, path, road.way)
    .map((tile, k) => ({ tile, k, d: distance(state.map, unit.pos, tile) }))
    .sort((a, b) => a.d - b.d || a.k - b.k).map((x) => x.tile);
}

/** Grund, warum die Einheit diese Straße nicht bauen kann, oder `null`. */
export function roadObstacle(state: GameState, unit: Unit, road: Road): string | null {
  if (unit.type !== 'pioneer') return 'Das können nur Pioniere.';
  if (!state.map.tiles[road.to] || !state.map.tiles[road.from]) return 'Dorthin führt kein Landweg.';
  const work = WORKS[road.way ?? 'road'];
  if (!canPave(state, unit.owner, road.way)) return `Dafür fehlt noch „${TECHS[work.tech].name}“.`;
  if (isUndug(state.map.tiles[road.to]!) && !state.players[unit.owner]!.techs.includes(WORKS.tunnel.tech)) return `Für Tunnel fehlt noch „${TECHS[WORKS.tunnel.tech].name}“.`;
  const owner = tileOwner(state, road.to);
  if (owner !== null && owner !== unit.owner) return cityAt(state, road.to) ? 'Der Bau endet an der Grenze.' : 'In fremdem Gebiet kannst du nicht bauen.';
  const sites = openSites(state, unit, road);
  if (!sites) return 'Dorthin führt kein Landweg.';
  return sites.length ? null : `Dorthin führt schon eine ${work.name}.`;
}
