import { describe, expect, test } from 'vitest';
import { cityYields, playerIncome } from '../src/engine/city';
import { applyCommand } from '../src/engine/commands';
import type { GameEvent } from '../src/engine/commands';
import { newGame } from '../src/engine/newGame';
import { shaftSites } from '../src/engine/orders';
import { isShaft, shaftCities, shaftGold } from '../src/engine/shafts';
import { moveCost, needsOrders, possibleWorks } from '../src/engine/state';
import type { GameState, Tile, Unit } from '../src/engine/state';
import { addUnit } from '../src/engine/units';
import { parseSave } from '../src/engine/validate';
import { must } from './autoplay';

const at = (x: number, y = 13) => y * 40 + x;
const ROM = at(8);
const OSTIA = at(12);
const BERG = at(10);
/** Grasland mit zwei eigenen Städten und einem Berg dazwischen, das fremde Volk ist fern. */
function land(): GameState {
  let s = newGame(1, { civ: 'rome', rivals: 1 });
  s.units = [];
  s.map.tiles = s.map.tiles.map((): Tile => ({ terrain: 'grass' }));
  s.players[0]!.explored.fill(1);
  for (const [owner, pos] of [[0, ROM], [0, OSTIA], [1, at(30)]] as const) {
    const { id } = addUnit(s, 'settler', owner, pos);
    const r = applyCommand(s, owner, { type: 'foundCity', unitId: id });
    if (!r.ok) throw new Error(r.reason);
    s = r.state;
  }
  for (const c of s.cities) c.build = 'walls';
  for (const p of s.players) p.techs.push('bergbau', 'strassenbau', 'mauerwerk', 'schrift', 'mathematik', 'ingenieurwesen');
  s.map.tiles[BERG] = { terrain: 'mountain', city: s.cities[0]!.id };
  return s;
}
const unit = (s: GameState, id: number): Unit => s.units.find((u) => u.id === id)!;
const dig = (s: GameState, u: Unit, target = BERG) => applyCommand(s, 0, { type: 'dig', unitId: u.id, target });
function rounds(s: GameState, n: number, events: GameEvent[] = []): GameState {
  for (let k = 0; k < n; k++) s = must(s, { type: 'endTurn' }, events);
  return s;
}

