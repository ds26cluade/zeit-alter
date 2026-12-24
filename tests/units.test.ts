import { expect, test } from 'vitest';
import { applyCommand } from '../src/engine/commands';
import { newGame } from '../src/engine/newGame';
import type { GameState } from '../src/engine/state';
import { addUnit } from '../src/engine/units';
import { unitGroups, whereabouts } from '../src/ui/units';

const at = (x: number, y = 13) => y * 40 + x;

function land(): GameState {
  const s = newGame(1, { civ: 'rome', rivals: 1 });
  s.units = [];
  s.map.tiles = s.map.tiles.map(() => ({ terrain: 'grass' as const }));
  const r = applyCommand(s, 0, { type: 'foundCity', unitId: addUnit(s, 'settler', 0, at(8)).id });
  if (!r.ok) throw new Error(r.reason);
  return r.state;
}

test('die Liste zeigt nur eigene Einheiten, zivile zuerst und Arbeiter dahinter', () => {
  const s = land();
  for (const type of ['worker', 'warrior', 'pioneer', 'tank', 'galley', 'bomber', 'scout', 'worker'] as const) addUnit(s, type, 0, at(8));
  addUnit(s, 'pioneer', 1, at(20));
  expect(unitGroups(s, 0).map((g) => [g.heading, g.units.map((u) => u.type)])).toEqual([
    ['Zivil und Erkundung (4)', ['pioneer', 'scout', 'worker', 'worker']],
    ['Kampfeinheiten (2)', ['tank', 'warrior']],
    ['Schiffe (1)', ['galley']],
    ['Flugzeuge (1)', ['bomber']],
  ]);
});

test('der Ort bezieht sich auf die nächste eigene Stadt', () => {
  const s = land();
  expect([at(8), at(9), at(12)].map((pos) => whereabouts(s, addUnit(s, 'pioneer', 0, pos)))).toEqual(['in Rom', '1 Feld von Rom', '4 Felder von Rom']);
  s.cities = [];
  expect(whereabouts(s, s.units[0]!)).toBe('');
});
