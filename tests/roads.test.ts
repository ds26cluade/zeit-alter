import { describe, expect, test } from 'vitest';
import { suggestBuild } from '../src/ai/advisor';
import { applyCommand } from '../src/engine/commands';
import type { GameEvent } from '../src/engine/commands';
import { distance } from '../src/engine/hex';
import { newGame } from '../src/engine/newGame';
import { runOrders } from '../src/engine/orders';
import { nextLink, roadPath } from '../src/engine/roads';
import { SAVE_VERSION, needsOrders } from '../src/engine/state';
import type { GameState, Unit } from '../src/engine/state';
import { addUnit } from '../src/engine/units';
import { parseSave } from '../src/engine/validate';
import { must } from './autoplay';

const W = 40;
const at = (x: number, y = 13) => y * W + x;
/** Grasland mit eigenen Städten auf den angegebenen Feldern und einem fremden Volk weit im Osten. */
function land(cities = [at(8), at(14)], known = true): GameState {
  let s = newGame(1, { civ: 'rome', rivals: 1 });
  s.units = [];
  s.map.tiles = s.map.tiles.map(() => ({ terrain: 'grass' as const }));
  s.players[0]!.techs.push('bergbau', 'strassenbau');
  s.players[0]!.explored.fill(1);
  for (const pos of cities) {
    const { id } = addUnit(s, 'settler', 0, pos);
    s = must(s, { type: 'foundCity', unitId: id });
  }
  const { id } = addUnit(s, 'settler', 1, at(32));
  const r = applyCommand(s, 1, { type: 'foundCity', unitId: id });
  if (!r.ok) throw new Error(r.reason);
  s = r.state;
  for (const c of s.cities) c.build = 'walls';
  if (!known) s.players[0]!.explored = s.players[0]!.explored.map((_, i) => (distance(s.map, i, cities[0]!) <= 3 ? 1 : 0));
  return s;
}
const pioneer = (s: GameState, pos = at(8)): Unit => addUnit(s, 'pioneer', 0, pos);
const unit = (s: GameState, id: number): Unit => s.units.find((u) => u.id === id)!;
function rounds(s: GameState, n: number, events: GameEvent[] = []): GameState {
  for (let k = 0; k < n; k++) s = must(s, { type: 'endTurn' }, events);
  return s;
}
const paved = (s: GameState, from: number, to: number) => roadPath(s, 0, { from, to })!.every((i) => s.map.tiles[i]!.road);

