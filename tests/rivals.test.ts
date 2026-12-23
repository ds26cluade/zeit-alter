import { expect, test } from 'vitest';
import { UNITS } from '../src/data/units';
import { applyCommand } from '../src/engine/commands';
import { newGame } from '../src/engine/newGame';
import { playMatch } from './match';

test.each([1, 2, 3])('Partie %i zwischen Computervölkern bleibt regelgerecht und endet', (n) => playMatch(n), 60_000);

test('wer gar nichts tut, verliert gegen die Computervölker', () => {
  let s = newGame(42, { civ: 'rome', rivals: 2 });
  while (!s.outcome) {
    const r = applyCommand(s, 0, { type: 'endTurn' });
    if (!r.ok) throw new Error(r.reason);
    s = r.state;
  }
  expect(s.outcome.player).not.toBe(0);
  expect(s.units.some((u) => u.owner !== 0 && !UNITS[u.type].civil)).toBe(true);
}, 60_000);
