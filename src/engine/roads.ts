import { distance, neighbors } from './hex';
import { cityAt, moveCost, possibleWorks, tileOwner } from './state';
import type { City, GameState, Unit } from './state';

/** Planungskosten eines Feldes: Vorhandene Straßen sind fast umsonst, neue Felder teuer, schweres Gelände etwas teurer. */
const PAVED = 1;
const UNPAVED = 8;

/** Günstigste Straßenführungen ab einem Feld über bekanntes Land, ohne fremdes Gebiet. */
function survey(state: GameState, player: number, from: number): { dist: Int32Array; prev: Int32Array } {
  const { map } = state;
  const { explored } = state.players[player]!;
  const dist = new Int32Array(map.tiles.length).fill(-1);
  const prev = new Int32Array(map.tiles.length).fill(-1);
  const cost = (i: number): number | null => {
    const t = map.tiles[i]!;
    const owner = tileOwner(state, i);
    const terrain = moveCost(t);
    if (!explored[i] || terrain === null || (owner !== null && owner !== player)) return null;
    return t.road ? PAVED : UNPAVED + terrain;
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
export function roadPath(state: GameState, player: number, from: number, to: number): number[] | null {
  const { dist, prev } = survey(state, player, from);
  return dist[to]! < 0 ? null : trace(prev, from, to);
}

/** Felder des Verlaufs, denen noch eine Straße fehlt. */
export const missingRoads = (state: GameState, player: number, path: number[]): number[] =>
  path.filter((i) => possibleWorks(state, player, i).includes('road'));

/** Eigene Städte, die über Straßen mit diesem Feld verbunden sind. */
function linked(state: GameState, from: number): Set<number> {
  const seen = new Set([from]);
  for (const i of seen) for (const n of neighbors(state.map, i)) if (state.map.tiles[n]!.road) seen.add(n);
  return seen;
}

export interface RoadPlan {
  from: number;
  to: number;
  city: City;
}

/** Nächste Straße, die eine eigene Stadt an die Hauptstadt anschließt, die kürzeste zuerst. */
export function nextLink(state: GameState, player: number): RoadPlan | null {
  const cities = state.cities.filter((c) => c.owner === player);
  if (cities.length < 2 || !state.players[player]!.techs.includes('strassenbau')) return null;
  // Auf Inseln hat jede Landmasse ihr eigenes Netz.
  const open = new Set(cities);
  for (const hub of [...cities].sort((a, b) => Number(b.buildings.includes('palace')) - Number(a.buildings.includes('palace')) || a.id - b.id)) {
    if (!open.has(hub)) continue;
    const net = linked(state, hub.pos);
    const { dist } = survey(state, player, hub.pos);
    const reachable = [...open].filter((c) => dist[c.pos]! >= 0);
    for (const c of reachable) open.delete(c);
    const next = reachable.filter((c) => !net.has(c.pos)).sort((a, b) => dist[a.pos]! - dist[b.pos]! || a.id - b.id)[0];
    if (next) return { from: hub.pos, to: next.pos, city: next };
  }
  return null;
}

/** Offene Felder einer Straße, das nächste zur Einheit zuerst. */
export function openSites(state: GameState, unit: Unit, from: number, to: number): number[] | null {
  const path = roadPath(state, unit.owner, from, to);
  return path && missingRoads(state, unit.owner, path)
    .map((tile, k) => ({ tile, k, d: distance(state.map, unit.pos, tile) }))
    .sort((a, b) => a.d - b.d || a.k - b.k).map((x) => x.tile);
}

/** Grund, warum die Einheit dorthin keine Straße bauen kann, oder `null`. */
export function roadObstacle(state: GameState, unit: Unit, to: number): string | null {
  if (unit.type !== 'pioneer') return 'Das können nur Pioniere.';
  const owner = tileOwner(state, to);
  if (owner !== null && owner !== unit.owner) return cityAt(state, to) ? 'Die Straße endet an der Grenze.' : 'In fremdem Gebiet baut niemand Straßen.';
  const sites = openSites(state, unit, unit.pos, to);
  if (!sites) return 'Dorthin führt kein Landweg.';
  return sites.length ? null : 'Dorthin führt schon eine Straße.';
}
