import { expect, test } from 'vitest';
import { distance, fromPixel, line, neighbor, neighbors, ringWidth, toPixel, withinRange } from '../src/engine/hex';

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
  expect(fromPixel(g, 0, -500, 32)).toBe(-1);
  // Eine Runde weiter liegt dasselbe Feld.
  const { x, y } = toPixel(g, 40, 32);
  for (const turn of [-2, -1, 1]) expect(fromPixel(g, x + turn * ringWidth(g, 32), y, 32)).toBe(40);
});

test('die Karte ist ein Ring: Entfernung und Umkreis stimmen mit abgezählten Schritten überein', () => {
  expect(neighbors(g, 12 * 4)).toContain(12 * 4 + 11);
  expect(neighbor(g, 5, 4)).toBe(-1);
  for (const from of all) {
    const steps = new Map([[from, 0]]);
    for (const [i, d] of steps) for (const n of neighbors(g, i)) if (!steps.has(n)) steps.set(n, d + 1);
    for (const to of all) expect(distance(g, from, to)).toBe(steps.get(to));
    for (const r of [1, 2, 4, 7]) {
      const area = withinRange(g, from, r);
      expect(new Set(area).size).toBe(area.length);
      expect(area.length).toBe([...steps.values()].filter((d) => d <= r).length);
    }
  }
});

test('Linien sind lückenlos', () => {
  for (const a of [65, 60, 71]) for (const b of all) {
    for (const nudge of [1, -1] as const) {
      const l = line(g, a, b, nudge);
      expect(l[0]).toBe(a);
      expect(l).toHaveLength(distance(g, a, b) + 1);
      expect(l.at(-1)).toBe(b);
      for (let k = 1; k < l.length; k++) {
        if (l[k]! >= 0 && l[k - 1]! >= 0) expect(distance(g, l[k - 1]!, l[k]!)).toBe(1);
      }
    }
  }
});
