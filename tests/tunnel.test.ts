import { describe, expect, test } from 'vitest';
import { applyCommand } from '../src/engine/commands';
import type { GameEvent } from '../src/engine/commands';
import { attackOptions } from '../src/engine/combat';
import { newGame } from '../src/engine/newGame';
import { nextLink, openSites, shortcuts } from '../src/engine/roads';
import { moveCost, needsOrders, possibleWorks } from '../src/engine/state';
import type { GameState, Tile, Unit } from '../src/engine/state';
import { findPath } from '../src/engine/path';
import { addUnit } from '../src/engine/units';
import { parseSave } from '../src/engine/validate';
import { openWorks } from '../src/engine/worker';
import { must } from './autoplay';

const at = (x: number, y = 13) => y * 40 + x;
/** Grasland, durch das bei den angegebenen Spalten von Pol zu Pol ein Gebirge läuft. Rom hat zwei Städte, eine auf jeder Seite. */
function range(columns = [11], cities = [at(8), at(14)]): GameState {
  let s = newGame(1, { civ: 'rome', rivals: 1 });
  s.units = [];
  s.map.tiles = s.map.tiles.map((_, i): Tile => ({ terrain: columns.includes(i % 40) ? 'mountain' : i % 40 === 36 ? 'coast' : 'grass' }));
  s.players[0]!.techs.push('bergbau', 'strassenbau', 'mauerwerk', 'schrift', 'mathematik', 'ingenieurwesen');
  s.players[0]!.explored.fill(1);
  for (const [owner, pos] of [...cities.map((c) => [0, c] as const), [1, at(28)] as const]) {
    const { id } = addUnit(s, 'settler', owner, pos);
    const r = applyCommand(s, owner, { type: 'foundCity', unitId: id });
    if (!r.ok) throw new Error(r.reason);
    s = r.state;
  }
  for (const c of s.cities) c.build = 'walls';
  return s;
}
const unit = (s: GameState, id: number): Unit => s.units.find((u) => u.id === id)!;
const tile = (s: GameState, i: number): Tile => s.map.tiles[i]!;
function rounds(s: GameState, n: number, events: GameEvent[] = []): GameState {
  for (let k = 0; k < n; k++) s = must(s, { type: 'endTurn' }, events);
  return s;
}
function war(s: GameState): GameState {
  const r = s.relations[0]!;
  Object.assign(r, { met: true, war: true, since: 1 });
  return s;
}

describe('Tunnel', () => {
  test('ein Befehl führt durchs Gebirge, danach kommt jede Einheit hindurch', () => {
    const s = range();
    const p = addUnit(s, 'pioneer', 0, at(8));
    const w = addUnit(s, 'warrior', 0, at(8));
    expect(findPath(s, w, at(14))).toBeNull();
    const events: GameEvent[] = [];
    let n = must(s, { type: 'buildRoad', unitId: p.id, target: at(14) });
    // Zwei Felder Straße, fünf Runden Tunnel, zwei Felder Straße, dazu eine Runde Weg.
    n = rounds(n, 7, events);
    const dug = n.map.tiles.findIndex((t) => t.tunnel);
    expect(dug % 40).toBe(11);
    expect(tile(n, dug)).toMatchObject({ terrain: 'mountain', tunnel: true, road: true });
    expect(moveCost(tile(n, dug))).toBe(1);
    n = rounds(n, 3, events);
    expect(events.some((e) => e.type === 'roadDone' && e.tile === at(14))).toBe(true);
    expect(findPath(n, unit(n, w.id), at(14))).not.toBeNull();
    expect(nextLink(n, 0)).toBeNull();
  });

  test('mehrere Berge hintereinander gräbt er von innen weiter', () => {
    const s = range([10, 11, 12]);
    const p = addUnit(s, 'pioneer', 0, at(9));
    const n = rounds(must(s, { type: 'buildRoad', unitId: p.id, target: at(14) }), 24);
    expect(n.map.tiles.filter((t) => t.tunnel)).toHaveLength(3);
    expect(findPath(n, unit(n, p.id), at(14))).not.toBeNull();
    expect(unit(n, p.id).task).toBeUndefined();
  });

  test('ein Gebirge ist selbst ein Ziel, gegraben wird vom Nachbarfeld aus', () => {
    const s = range();
    tile(s, at(10)).road = true;
    const p = addUnit(s, 'pioneer', 0, at(10));
    let n = must(s, { type: 'buildRoad', unitId: p.id, target: at(11) });
    expect(unit(n, p.id)).toMatchObject({ pos: at(10), work: { kind: 'tunnel', left: 5, tile: at(11) } });
    const saved = parseSave(JSON.stringify(n));
    expect(saved).toEqual(n);
    n = rounds(n, 5);
    expect(tile(n, at(11)).tunnel).toBe(true);
    expect(needsOrders(unit(n, p.id))).toBe(true);
    expect(parseSave(JSON.stringify(n))).toEqual(n);
  });

  test('ohne Ingenieurwesen geht es nicht hindurch', () => {
    const s = range();
    s.players[0]!.techs = s.players[0]!.techs.filter((t) => t !== 'ingenieurwesen');
    const p = addUnit(s, 'pioneer', 0, at(10));
    expect(applyCommand(s, 0, { type: 'buildRoad', unitId: p.id, target: at(11) })).toMatchObject({ ok: false, reason: 'Für Tunnel fehlt noch „Ingenieurwesen“.' });
    expect(applyCommand(s, 0, { type: 'buildRoad', unitId: p.id, target: at(14) }).ok).toBe(false);
    expect(nextLink(s, 0)).not.toMatchObject({ to: at(14) });
  });

  test('von selbst gräbt er nur, wo der Umweg weit ist', () => {
    const s = range();
    for (const y of [12, 14]) s.map.tiles[at(11, y)] = { terrain: 'grass' };
    const p = addUnit(s, 'pioneer', 0, at(8));
    expect(openSites(s, p, { from: at(8), to: at(14) })!.some((i) => tile(s, i).terrain === 'mountain')).toBe(false);
    const far = range();
    for (const y of [2, 24]) far.map.tiles[at(11, y)] = { terrain: 'grass' };
    expect(openSites(far, p, { from: at(8), to: at(14) })!.some((i) => tile(far, i).terrain === 'mountain')).toBe(true);
    // Nach dem Bau bleibt keine Abkürzung offen, sonst grübe er endlos weiter.
    let n = must(far, { type: 'buildRoad', unitId: addUnit(far, 'pioneer', 0, at(8)).id, target: at(14) });
    n = rounds(n, 12);
    expect(shortcuts(n, 0)).toEqual([]);
  });

  test('zwei Pioniere graben nicht am selben Berg', () => {
    const s = range();
    tile(s, at(10)).road = true;
    const [a, b] = [addUnit(s, 'pioneer', 0, at(10)), addUnit(s, 'pioneer', 0, at(10))];
    let n = must(s, { type: 'buildRoad', unitId: a.id, target: at(11) });
    n = must(n, { type: 'buildRoad', unitId: b.id, target: at(11) });
    expect(unit(n, b.id).work).toBeNull();
    n = rounds(n, 6);
    expect(tile(n, at(11)).tunnel).toBe(true);
    expect([a, b].every((u) => needsOrders(unit(n, u.id)))).toBe(true);
  });

  test('ein Tunnel ist weder Bauplatz für Städte noch für Festungen', () => {
    const s = range([20]);
    Object.assign(tile(s, at(20)), { tunnel: true, road: true });
    const u = addUnit(s, 'settler', 0, at(20));
    expect(applyCommand(s, 0, { type: 'foundCity', unitId: u.id })).toMatchObject({ ok: false, reason: 'Im Gebirge ist kein Platz für eine Stadt.' });
    expect(possibleWorks(s, 0, at(20))).toEqual([]);
  });
});

