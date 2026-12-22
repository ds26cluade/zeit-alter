import { TERRAIN } from '../data/terrain';
import { UNITS } from '../data/units';
import { line, withinRange } from './hex';
import type { GameMap, GameState } from './state';

/** Von `from` aus sichtbare Felder. Gebirge ist selbst sichtbar, verdeckt aber, was dahinter liegt. */
export function visibleFrom(map: GameMap, from: number, radius: number): number[] {
  const clear = (to: number, nudge: 1 | -1) =>
    line(map, from, to, nudge)
      .slice(1, -1)
      .every((i) => i < 0 || !TERRAIN[map.tiles[i]!.terrain].blocksSight);
  return withinRange(map, from, radius).filter((to) => clear(to, 1) || clear(to, -1));
}

/** Alle Felder, die ein Spieler gerade sieht. */
export function visibleTiles(state: GameState, player: number): Set<number> {
  const out = new Set<number>();
  for (const u of state.units) {
    if (u.owner !== player) continue;
    for (const i of visibleFrom(state.map, u.pos, UNITS[u.type].sight)) out.add(i);
  }
  return out;
}

/** Deckt die Umgebung auf und liefert die neu entdeckten Felder. */
export function reveal(state: GameState, player: number, from: number, radius: number): number[] {
  const { explored } = state.players[player]!;
  const fresh = visibleFrom(state.map, from, radius).filter((i) => !explored[i]);
  for (const i of fresh) explored[i] = 1;
  return fresh;
}