describe('Straßenbau', () => {
  test('ein Befehl baut die ganze Straße, ein Feld je Runde', () => {
    const s = land();
    const p = pioneer(s);
    const events: GameEvent[] = [];
    let n = must(s, { type: 'buildRoad', unitId: p.id, target: at(14) });
    expect(needsOrders(unit(n, p.id))).toBe(false);
    // Zwischen beiden Städten liegen fünf Felder.
    n = rounds(n, 4, events);
    expect(paved(n, at(8), at(14))).toBe(false);
    n = rounds(n, 1, events);
    expect(paved(n, at(8), at(14))).toBe(true);
    expect(events).toContainEqual({ type: 'roadDone', unitId: p.id, owner: 0, tile: at(14), way: 'road' });
    expect(needsOrders(unit(n, p.id))).toBe(true);
    expect(applyCommand(n, 0, { type: 'buildRoad', unitId: p.id, target: at(14) }).ok).toBe(false);
  });

  test('auch durch schweres Gelände geht es jede Runde ein Feld voran', () => {
    const s = land();
    for (let y = 0; y < 26; y++) for (let x = 9; x < 14; x++) s.map.tiles[at(x, y)] = { ...s.map.tiles[at(x, y)]!, terrain: 'hill', forest: true };
    const p = pioneer(s);
    expect(paved(rounds(must(s, { type: 'buildRoad', unitId: p.id, target: at(14) }), 5), at(8), at(14))).toBe(true);
  });

  test('auf der fertigen Straße kommt man doppelt so weit', () => {
    const s = land();
    const p = pioneer(s);
    const n = rounds(must(s, { type: 'buildRoad', unitId: p.id, target: at(14) }), 5);
    const w = addUnit(n, 'warrior', 0, at(8));
    expect(unit(must(n, { type: 'moveUnit', unitId: w.id, target: at(12) }), w.id).pos).toBe(at(12));
  });

  test('braucht die Technologie, einen Landweg und kein fremdes Gebiet', () => {
    const s = land();
    const p = pioneer(s);
    const w = addUnit(s, 'worker', 0, at(5));
    const ok = (state: GameState, target: number, unitId = p.id) => applyCommand(state, 0, { type: 'buildRoad', unitId, target }).ok;
    expect(ok(s, at(20))).toBe(true);
    expect(ok(s, at(32))).toBe(false);
    expect(ok(s, at(31))).toBe(false);
    expect(ok(s, at(12), w.id)).toBe(false);
    const wet = structuredClone(s);
    for (let y = 0; y < 26; y++) for (const x of [20, 39]) wet.map.tiles[at(x, y)] = { terrain: 'coast' };
    expect(ok(wet, at(22))).toBe(false);
    const naive = structuredClone(s);
    naive.players[0]!.techs = ['ackerbau'];
    expect(ok(naive, at(12))).toBe(false);
    const options = applyCommand(naive, 0, { type: 'setBuild', cityId: naive.cities[0]!.id, item: 'pioneer' });
    expect(options.ok).toBe(false);
  });

  test('neue Straßen nutzen vorhandene mit und meiden fremdes Gebiet', () => {
    const s = land();
    for (let x = 8; x <= 14; x++) s.map.tiles[at(x, 15)]!.road = true;
    const path = roadPath(s, 0, { from: at(8), to: at(14) })!;
    expect(path.filter((i) => s.map.tiles[i]!.road).length).toBeGreaterThan(4);
    const past = roadPath(s, 0, { from: at(27), to: at(37) })!;
    expect(past.some((i) => s.map.tiles[i]!.city !== undefined)).toBe(false);
  });

  test('verbindet alle Städte und fragt danach nach neuen Befehlen', () => {
    const s = land([at(8), at(14), at(8, 19)]);
    const p = pioneer(s);
    const events: GameEvent[] = [];
    let n = must(s, { type: 'automate', unitId: p.id });
    n = rounds(n, 14, events);
    expect(nextLink(n, 0)).toBeNull();
    expect(paved(n, at(8), at(14)) && paved(n, at(8), at(8, 19))).toBe(true);
    expect(events.filter((e) => e.type === 'roadsDone')).toHaveLength(1);
    expect(needsOrders(unit(n, p.id))).toBe(true);
    expect(applyCommand(n, 0, { type: 'automate', unitId: p.id }).ok).toBe(false);
  });

  test('Städte jenseits des Wassers gelten nicht als Lücke', () => {
    const s = land();
    for (let y = 0; y < 26; y++) for (const x of [11, 39]) s.map.tiles[at(x, y)] = { terrain: 'coast' };
    expect(nextLink(s, 0)).toBeNull();
  });

  test('flieht vor Feinden und baut danach weiter', () => {
    const s = land();
    Object.assign(s.relations[0]!, { met: true, war: true });
    const p = pioneer(s, at(11));
    let n = must(s, { type: 'buildRoad', unitId: p.id, target: at(14) });
    addUnit(n, 'warrior', 1, at(12, 15));
    unit(n, p.id).work = null;
    runOrders(n, unit(n, p.id), []);
    expect(unit(n, p.id)).toMatchObject({ pos: at(8), work: null, task: { kind: 'road' } });
    n.units = n.units.filter((u) => u.owner === 0);
    n = rounds(n, 6);
    expect(paved(n, at(11), at(14))).toBe(true);
  });

  test('ein neuer Befehl beendet den Auftrag, erbeutete Pioniere werden Arbeiter', () => {
    const s = land();
    const p = pioneer(s, at(20));
    const n = must(s, { type: 'buildRoad', unitId: p.id, target: at(24) });
    expect(unit(must(n, { type: 'cancelOrder', unitId: p.id }), p.id)).not.toHaveProperty('task');
    Object.assign(n.relations[0]!, { met: true, war: true });
    const foe = addUnit(n, 'warrior', 1, at(21));
    n.players[1]!.explored.fill(1);
    const r = applyCommand(n, 1, { type: 'attack', unitId: foe.id, target: at(20) });
    if (!r.ok) throw new Error(r.reason);
    expect(unit(r.state, p.id)).toMatchObject({ type: 'worker', owner: 1 });
    expect(unit(r.state, p.id)).not.toHaveProperty('task');
  });
});