describe('Festung, Wald und Abriss', () => {
  const work = (s: GameState, id: number, kind: 'fort' | 'plant' | 'raze' | 'farm') => applyCommand(s, 0, { type: 'work', unitId: id, kind });

  test('eine Festung stärkt die Verteidigung und heilt schneller', () => {
    const s = range([]);
    const p = addUnit(s, 'pioneer', 0, at(20));
    let n = rounds(must(s, { type: 'work', unitId: p.id, kind: 'fort' }), 4);
    expect(tile(n, at(20)).fort).toBe(true);
    expect(parseSave(JSON.stringify(n))).toEqual(n);
    n = war(n);
    const mine = addUnit(n, 'warrior', 0, at(20));
    const foe = addUnit(n, 'warrior', 1, at(21));
    const plan = () => attackOptions(n, foe).get(at(20))!;
    const inside = plan();
    delete tile(n, at(20)).fort;
    expect(inside.dealt).toBeLessThan(plan().dealt);
    tile(n, at(20)).fort = true;
    n.units = n.units.filter((u) => u.id !== foe.id);
    mine.hp = 40;
    expect(unit(must(n, { type: 'endTurn' }), mine.id).hp).toBe(60);
  });

  test('neben einer Festung ist kein Platz für eine zweite', () => {
    const s = range([]);
    tile(s, at(20)).fort = true;
    const p = addUnit(s, 'pioneer', 0, at(21));
    expect(openWorks(s, p)).not.toContain('fort');
    p.pos = at(22);
    expect(openWorks(s, p)).toContain('fort');
  });

  test('Aufforsten geht nur im eigenen Gebiet und nur für Pioniere', () => {
    const s = range([]);
    s.players[0]!.techs.push('bildung');
    const [p, w, out] = [addUnit(s, 'pioneer', 0, at(9)), addUnit(s, 'worker', 0, at(9)), addUnit(s, 'pioneer', 0, at(20))];
    expect(openWorks(s, w)).toEqual(['farm', 'road']);
    expect(work(s, w.id, 'plant').ok).toBe(false);
    expect(work(s, p.id, 'farm').ok).toBe(false);
    expect(work(s, out.id, 'plant').ok).toBe(false);
    const n = rounds(must(s, { type: 'work', unitId: p.id, kind: 'plant' }), 8);
    expect(tile(n, at(9)).forest).toBe(true);
  });

  test('Abriss trifft eigene Straßen und im Krieg die Felder des Gegners', () => {
    const s = range([]);
    Object.assign(tile(s, at(20)), { road: true });
    const p = addUnit(s, 'pioneer', 0, at(20));
    expect(tile(rounds(must(s, { type: 'work', unitId: p.id, kind: 'raze' }), 1), at(20)).road).toBeUndefined();
    const spot = at(27);
    Object.assign(tile(s, spot), { road: true, improvement: 'farm' });
    unit(s, p.id).pos = spot;
    expect(openWorks(s, p)).not.toContain('raze');
    war(s);
    s.units = [p];
    const n = rounds(must(s, { type: 'work', unitId: p.id, kind: 'raze' }), 1);
    expect(tile(n, spot)).not.toHaveProperty('road');
    expect(tile(n, spot)).not.toHaveProperty('improvement');
  });
});
