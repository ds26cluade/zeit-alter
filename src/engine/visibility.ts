import { TERRAIN } from '../data/terrain';
import { UNITS } from '../data/units';
import { CITY_SIGHT } from './city';
import { line, withinRange } from './hex';
import type { GameMap, GameState } from './state';

/** Von `from` aus sichtbare Felder. Gebirge ist selbst sichtbar, verdeckt aber, was dahinter liegt. */
export function visibleFrom(map: GameMap, from: number, radius: number): number[] {
  // Gelände ändert sich im Spiel nie, und die Computervölker fragen sehr oft nach denselben Feldern.
  let known = sightCache.get(map);
  if (!known) sightCache.set(map, (known = new Map()));
  const key = from * 8 + radius;
  let tiles = known.get(key);
  if (!tiles) known.set(key, (tiles = lookAround(map, from, radius)));
  return tiles;
}

const sightCache = new WeakMap<GameMap, Map<number, number[]>>();

function lookAround(map: GameMap, from: number, radius: number): number[] {
  const clear = (to: number, nudge: 1 | -1) =>
    line(map, from, to, nudge)
      .slice(1, -1)
      .every((i) => i < 0 || !TERRAIN[map.tiles[i]!.terrain].blocksSight);
  return withinRange(map, from, radius).filter((to) => clear(to, 1) || clear(to, -1));
}

/** Alle Felder, die ein Spieler gerade sieht: rund um Einheiten und Städte sowie das eigene Gebiet. */
export function visibleTiles(state: GameState, player: number): Set<number> {
  const out = new Set<number>();
  for (const u of state.units) {
    if (u.owner !== player) continue;
    for (const i of visibleFrom(state.map, u.pos, UNITS[u.type].sight)) out.add(i);
  }
  const own = new Set<number>();
  for (const c of state.cities) {
    if (c.owner !== player) continue;
    own.add(c.id);
    for (const i of visibleFrom(state.map, c.pos, CITY_SIGHT)) out.add(i);
  }
  for (const s of state.spies) {
    const c = s.owner === player && s.arrived ? state.cities.find((x) => x.id === s.city) : undefined;
    if (c) for (const i of visibleFrom(state.map, c.pos, CITY_SIGHT)) out.add(i);
  }
  state.map.tiles.forEach((t, i) => {
    if (t.city !== undefined && own.has(t.city)) out.add(i);
  });
  return out;
}

/** Merkt Felder als gesehen und liefert die neu entdeckten. */
export function markExplored(state: GameState, player: number, tiles: number[]): number[] {
  const { explored } = state.players[player]!;
  const fresh = tiles.filter((i) => !explored[i]);
  for (const i of fresh) explored[i] = 1;
  return fresh;
}

/** Deckt die Umgebung auf und liefert die neu entdeckten Felder. */
export function reveal(state: GameState, player: number, from: number, radius: number): number[] {
  return markExplored(state, player, visibleFrom(state.map, from, radius));
}
