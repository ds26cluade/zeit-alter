import { expect, test } from 'vitest';
import { RESOURCES } from '../src/data/terrain';
import { colOf, neighbors, rowOf } from '../src/engine/hex';
import { regions } from '../src/engine/mapgen';
import { newGame } from '../src/engine/newGame';
import { moveCost } from '../src/engine/state';

const seeds = Array.from({ length: 150 }, (_, i) => i * 7919 + 1);

test('jede Karte ist spielbar', () => {
  for (const seed of seeds) {
    const { map, units } = newGame(seed);
    const land = map.tiles.filter((t) => t.terrain !== 'coast').length;
    expect(land / map.tiles.length).toBeGreaterThanOrEqual(0.45);
    // Auf jeder Landmasse hängt alles Begehbare zusammen, begonnen wird auf der größten.
    const masses = regions(map, (t) => t.terrain !== 'coast');
    const walkable = regions(map, (t) => moveCost(t) !== null);
    for (const m of masses) expect(walkable.filter((r) => m.includes(r[0]!)).length).toBeLessThanOrEqual(1);
    expect(walkable[0]).toContain(units[0]!.pos);
    map.tiles.forEach((t, i) => {
      const edge = colOf(map, i) === 0 || rowOf(map, i) === 0 || colOf(map, i) === map.width - 1 || rowOf(map, i) === map.height - 1;
      if (edge) expect(t.terrain).toBe('coast');
    });
    expect(new Set(map.tiles.map((t) => t.terrain)).size).toBe(7);
    for (const r of Object.keys(RESOURCES)) {
      expect(map.tiles.filter((t) => t.resource === r).length, `${r}, Karte ${seed}`).toBeGreaterThanOrEqual(3);
    }
    expect(units).toHaveLength(3);
    for (const u of units) expect(moveCost(map.tiles[u.pos]!)).not.toBeNull();
    for (const u of units.slice(1)) expect(neighbors(map, units[0]!.pos)).toContain(u.pos);
  }
});

test('gleicher Startwert ergibt dieselbe Partie, anderer eine andere', () => {
  expect(newGame(42)).toEqual(newGame(42));
  expect(newGame(42).map).not.toEqual(newGame(43).map);
});
