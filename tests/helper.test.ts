import { describe, expect, test } from 'vitest';
import { assignCitizens, cityYields, growthCost } from '../src/engine/city';
import { applyCommand } from '../src/engine/commands';
import type { GameEvent } from '../src/engine/commands';
import { mood } from '../src/engine/mood';
import { newGame } from '../src/engine/newGame';
import { settlersFor } from '../src/engine/orders';
import { helpersOf, inhabitants, needsOrders, score } from '../src/engine/state';
import type { GameState, Unit } from '../src/engine/state';
import { addUnit } from '../src/engine/units';
import { parseSave } from '../src/engine/validate';
import { must } from './autoplay';

const at = (x: number, y = 13) => y * 40 + x;
/** Grasland mit zwei eigenen Städten und einem fernen Volk. */
function land(): GameState {
  let s = newGame(1, { civ: 'rome', rivals: 1 });
  s.units = [];
  s.map.tiles = s.map.tiles.map(() => ({ terrain: 'grass' as const }));
  s.players[0]!.explored.fill(1);
  for (const [owner, pos] of [[0, at(8)], [0, at(16)], [1, at(30)]] as const) {
    const { id } = addUnit(s, 'settler', owner, pos);
    const r = applyCommand(s, owner, { type: 'foundCity', unitId: id });
    if (!r.ok) throw new Error(r.reason);
    s = r.state;
  }
  for (const c of s.cities) c.build = 'walls';
  return s;
}
const unit = (s: GameState, id: number): Unit => s.units.find((u) => u.id === id)!;
const station = (s: GameState, u: Unit, target = at(8)) => must(s, { type: 'station', unitId: u.id, target });

describe('Siedler als Einwohner', () => {
  test('er zählt genau wie ein Einwohner', () => {
    const s = land();
    const u = addUnit(s, 'settler', 0, at(8));
    const n = station(s, u);
    const city = n.cities[0]!;
    expect(city.pop).toBe(1);
    expect(inhabitants(n, city)).toBe(2);
    const grown = land();
    grown.cities[0]!.pop = 2;
    expect(assignCitizens(n, city)).toEqual(assignCitizens(grown, grown.cities[0]!));
    expect(cityYields(n, city)).toEqual(cityYields(grown, grown.cities[0]!));
    expect(mood(n, city)).toBe(mood(grown, grown.cities[0]!));
    expect(score(n, 0).total).toBe(score(grown, 0).total);
    expect(needsOrders(unit(n, u.id))).toBe(false);
    expect(parseSave(JSON.stringify(n))).toEqual(n);
  });

  test('er zieht von selbst hin und hilft über Runden weiter mit', () => {
    const s = land();
    const u = addUnit(s, 'settler', 0, at(12));
    let n = station(s, u);
    expect(inhabitants(n, n.cities[0]!)).toBe(1);
    for (let k = 0; k < 4; k++) n = must(n, { type: 'endTurn' });
    expect(helpersOf(n, n.cities[0]!).map((x) => x.id)).toEqual([u.id]);
    expect(needsOrders(unit(n, u.id))).toBe(false);
    expect(settlersFor(n, n.cities[1]!)).toEqual([]);
  });

  test('er kann jederzeit wieder gehen', () => {
    const s = land();
    const u = addUnit(s, 'settler', 0, at(8));
    const n = station(s, u);
    const free = must(n, { type: 'cancelOrder', unitId: u.id });
    expect(inhabitants(free, free.cities[0]!)).toBe(1);
    expect(needsOrders(unit(free, u.id))).toBe(true);
    const gone = must(n, { type: 'moveUnit', unitId: u.id, target: at(9) });
    expect(helpersOf(gone, gone.cities[0]!)).toEqual([]);
  });

  test('wer nur in der Stadt steht oder schläft, zählt nicht mit', () => {
    const s = land();
    const u = addUnit(s, 'settler', 0, at(8));
    expect(inhabitants(s, s.cities[0]!)).toBe(1);
    const n = must(s, { type: 'restUnit', unitId: u.id });
    expect(inhabitants(n, n.cities[0]!)).toBe(1);
  });

  test('das Wachstum kostet mit ihm so viel wie mit einem Einwohner mehr', () => {
    const s = land();
    const n = station(s, addUnit(s, 'settler', 0, at(8)));
    n.cities[0]!.food = growthCost(1);
    expect(must(n, { type: 'endTurn' }).cities[0]!.pop).toBe(1);
    n.cities[0]!.food = growthCost(2);
    expect(must(n, { type: 'endTurn' }).cities[0]!.pop).toBe(2);
  });

  test('bei Hunger hört er auf, bevor die Stadt Einwohner verliert', () => {
    const s = land();
    s.map.tiles = s.map.tiles.map((t) => ({ ...t, terrain: 'desert' as const }));
    const u = addUnit(s, 'settler', 0, at(8));
    const events: GameEvent[] = [];
    const n = must(station(s, u), { type: 'endTurn' }, events);
    expect(events).toContainEqual({ type: 'cityStarved', cityId: s.cities[0]!.id, unitId: u.id });
    expect(n.cities[0]!.pop).toBe(1);
    expect(needsOrders(unit(n, u.id))).toBe(true);
  });

  test('nur Siedler und nur in eigenen Städten, höchstens drei', () => {
    const s = land();
    const w = addUnit(s, 'worker', 0, at(8));
    expect(applyCommand(s, 0, { type: 'station', unitId: w.id, target: at(8) }).ok).toBe(false);
    s.units = [];
    const u = addUnit(s, 'settler', 0, at(9));
    expect(applyCommand(s, 0, { type: 'station', unitId: u.id, target: at(30) }).ok).toBe(false);
    for (let k = 0; k < 3; k++) addUnit(s, 'settler', 0, at(8));
    expect(applyCommand(s, 0, { type: 'station', unitId: u.id, target: at(8) })).toMatchObject({ ok: false, reason: 'In dieser Stadt ist kein Platz mehr.' });
  });

  test('Computervölker schicken Siedler ohne Bauplatz in eine Stadt', () => {
    const s = land();
    // Ringsum Wasser: kein Platz für eine weitere Stadt.
    s.map.tiles = s.map.tiles.map((t, i) => (Math.abs((i % 40) - 30) <= 1 && Math.abs(Math.floor(i / 40) - 13) <= 1 ? t : { terrain: 'coast' as const, ...(t.city === undefined ? {} : { city: t.city }) }));
    s.players[1]!.explored.fill(1);
    const u = addUnit(s, 'settler', 1, at(30));
    const n = must(s, { type: 'endTurn' });
    expect(unit(n, u.id).task).toEqual({ kind: 'station' });
    expect(inhabitants(n, n.cities[2]!)).toBe(2);
  });
});