describe('Bergmine', () => {
  test('ein Pionier baut sie vom Nachbarfeld aus, beide nahen Städte verdienen daran', () => {
    const s = land();
    const p = addUnit(s, 'pioneer', 0, at(9));
    let n = must(s, { type: 'dig', unitId: p.id, target: BERG });
    expect(unit(n, p.id)).toMatchObject({ pos: at(9), work: { kind: 'shaft', left: 8, tile: BERG } });
    expect(parseSave(JSON.stringify(n))).toEqual(n);
    const events: GameEvent[] = [];
    n = rounds(n, 7, events);
    expect(isShaft(n.map.tiles[BERG]!)).toBe(false);
    n = rounds(n, 1, events);
    expect(isShaft(n.map.tiles[BERG]!)).toBe(true);
    expect(events).toContainEqual({ type: 'workDone', unitId: p.id, kind: 'shaft', tile: BERG });
    expect(needsOrders(unit(n, p.id))).toBe(true);
    expect(parseSave(JSON.stringify(n))).toEqual(n);
    const before = structuredClone(n);
    delete before.map.tiles[BERG]!.improvement;
    for (const k of [0, 1]) expect(cityYields(n, n.cities[k]!).gold).toBe(cityYields(before, before.cities[k]!).gold + 2);
    expect(playerIncome(n, 0).gold).toBe(playerIncome(before, 0).gold + 4);
    expect(cityYields(n, n.cities[0]!).production).toBe(cityYields(before, before.cities[0]!).production);
  });

  test('er geht selbst hin, und der Berg bleibt ohne Tunnel unpassierbar', () => {
    const s = land();
    const p = addUnit(s, 'pioneer', 0, at(3));
    const n = rounds(must(s, { type: 'dig', unitId: p.id, target: BERG }), 10);
    expect(isShaft(n.map.tiles[BERG]!)).toBe(true);
    expect(moveCost(n.map.tiles[BERG]!)).toBeNull();
    expect(unit(n, p.id).task).toBeUndefined();
  });

  test('Tunnel und Bergmine passen in denselben Berg, in jeder Reihenfolge', () => {
    for (const first of ['tunnel', 'shaft'] as const) {
      const s = land();
      Object.assign(s.map.tiles[BERG]!, first === 'tunnel' ? { tunnel: true, road: true } : { improvement: 'mine' });
      expect(possibleWorks(s, 0, BERG)).toContain(first === 'tunnel' ? 'shaft' : 'tunnel');
      expect(possibleWorks(s, 0, BERG)).not.toContain(first);
    }
    const s = land();
    Object.assign(s.map.tiles[BERG]!, { tunnel: true, road: true });
    const n = rounds(must(s, { type: 'dig', unitId: addUnit(s, 'pioneer', 0, BERG).id, target: BERG }), 8);
    expect(n.map.tiles[BERG]).toMatchObject({ tunnel: true, road: true, improvement: 'mine' });
  });

  test('nur Pioniere, nur im eigenen Gebiet und erst mit Ingenieurwesen', () => {
    const s = land();
    expect(dig(s, addUnit(s, 'worker', 0, at(9)))).toMatchObject({ ok: false, reason: 'Das können nur Pioniere.' });
    const p = addUnit(s, 'pioneer', 0, at(9));
    expect(dig(s, p, at(9))).toMatchObject({ ok: false, reason: 'Bergminen gibt es nur im Gebirge.' });
    s.map.tiles[at(20)] = { terrain: 'mountain' };
    expect(dig(s, p, at(20))).toMatchObject({ ok: false, reason: 'Das geht nur in deinem Gebiet.' });
    s.players[0]!.techs = s.players[0]!.techs.filter((t) => t !== 'ingenieurwesen');
    expect(dig(s, p)).toMatchObject({ ok: false, reason: 'Dafür fehlt noch „Ingenieurwesen“.' });
    expect(shaftSites(s, p)).toEqual([]);
  });

  test('der Vorschlag nennt den einträglichsten Berg zuerst und keinen doppelt', () => {
    const s = land();
    s.map.tiles[at(7)] = { terrain: 'mountain', city: s.cities[0]!.id };
    const [a, b] = [addUnit(s, 'pioneer', 0, at(7, 12)), addUnit(s, 'pioneer', 0, at(7, 12))];
    expect(shaftSites(s, a).map((x) => [x.tile, x.cities.length])).toEqual([[BERG, 2], [at(7), 1]]);
    const n = must(s, { type: 'dig', unitId: a.id, target: BERG });
    expect(shaftSites(n, unit(n, b.id)).map((x) => x.tile)).toEqual([at(7)]);
    expect(dig(n, unit(n, b.id))).toMatchObject({ ok: false, reason: 'Dort baut schon ein anderer Pionier.' });
  });

  test('mit der Stadt wechselt auch die Mine den Besitzer', () => {
    const s = land();
    s.map.tiles[BERG]!.improvement = 'mine';
    expect(shaftCities(s, BERG)).toHaveLength(2);
    s.cities[0]!.owner = 1;
    expect(shaftGold(s, s.cities[0]!)).toBe(2);
    expect(shaftGold(s, s.cities[1]!)).toBe(0);
  });

  test('Computervölker bauen Bergminen', () => {
    let s = land();
    s.map.tiles[at(29)] = { terrain: 'mountain', city: s.cities[2]!.id };
    s.players[1]!.explored.fill(1);
    addUnit(s, 'pioneer', 1, at(30));
    s = rounds(s, 12);
    expect(isShaft(s.map.tiles[at(29)]!)).toBe(true);
  });
});
