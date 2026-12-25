import { expect, test } from 'vitest';
import { applyCommand } from '../src/engine/commands';
import type { Command } from '../src/engine/commands';
import { cityYields } from '../src/engine/city';
import { hasOffered, isAlive } from '../src/engine/diplomacy';
import { newGame } from '../src/engine/newGame';
import { parseCommand, parseSetup } from '../src/engine/parse';
import { atWar, isHuman, relation } from '../src/engine/state';
import type { GameState } from '../src/engine/state';
import { restore } from '../src/engine/validate';

/** Zwei Menschen, dazu Computervölker. */
const pair = (rivals = 0): GameState => newGame(4, { civ: 'rome', guest: 'egypt', rivals });
function run(s: GameState, player: number, cmd: Command): GameState {
  const r = applyCommand(s, player, cmd);
  if (!r.ok) throw new Error(r.reason);
  return r.state;
}
const settle = (s: GameState, p: number) => run(s, p, { type: 'foundCity', unitId: s.units.find((u) => u.owner === p && u.type === 'settler')!.id });
function atWarSince(s: GameState, turn: number): GameState {
  Object.assign(relation(s, 0, 1)!, { met: true, war: true, since: turn });
  return s;
}

test('Zwei Menschen beginnen mit ihren gewählten Völkern', () => {
  const s = pair(2);
  expect(s.players.slice(0, 2).map((p) => p.civ)).toEqual(['rome', 'egypt']);
  expect(new Set(s.players.map((p) => p.civ)).size).toBe(4);
  expect(s.humans).toEqual([0, 1]);
  expect(restore(JSON.parse(JSON.stringify(s)))).toEqual(s);
  expect(newGame(4, { civ: 'rome', rivals: 2 }).humans).toEqual([0]);
});

test('Am Rundenende zieht der Computer nur für seine eigenen Völker', () => {
  const s = run(pair(1), 0, { type: 'endTurn' });
  expect(s.turn).toBe(2);
  expect(s.cities.every((c) => c.owner === 2)).toBe(true);
  expect(s.units.filter((u) => u.owner === 1)).toHaveLength(3);
});

test('Der Schwierigkeitsgrad gilt für keinen der Menschen', () => {
  const s = settle(settle(pair(), 0), 1);
  const city = s.cities.find((c) => c.owner === 1)!;
  city.pop = 12;
  const production = (humans: number[], difficulty: GameState['difficulty']) => cityYields({ ...s, humans, difficulty }, city).production;
  expect(production([0, 1], 'hard')).toBe(production([0, 1], 'easy'));
  expect(production([0], 'hard')).toBeGreaterThan(production([0], 'easy'));
});

test('Frieden zwischen Menschen gilt erst, wenn der andere zustimmt, auch noch in der nächsten Runde', () => {
  let s = atWarSince(settle(settle(pair(), 0), 1), 1);
  s = run(s, 1, { type: 'makePeace', with: 0 });
  s = run(s, 1, { type: 'makePeace', with: 0 });
  expect(s.offers).toEqual([{ by: 1, to: 0, turn: 1 }]);
  expect(atWar(s, 0, 1)).toBe(true);
  s = run(s, 0, { type: 'endTurn' });
  expect(hasOffered(s, 1, 0)).toBe(true);
  const peace = run(s, 0, { type: 'makePeace', with: 1 });
  expect(atWar(peace, 0, 1)).toBe(false);
  expect(peace.offers).toEqual([]);
  expect(run(s, 0, { type: 'endTurn' }).offers).toEqual([]);
});

test('Ist ein Mensch besiegt, spielt der andere weiter', () => {
  const s = settle(settle(pair(1), 0), 2);
  // Volk 1 steht mit einer einzigen, wehrlosen Stadt neben einem Krieger von Volk 2.
  const mine = settle(s, 1);
  const city = mine.cities.find((c) => c.owner === 1)!;
  mine.units = mine.units.filter((u) => u.owner !== 1);
  const taker = mine.units.find((u) => u.owner === 2 && u.type === 'warrior')!;
  Object.assign(relation(mine, 1, 2)!, { met: true, war: true });
  city.hp = 1;
  taker.pos = city.pos + 1;
  mine.map.tiles[taker.pos] = { terrain: 'grass' };
  mine.map.tiles[city.pos] = { terrain: 'grass', city: city.id };
  let next = run(mine, 2, { type: 'attack', unitId: taker.id, target: city.pos });
  if (isAlive(next, 1)) {
    const again = next.units.find((u) => u.id === taker.id)!;
    Object.assign(again, { moves: 1, hp: 100 });
    next = run(next, 2, { type: 'attack', unitId: taker.id, target: city.pos });
  }
  expect(isAlive(next, 1)).toBe(false);
  expect(next.outcome).toBeNull();
  expect(run(next, 0, { type: 'endTurn' }).turn).toBe(2);
  // Erst mit dem letzten Menschen endet die Partie.
  const alone = applyCommand({ ...mine, humans: [1] }, 2, { type: 'attack', unitId: taker.id, target: city.pos });
  expect(alone.ok && (alone.state.outcome?.reason ?? isAlive(alone.state, 1))).toBeTruthy();
});

test('Wer aussteigt, gibt sein Volk an den Computer ab', () => {
  let s = pair();
  s = run(s, 1, { type: 'retire' });
  expect(isHuman(s, 1)).toBe(false);
  s = run(s, 0, { type: 'endTurn' });
  expect(s.cities.some((c) => c.owner === 1)).toBe(true);
  expect(applyCommand(s, 0, { type: 'retire' }).ok).toBe(false);
});

test('Ältere Spielstände behalten Volk 0 als einzigen Menschen und ihre Angebote', () => {
  const s = newGame(9, { civ: 'greece', rivals: 2 });
  const { humans: _h, ...old } = s;
  const now = restore({ ...old, version: 10, offers: [2] })!;
  expect(now).toEqual({ ...s, offers: [{ by: 2, to: 0, turn: 1 }] });
  expect(restore({ ...s, humans: [] })).toBeNull();
  expect(restore({ ...s, humans: [3] })).toBeNull();
});

test('Aus dem Netz kommen nur vollständige, bekannte Befehle', () => {
  expect(parseCommand({ type: 'moveUnit', unitId: 3, target: 12, extra: 1, __proto__: { x: 1 } })).toEqual({ type: 'moveUnit', unitId: 3, target: 12 });
  expect(parseCommand({ type: 'land', unitId: 3 })).toEqual({ type: 'land', unitId: 3 });
  for (const bad of [
    null, 'endTurn', [], {}, { type: 'endTurn' }, { type: 'retire' }, { type: 'revealMap' }, { type: 'toString' }, { type: 'moveUnit' },
    { type: 'moveUnit', unitId: '3', target: 1 }, { type: 'moveUnit', unitId: 3, target: 40 * 26 }, { type: 'moveUnit', unitId: 3, target: -1 }, { type: 'moveUnit', unitId: 1.5, target: 1 },
    { type: 'setBuild', cityId: 1, item: 'constructor' }, { type: 'declareWar', on: 4 }, { type: 'buildRoad', unitId: 1, target: 2, direct: false },
  ]) expect(parseCommand(bad)).toBeNull();
  const setup = { civ: 'rome', rivals: 2, difficulty: 'easy', world: 'islands', length: 'epic' };
  expect(parseSetup(setup)).toEqual(setup);
  expect(parseSetup({ ...setup, rivals: 3 })).toBeNull();
  expect(parseSetup({ ...setup, world: undefined })).toBeNull();
});
