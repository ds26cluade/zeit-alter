import { expect, test } from 'vitest';
import { applyCommand } from '../src/engine/commands';
import type { GameEvent } from '../src/engine/commands';
import { neighbors } from '../src/engine/hex';
import { newGame } from '../src/engine/newGame';
import { fullMoves } from '../src/engine/sea';
import type { GameState, Unit } from '../src/engine/state';
import { addUnit } from '../src/engine/units';
import { parseSave } from '../src/engine/validate';
import { VOYAGE_GOLD, voyageObstacle, voyagePath } from '../src/engine/voyage';
import { must } from './autoplay';

const W = 40;
const at = (x: number, y = 0) => y * W + x;
function game(seed = 3, world: 'continent' | 'islands' = 'continent', rivals = 0): GameState {
  const s = newGame(seed, { civ: 'rome', rivals, world });
  s.players[0]!.techs.push('toepferei', 'seefahrt');
  return s;
}
const unit = (s: GameState, id: number): Unit => s.units.find((u) => u.id === id)!;
/** Rundenweise weiter, bis das Schiff keinen Auftrag mehr hat. */
function sail(s: GameState, id: number, events: GameEvent[] = []): GameState {
  for (let k = 0; k < 40 && unit(s, id).task; k++) s = must(s, { type: 'endTurn' }, events);
  return s;
}

test('ein Befehl genügt: Das Schiff umrundet die Welt, auch ins Unbekannte, und bringt Gold und Tempo', () => {
  for (const world of ['continent', 'islands'] as const) for (const seed of [3, 11, 27]) {
    let s = game(seed, world);
    const { id } = addUnit(s, 'galley', 0, at(17));
    const other = addUnit(s, 'galley', 0, at(5));
    const events: GameEvent[] = [];
    s = must(s, { type: 'circle', unitId: id }, events);
    expect(parseSave(JSON.stringify(s))).toEqual(s);
    const { gold } = s.players[0]!;
    s = sail(s, id, events);
    expect(events.filter((e) => e.type === 'worldCircled')).toEqual([{ type: 'worldCircled', owner: 0, unitId: id }]);
    expect(s.circled?.player).toBe(0);
    expect(s.players[0]!.gold).toBeGreaterThanOrEqual(gold + VOYAGE_GOLD);
    // Es war wirklich eine Runde um die Welt: Jede Spalte kommt vor.
    expect(new Set(events.flatMap((e) => (e.type === 'step' && e.unitId === id ? [e.to % W] : []))).size).toBe(W);
    expect(s.units.some((u) => u.lap !== undefined)).toBe(false);
    expect(fullMoves(s, unit(s, other.id), 0)).toBe(5);
    s = must(s, { type: 'endTurn' });
    expect(unit(s, other.id).moves).toBe(5);
    expect(parseSave(JSON.stringify(s))).toEqual(s);
  }
});

test('auch von Hand gesteuert zählt die Runde, hin und her fahren aber nicht', () => {
  let s = game();
  const { id } = addUnit(s, 'galley', 0, at(20));
  const go = (x: number) => {
    s = must(s, { type: 'moveUnit', unitId: id, target: at(x) });
    for (let k = 0; k < 20 && unit(s, id).goto !== null; k++) s = must(s, { type: 'endTurn' });
  };
  for (const x of [30, 20, 10, 20, 30, 20]) go(x);
  expect(unit(s, id).lap).toBe(0);
  for (const x of [10, 0, 30]) go(x);
  expect(unit(s, id).lap).toBe(-30);
  expect(s.circled).toBeUndefined();
  go(20);
  expect(s.circled?.player).toBe(0);
});

test('eine angefangene Runde wird in derselben Richtung zu Ende gefahren', () => {
  const s = game();
  const ship = addUnit(s, 'galley', 0, at(20));
  ship.lap = -25;
  const path = voyagePath(s, ship)!;
  expect(path).toHaveLength(15);
  expect(path.at(-1)!.tile % W).toBe(5);
  let from = ship.pos;
  for (const p of path) {
    expect(neighbors(s.map, from)).toContain(p.tile);
    from = p.tile;
  }
  expect(path.map((p) => p.turn)).toEqual([0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 2, 3, 3, 3]);
});

test('nur Schiffe, nur mit Seeweg und nur einmal je Partie', () => {
  const s = game();
  const ship = addUnit(s, 'galley', 0, at(20));
  const scout = s.units.find((u) => u.type !== 'galley')!;
  expect(applyCommand(s, 0, { type: 'circle', unitId: scout.id }).ok).toBe(false);
  expect(voyageObstacle(s, ship)).toBeNull();
  // Eine Landbrücke von Pol zu Pol sperrt die Runde.
  const shut = structuredClone(s);
  shut.players[0]!.explored.fill(1);
  for (let y = 0; y < 26; y++) shut.map.tiles[at(35, y)] = { terrain: 'grass' };
  expect(voyageObstacle(shut, shut.units.find((u) => u.id === ship.id)!)).toContain('kein Seeweg');
  s.circled = { player: 0, turn: 9 };
  expect(applyCommand(s, 0, { type: 'circle', unitId: ship.id }).ok).toBe(false);
});

test('ist ein anderes Volk schneller, endet der eigene Auftrag ohne Lohn', () => {
  let s = game(3, 'continent', 1);
  const mine = addUnit(s, 'galley', 0, at(20));
  const theirs = addUnit(s, 'galley', 1, at(20, 25));
  s.players[1]!.techs.push('toepferei', 'seefahrt');
  s = must(s, { type: 'circle', unitId: mine.id });
  s.players[1]!.explored.fill(1);
  unit(s, theirs.id).lap = 38;
  const events: GameEvent[] = [];
  s = must(s, { type: 'endTurn' }, events);
  expect(events).toContainEqual({ type: 'worldCircled', owner: 1, unitId: theirs.id });
  expect(unit(s, mine.id).task).toBeUndefined();
  expect(fullMoves(s, mine, mine.pos)).toBe(4);
});

test('Computervölker schicken im Frieden ein einzelnes Schiff los', () => {
  let s = game(3, 'continent', 1);
  s.players[1]!.techs.push('toepferei', 'seefahrt');
  s.players[1]!.explored.fill(1);
  const ships = [at(20, 25), at(24, 25)].map((pos) => addUnit(s, 'galley', 1, pos).id);
  s = must(s, { type: 'endTurn' });
  expect(ships.filter((id) => unit(s, id).task?.kind === 'circle')).toHaveLength(1);
});
