import { describe, expect, test } from 'vitest';
import { applyCommand } from '../src/engine/commands';
import type { Command } from '../src/engine/commands';
import { newGame } from '../src/engine/newGame';
import { shoreFor } from '../src/engine/orders';
import { isWater } from '../src/engine/sea';
import type { GameState } from '../src/engine/state';
import { addUnit } from '../src/engine/units';
import { parseSave } from '../src/engine/validate';

const W = 40;
const at = (x: number, y: number) => y * W + x;
/** Eine Insel (Spalten 5 bis 9) mit Rom in der Mitte, sonst nur Meer. Alles ist bekannt, bis auf eine Ecke. */
function island(): GameState {
  let s = newGame(3, { civ: 'rome', rivals: 0, world: 'islands' });
  s.map.tiles = s.map.tiles.map((_, i) => ({ terrain: i % W >= 5 && i % W <= 9 && i >= 8 * W && i < 13 * W ? 'grass' as const : 'coast' as const }));
  s.units = [];
  s.players[0]!.techs.push('toepferei', 'seefahrt', 'bergbau', 'strassenbau');
  s.players[0]!.explored.fill(1);
  const settler = addUnit(s, 'settler', 0, at(7, 10));
  s = run(s, { type: 'foundCity', unitId: settler.id });
  return s;
}
function run(s: GameState, cmd: Command): GameState {
  const r = applyCommand(s, 0, cmd);
  if (!r.ok) throw new Error(r.reason);
  return r.state;
}
const unit = (s: GameState, id: number) => s.units.find((u) => u.id === id)!;

describe('Niemand bleibt auf dem Meer liegen', () => {
  test('nach dem Erkunden kehrt der Pionier in die nächste eigene Stadt zurück', () => {
    for (const type of ['pioneer', 'scout'] as const) {
      let s = island();
      s.players[0]!.explored[at(16, 10)] = 0;
      const { id } = addUnit(s, type, 0, at(12, 10));
      s.players[0]!.explored[at(16, 10)] = 0;
      s = run(s, { type: 'explore', unitId: id });
      let wet = 0;
      for (let k = 0; k < 12 && (unit(s, id).task || unit(s, id).goto !== null); k++) {
        s = run(s, { type: 'endTurn' });
        if (isWater(s.map.tiles[unit(s, id).pos]!)) wet++;
      }
      expect(s.players[0]!.explored[at(16, 10)]).toBe(1);
      expect(wet).toBeGreaterThan(0);
      expect(unit(s, id)).toMatchObject({ pos: at(7, 10), goto: null, resting: false });
    }
  });

  test('auch wer automatisch Straßen baut und nichts mehr findet, fährt zurück', () => {
    let s = island();
    const u = addUnit(s, 'pioneer', 0, at(14, 10));
    // Ein Schiff, das zufällig dort liegt, hält niemanden fest.
    addUnit(s, 'galley', 0, at(14, 10));
    u.auto = true;
    for (let k = 0; k < 8; k++) s = run(s, { type: 'endTurn' });
    expect(unit(s, u.id)).toMatchObject({ pos: at(7, 10), auto: false });
  });

  test('das Ziel ist die eigene Stadt, ohne Stadt das nächste Land, an Land gibt es keins', () => {
    const s = island();
    const u = addUnit(s, 'pioneer', 0, at(12, 10));
    expect(shoreFor(s, u)).toBe(at(7, 10));
    s.cities[0]!.owner = 1;
    expect(shoreFor(s, u)).not.toBe(at(7, 10));
    s.cities = [];
    expect(shoreFor(s, u)! % W).toBe(9);
    expect(shoreFor(s, addUnit(s, 'pioneer', 0, at(8, 10)))).toBeNull();
  });
});

test('eine befohlene Landung übersteht Speichern und Laden', () => {
  let s = newGame(3, { civ: 'rome', rivals: 1, world: 'islands' });
  s.players[0]!.techs.push('toepferei', 'seefahrt');
  s.players[0]!.explored.fill(1);
  const ship = addUnit(s, 'galley', 0, at(20, 0));
  const guest = addUnit(s, 'warrior', 0, at(20, 0));
  const goals = s.map.tiles.flatMap((_, i) => (applyCommand(s, 0, { type: 'land', unitId: ship.id, target: i }).ok ? [i] : []));
  expect(goals.length).toBeGreaterThan(20);
  const goal = goals.find((i) => Math.abs((i % W) - 20) > 12)!;
  s = run(s, { type: 'land', unitId: ship.id, target: goal });
  expect(unit(s, ship.id).task).toEqual({ kind: 'land', tile: goal });
  expect(parseSave(JSON.stringify(s))).toEqual(s);
  for (let k = 0; k < 25 && unit(s, ship.id)?.task; k++) s = run(parseSave(JSON.stringify(s))!, { type: 'endTurn' });
  expect(unit(s, guest.id).pos).toBe(goal);
});
