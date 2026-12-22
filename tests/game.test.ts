import { expect, test } from 'vitest';
import { suggestBuild } from '../src/ai/advisor';
import { cityYields } from '../src/engine/city';
import { applyCommand } from '../src/engine/commands';
import { newGame } from '../src/engine/newGame';
import { LAST_TURN, moveCost, sharesSlot } from '../src/engine/state';
import type { GameState } from '../src/engine/state';
import { parseSave } from '../src/engine/validate';
import { autoTurn, must } from './autoplay';

function check(s: GameState): void {
  s.units.forEach((u, k) => {
    expect(moveCost(s.map.tiles[u.pos]!)).not.toBeNull();
    for (const o of s.units.slice(k + 1)) expect(o.pos === u.pos && sharesSlot(o.type, u.type)).toBe(false);
  });
  expect(Number.isInteger(s.players[0]!.gold) && s.players[0]!.gold >= 0).toBe(true);
  for (const c of s.cities) {
    expect(c.pop).toBeGreaterThanOrEqual(1);
    expect(new Set(c.buildings).size).toBe(c.buildings.length);
    for (const y of Object.values(cityYields(s, c))) expect(Number.isInteger(y)).toBe(true);
  }
  expect(parseSave(JSON.stringify(s))).toEqual(s);
}

test.concurrent.each([1013, 2026, 3039, 4052, 5065, 6078])('Karte %i lässt sich nach den Vorschlägen durchspielen', async (seed) => {
  let s = newGame(seed);
  while (!s.outcome) {
    s = autoTurn(s);
    if (s.turn % 10 === 0) check(s);
  }
  // Ohne Gegner soll der Wissenschaftssieg weder geschenkt noch unerreichbar sein.
  expect(s.outcome).toMatchObject({ reason: 'science' });
  expect(s.turn).toBeGreaterThan(85);
  expect(s.turn).toBeLessThan(LAST_TURN);
  expect(s.cities.length).toBeGreaterThanOrEqual(5);
}, 30_000);

test('zu Beginn empfiehlt das Spiel nie bloßen Handel', () => {
  for (let seed = 1; seed <= 60; seed++) {
    let s = newGame(seed);
    const settler = s.units.find((u) => u.type === 'settler')!;
    s = must(s, { type: 'foundCity', unitId: settler.id });
    expect(suggestBuild(s, s.cities[0]!)).not.toBe('trade');
  }
});

test('wer nichts tut, erreicht Runde 150 und dann ist Schluss', () => {
  let s = newGame(5);
  while (!s.outcome) s = must(s, { type: 'endTurn' });
  expect(s).toMatchObject({ turn: LAST_TURN, outcome: { reason: 'time' } });
  expect(applyCommand(s, 0, { type: 'endTurn' }).ok).toBe(false);
});

test('Laden mitten im Spiel ändert den Verlauf nicht', () => {
  let a = newGame(77);
  for (let k = 0; k < 30; k++) a = autoTurn(a);
  let b = parseSave(JSON.stringify(a))!;
  for (let k = 0; k < 30; k++) [a, b] = [autoTurn(a), autoTurn(b)];
  expect(b).toEqual(a);
});