describe('Erkunden', () => {
  test('Kundschafter und Pioniere decken die Karte von selbst auf', () => {
    for (const type of ['scout', 'pioneer'] as const) {
      const s = land([at(8)], false);
      const u = addUnit(s, type, 0, at(9));
      const seen = (n: GameState) => n.players[0]!.explored.filter(Boolean).length;
      let n = must(s, { type: 'explore', unitId: u.id });
      expect(seen(n)).toBeGreaterThan(seen(s));
      expect(needsOrders(unit(n, u.id))).toBe(false);
      n = rounds(n, 12);
      expect(seen(n)).toBeGreaterThan(seen(s) + 100);
    }
    const s = land([at(8)], false);
    expect(applyCommand(s, 0, { type: 'explore', unitId: addUnit(s, 'warrior', 0, at(9)).id }).ok).toBe(false);
  });

  test('endet, wenn nichts mehr fehlt oder ein Feind auftaucht', () => {
    const s = land();
    expect(applyCommand(s, 0, { type: 'explore', unitId: addUnit(s, 'scout', 0, at(9)).id }).ok).toBe(false);
    const n = land([at(8)], false);
    Object.assign(n.relations[0]!, { met: true, war: true });
    const u = addUnit(n, 'scout', 0, at(9));
    for (let y = 8; y < 19; y++) for (const x of [2, 14]) addUnit(n, 'warrior', 1, at(x, y));
    for (let x = 3; x < 14; x++) for (const y of [8, 18]) addUnit(n, 'warrior', 1, at(x, y));
    const events: GameEvent[] = [];
    const after = must(n, { type: 'explore', unitId: u.id }, events);
    expect(events).toContainEqual(expect.objectContaining({ type: 'orderBlocked', reason: 'enemy' }));
    expect(unit(after, u.id)).not.toHaveProperty('task');
  });
});

test('Vorschlag: ein Pionier, sobald sich drei Städte verbinden lassen', () => {
  const s = land([at(8), at(14), at(8, 19)]);
  for (const c of s.cities) if (c.owner === 0) addUnit(s, 'warrior', 0, c.pos);
  s.map.tiles.forEach((t) => (t.improvement = 'farm'));
  s.turn = 60;
  s.players[0]!.explored.fill(1);
  const city = s.cities[0]!;
  city.buildings = ['palace', 'granary'];
  city.pop = 1;
  for (let k = 0; k < 6; k++) addUnit(s, 'warrior', 0, at(8 + k, 10));
  expect(suggestBuild(s, city)).toBe('pioneer');
  pioneer(s);
  expect(suggestBuild(s, city)).not.toBe('pioneer');
});

test('Spielstände: Aufträge bleiben erhalten, und wer „Reiten“ kannte, behält seine Straßen', () => {
  const s = newGame(3, { civ: 'rome', rivals: 1 });
  s.units[0]!.task = { kind: 'road', from: 10, to: 20 };
  s.units[1]!.task = { kind: 'explore' };
  expect(parseSave(JSON.stringify(s))).toEqual(s);
  expect(parseSave(JSON.stringify(s).replace('"to":20', '"to":99999'))).toBeNull();
  const old = newGame(3, { civ: 'rome', rivals: 1 });
  old.players[0]!.techs.push('tierzucht', 'reiten');
  const now = parseSave(JSON.stringify({ ...old, version: 9 }))!;
  expect(now.version).toBe(SAVE_VERSION);
  expect(now.players.map((p) => p.techs)).toEqual([['ackerbau', 'tierzucht', 'reiten', 'strassenbau'], ['ackerbau']]);
});
