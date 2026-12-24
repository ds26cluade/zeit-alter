import { expect, test } from 'vitest';
import { yearOf } from '../src/data/calendar';
import { LENGTHS } from '../src/data/lengths';
import { yearName } from '../src/ui/format';

test('die Zeitalter liegen in passenden Jahren', () => {
  expect([1, 2, 41, 71, 111, 141, 181, 300].map(yearOf)).toEqual([-4000, -3920, -800, 400, 1400, 1700, 1900, 2019]);
  expect(Object.values(LENGTHS).map((l) => yearOf(l.turns))).toEqual([1745, 1939, 2019]);
});

test('jede Runde liegt später als die vorige, ein Jahr null gibt es nicht', () => {
  for (let turn = 1; turn <= 400; turn++) {
    expect(yearOf(turn + 1)).toBeGreaterThan(yearOf(turn));
    expect(yearOf(turn)).not.toBe(0);
  }
});

test('der Zusatz steht nur, wo er nötig ist', () => {
  expect([1, 60, 61, 62, 94, 95, 254].map(yearName)).toEqual(['4000 v. Chr.', '40 v. Chr.', '1 n. Chr.', '40 n. Chr.', '975 n. Chr.', '1000', '1973']);
});
