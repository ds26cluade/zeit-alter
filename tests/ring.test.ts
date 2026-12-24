import { expect, test } from 'vitest';
import { distance, neighbors } from '../src/engine/hex';
import { newGame } from '../src/engine/newGame';
import { findPath } from '../src/engine/path';
import { frontRoads } from '../src/engine/roads';
import type { GameState } from '../src/engine/state';
import { addUnit } from '../src/engine/units';
import { visibleFrom } from '../src/engine/visibility';
import { applyCommand } from '../src/engine/commands';
import { must } from './autoplay';

const W = 40;
const at = (x: number, y = 13) => y * W + x;

test('ein Schiff umrundet die Welt und kommt von der anderen Seite zurück', () => {
  for (const world of ['continent', 'islands'] as const) {
    let s = newGame(3, { civ: 'rome', rivals: 0, world });
    s.players[0]!.techs.push('toepferei', 'seefahrt');
    const { id } = addUnit(s, 'galley', 0, at(20, 0));
    const ship = () => s.units.find((u) => u.id === id)!;
    const columns = new Set<number>();
    // Immer nach Osten, das Ziel liegt jeweils ein Viertel der Welt voraus.
    for (const x of [30, 0, 10, 20]) {
      s = must(s, { type: 'moveUnit', unitId: id, target: at(x, 0) });
      columns.add(ship().pos % W);
      for (let k = 0; k < 20 && ship().goto !== null; k++) {
        s = must(s, { type: 'endTurn' });
        columns.add(ship().pos % W);
      }
      expect(ship().pos).toBe(at(x, 0));
    }
    expect([...columns].some((c) => c > 30) && [...columns].some((c) => c < 10)).toBe(true);
    // Unterwegs hat es die Küsten auf der ganzen Runde gesehen.
    const { explored } = s.players[0]!;
    for (let x = 0; x < W; x++) expect(explored[at(x, 0)]).toBe(1);
  }
});

test('Wege führen über die Nahtstelle, wenn es dort kürzer ist', () => {
  const s = newGame(3, { civ: 'rome', rivals: 0 });
  s.players[0]!.techs.push('toepferei', 'seefahrt');
  s.players[0]!.explored.fill(1);
  const ship = addUnit(s, 'galley', 0, at(2, 0));
  const path = findPath(s, ship, at(37, 0))!;
  expect(path).toHaveLength(5);
  let from = ship.pos;
  for (const step of path) {
    expect(neighbors(s.map, from)).toContain(step.tile);
    from = step.tile;
  }
});

test('man sieht über die Nahtstelle hinweg', () => {
  const s = newGame(3);
  s.map.tiles = s.map.tiles.map(() => ({ terrain: 'grass' as const }));
  expect(visibleFrom({ ...s.map }, at(0), 2)).toEqual(expect.arrayContaining([at(39), at(38), at(1), at(2)]));
});

test('Völker auf dem Festland beginnen auch über die Nahtstelle nicht direkt nebeneinander', () => {
  for (let seed = 1; seed < 60; seed++) {
    const s = newGame(seed * 37, { civ: 'rome', rivals: 3 });
    const starts = s.players.map((_, p) => s.units.find((u) => u.owner === p)!.pos);
    starts.forEach((a, k) => starts.slice(k + 1).forEach((b) => expect(distance(s.map, a, b)).toBeGreaterThanOrEqual(7)));
  }
});

test('zu einer Stadt jenseits der Nahtstelle führt keine Straße quer über den Kontinent', () => {
  let s: GameState = newGame(1, { civ: 'rome', rivals: 1 });
  s.units = [];
  s.map.tiles = s.map.tiles.map((_, i) => ({ terrain: i % W === 0 || i % W === W - 1 ? ('coast' as const) : ('grass' as const) }));
  s.players[0]!.techs.push('bergbau', 'strassenbau');
  s.players[0]!.explored.fill(1);
  s = must(s, { type: 'foundCity', unitId: addUnit(s, 'settler', 0, at(3)).id });
  const r = applyCommand(s, 1, { type: 'foundCity', unitId: addUnit(s, 'settler', 1, at(34)).id });
  if (!r.ok) throw new Error(r.reason);
  expect(distance(s.map, at(3), at(34))).toBe(9);
  expect(frontRoads(r.state, 0)).toEqual([]);
});
