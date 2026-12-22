import { expect, test } from 'vitest';
import { distance, fromPixel, line, neighbor, neighbors, toPixel, withinRange } from '../src/engine/hex';

const g = { width: 12, height: 10 };
const all = Array.from({ length: 120 }, (_, i) => i);

test('Nachbarschaft ist gegenseitig und hat Entfernung 1', () => {
  for (const i of all) {
    for (let d = 0; d < 6; d++) {
      const n = neighbor(g, i, d);
      if (n < 0) continue;
      expect(neighbor(g, n, (d + 3) % 6)).toBe(i);
      expect(distance(g, i, n)).toBe(1);
    }
  }
});

test('Umkreise haben die richtige Größe', () => {
  const center = 5 * 12 + 6;
  expect(neighbors(g, center)).toHaveLength(6);
  expect(withinRange(g, center, 2)).toHaveLength(19);
  expect(withinRange(g, center, 3)).toHaveLength(37);
});

test('Bildpunkt und Feld lassen sich ineinander umrechnen', () => {
  for (const i of all) {
    const { x, y } = toPixel(g, i, 32);
    for (const [dx, dy] of [[0, 0], [20, 5], [-20, -5], [0, 26], [5, -24]] as const) {
      expect(fromPixel(g, x + dx, y + dy, 32)).toBe(i);
    }
  }
  expect(fromPixel(g, -500, 0, 32)).toBe(-1);
});

test('Linien sind lückenlos', () => {
  for (const b of all) {
    for (const nudge of [1, -1] as const) {
      const l = line(g, 65, b, nudge);
      expect(l[0]).toBe(65);
      expect(l.at(-1)).toBe(b);
      for (let k = 1; k < l.length; k++) {
        if (l[k]! >= 0 && l[k - 1]! >= 0) expect(distance(g, l[k - 1]!, l[k]!)).toBe(1);
      }
    }
  }
});
