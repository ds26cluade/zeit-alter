import { describe, expect, test } from 'vitest';
import { suggestBuild } from '../src/ai/advisor';
import type { BuildId } from '../src/data/buildings';
import type { UnitTypeId } from '../src/data/units';
import { buildObstacle, cityYields, yieldsAt } from '../src/engine/city';
import { attackOptions, damageRange } from '../src/engine/combat';
import { applyCommand } from '../src/engine/commands';
import type { Command } from '../src/engine/commands';
import { regions } from '../src/engine/mapgen';
import { newGame } from '../src/engine/newGame';
import { findPath, reachableTiles } from '../src/engine/path';
import { SAVE_VERSION, moveCost } from '../src/engine/state';
import type { GameState } from '../src/engine/state';
import { addUnit, freeSpot } from '../src/engine/units';
import { parseSave } from '../src/engine/validate';

const W = 14;
/** Zwei Inseln: Spalten 1 bis 4 und 9 bis 12, dazwischen vier Felder Meer. */
function islands({ techs = ['toepferei', 'seefahrt'] as const, war = true }: { techs?: readonly ('toepferei' | 'seefahrt' | 'navigation')[]; war?: boolean } = {}): GameState {
  const tiles = Array.from({ length: W * 7 }, (_, i) => {
    const [r, c] = [Math.floor(i / W), i % W];
    const land = r > 0 && r < 6 && ((c >= 1 && c <= 4) || (c >= 9 && c <= 12));
    return { terrain: land ? ('grass' as const) : ('coast' as const) };
  });
  return {
    version: SAVE_VERSION, difficulty: 'normal', world: 'islands', length: 'short', seed: 0, rng: 5, turn: 30, nextId: 1, units: [], cities: [], routes: [], spies: [], offers: [], humans: [0], outcome: null,
    map: { width: W, height: 7, tiles },
    relations: [{ a: 0, b: 1, met: true, war, since: 20, truce: 0 }],
    players: (['rome', 'egypt'] as const).map((civ) => ({ civ, techs: [...techs], research: null, science: 0, gold: 0, founded: 0, explored: tiles.map(() => 1) })),
  };
}
const at = (row: number, col: number) => row * W + col;
const put = (s: GameState, type: UnitTypeId, owner: number, pos: number) => addUnit(s, type, owner, pos);
function run(s: GameState, cmd: Command, player = 0): GameState {
  const r = applyCommand(s, player, cmd);
  if (!r.ok) throw new Error(r.reason);
  return r.state;
}
function found(s: GameState, owner: number, pos: number) {
  Object.assign(s, run(s, { type: 'foundCity', unitId: put(s, 'settler', owner, pos).id }, owner));
  return s.cities.at(-1)!;
}

describe('Übers Meer', () => {
  test('geht erst mit Seefahrt', () => {
    const s = islands({ techs: ['toepferei'] });
    const u = put(s, 'warrior', 0, at(3, 4));
    expect(reachableTiles(s, u).has(at(3, 5))).toBe(false);
    expect(findPath(s, u, at(3, 9))).toBeNull();
  });

  test('Ein- und Aussteigen beendet die Bewegung, unterwegs sind es drei Felder je Runde', () => {
    let s = islands();
    put(s, 'galley', 0, at(2, 6));
    const u = put(s, 'horseman', 0, at(3, 4));
    expect(reachableTiles(s, u).has(at(3, 5))).toBe(true);
    expect(reachableTiles(s, u).has(at(3, 6))).toBe(false);
    expect(findPath(s, u, at(3, 9))!.map((p) => [p.tile, p.turn])).toEqual([[at(3, 5), 0], [at(3, 6), 1], [at(3, 7), 1], [at(3, 8), 1], [at(3, 9), 2]]);
    s = run(s, { type: 'moveUnit', unitId: u.id, target: at(3, 9) });
    expect(s.units[1]).toMatchObject({ pos: at(3, 5), moves: 0 });
    s = run(s, { type: 'endTurn' });
    expect(s.units[1]).toMatchObject({ pos: at(3, 8), moves: 0 });
    s = run(s, { type: 'endTurn' });
    expect(s.units[1]).toMatchObject({ pos: at(3, 9), moves: 0, goto: null });
    expect(run(s, { type: 'endTurn' }).units[1]!.moves).toBe(4);
  });

  test('Navigation bringt einen Bewegungspunkt mehr', () => {
    const s = islands({ techs: ['toepferei', 'seefahrt', 'navigation'] });
    expect(put(s, 'worker', 0, at(3, 6)).moves).toBe(4);
  });

  test('verdecktes Ufer verrät die Wegsuche nicht', () => {
    const s = islands();
    const u = put(s, 'warrior', 0, at(3, 4));
    s.players[0]!.explored.fill(0, 0);
    for (const i of [u.pos, at(3, 3)]) s.players[0]!.explored[i] = 1;
    const dry = structuredClone(s);
    dry.map.tiles[at(3, 5)] = { terrain: 'grass' };
    expect(findPath(s, u, at(3, 6))).toEqual(findPath(dry, dry.units[0]!, at(3, 6)));
  });

  test('Kampfeinheiten schiffen sich nur neben einem eigenen Schiff ein', () => {
    const s = islands();
    const u = put(s, 'warrior', 0, at(3, 4));
    const embarks = () => reachableTiles(s, u).has(at(3, 5));
    expect(embarks()).toBe(false);
    expect(findPath(s, u, at(3, 9))).toBeNull();
    expect(findPath(s, u, at(3, 9), false)).not.toBeNull();
    expect(applyCommand(s, 0, { type: 'moveUnit', unitId: u.id, target: at(3, 5) }).ok).toBe(false);
    const foreign = put(s, 'galley', 1, at(2, 6));
    expect(embarks()).toBe(false);
    s.units = s.units.filter((x) => x !== foreign);
    const ship = put(s, 'galley', 0, at(3, 7));
    expect(embarks()).toBe(false);
    ship.pos = at(3, 6);
    expect(embarks()).toBe(true);
  });

  test('ein Schiff in der Hafenstadt genügt als Geleit', () => {
    const s = islands();
    const port = found(s, 0, at(3, 4));
    put(s, 'galley', 0, port.pos);
    const u = put(s, 'warrior', 0, at(2, 4));
    expect(reachableTiles(s, u).has(at(3, 5)) || reachableTiles(s, u).has(at(2, 5))).toBe(true);
  });

  test('Siedler, Arbeiter und Kundschafter fahren allein', () => {
    const s = islands();
    for (const type of ['settler', 'worker', 'scout'] as const) {
      const u = put(s, type, 0, at(3, 4));
      expect(reachableTiles(s, u).has(at(3, 5)), type).toBe(true);
      s.units = [];
    }
  });

  test('wer schon auf dem Wasser ist, fährt ohne Schiff weiter und landet, kommt aber nicht ohne zurück', () => {
    let s = islands();
    const u = put(s, 'swordsman', 0, at(3, 7));
    s = run(s, { type: 'moveUnit', unitId: u.id, target: at(3, 9) });
    s = run(s, { type: 'endTurn' });
    expect(s.units[0]!.pos).toBe(at(3, 9));
    expect(findPath(s, s.units[0]!, at(3, 4))).toBeNull();
  });

  test('fährt das Schiff fort, hält ein geplanter Marsch am Ufer an', () => {
    let s = islands();
    const ship = put(s, 'galley', 0, at(3, 6));
    const u = put(s, 'warrior', 0, at(3, 1));
    s = run(s, { type: 'moveUnit', unitId: u.id, target: at(3, 8) });
    expect(s.units.find((x) => x.id === u.id)!.goto).toBe(at(3, 8));
    s.units.find((x) => x.id === ship.id)!.pos = at(0, 13);
    const r = applyCommand(s, 0, { type: 'endTurn' });
    expect(r.ok && r.events).toContainEqual({ type: 'orderBlocked', unitId: u.id, owner: 0, reason: 'terrain' });
    expect(r.ok && r.state.map.tiles[r.state.units.find((x) => x.id === u.id)!.pos]!.terrain).toBe('grass');
  });

  test('Computervölker bauen ein Schiff, wenn ihr Heer sonst nicht übers Meer kommt', () => {
    const s = islands();
    const home = found(s, 0, at(3, 4));
    // Für Siedler zu klein, Arbeiter und Besatzung sind da.
    for (const i of [at(3, 4), at(2, 3), at(4, 3), at(3, 2), at(2, 2)]) put(s, 'warrior', 0, i);
    put(s, 'worker', 0, at(3, 4));
    found(s, 1, at(3, 10));
    expect(suggestBuild(s, home)).toBe('galley');
    put(s, 'galley', 0, at(3, 5));
    expect(suggestBuild(s, home)).not.toBe('galley');
  });

  test('auf dem Wasser lässt sich keine Stadt gründen', () => {
    const s = islands();
    const u = put(s, 'settler', 0, at(3, 6));
    expect(applyCommand(s, 0, { type: 'foundCity', unitId: u.id })).toMatchObject({ ok: false, reason: 'Städte brauchen festen Boden.' });
  });
});

describe('Schiffe', () => {
  test('fahren nur auf Wasser und in eigene Küstenstädte', () => {
    const s = islands();
    const own = found(s, 0, at(3, 4));
    const other = found(s, 1, at(3, 9));
    const ship = put(s, 'galley', 0, at(3, 6));
    const reach = reachableTiles(s, ship);
    expect(reach.has(own.pos)).toBe(true);
    expect(reach.has(at(2, 4))).toBe(false);
    expect(reach.has(other.pos)).toBe(false);
  });

  test('brauchen eine Stadt am Meer und laufen nach dem Bau aus', () => {
    const s = islands();
    const port = found(s, 0, at(3, 4));
    expect(buildObstacle(s, port, 'galley')).toBeNull();
    expect(buildObstacle(s, port, 'harbor')).toBeNull();
    expect(s.map.tiles[freeSpot(s, 'galley', 0, port.pos)!]!.terrain).toBe('coast');
    // Eine Stadt mit Binnensee ist kein Hafen.
    const inland = islands();
    inland.map.tiles.forEach((t, i) => { if (i % W > 0 && i % W < 13 && i > W && i < 6 * W) t.terrain = 'grass'; });
    inland.map.tiles[at(3, 7)]!.terrain = 'coast';
    const lake = found(inland, 0, at(3, 6));
    for (const id of ['galley', 'harbor'] as BuildId[]) expect(buildObstacle(inland, lake, id), id).toBe('braucht eine Stadt am Meer');
  });

  test('Galeeren treffen nur Ziele auf dem Wasser, Koggen auch an Land', () => {
    const s = islands();
    const galley = put(s, 'galley', 0, at(3, 8));
    const cog = put(s, 'cog', 0, at(4, 8));
    const land = put(s, 'warrior', 1, at(3, 9));
    const boat = put(s, 'warrior', 1, at(2, 7));
    expect([...attackOptions(s, galley).keys()]).toEqual([boat.pos]);
    expect([...attackOptions(s, cog).keys()].sort()).toEqual([boat.pos, land.pos].sort());
  });

  test('erbeuten Siedler auf See', () => {
    let s = islands();
    const galley = put(s, 'galley', 0, at(3, 6));
    const settler = put(s, 'settler', 1, at(3, 7));
    found(s, 1, at(3, 11));
    s = run(s, { type: 'attack', unitId: galley.id, target: settler.pos });
    expect(s.units.find((u) => u.id === settler.id)).toMatchObject({ type: 'worker', owner: 0, pos: at(3, 7) });
    expect(s.units.find((u) => u.id === galley.id)!.pos).toBe(at(3, 7));
  });

  test('nehmen keine Stadt ein, Landeinheiten tun es auch vom Wasser aus', () => {
    let s = islands();
    const target = found(s, 1, at(3, 9));
    found(s, 1, at(3, 12));
    s.cities[0]!.hp = 1;
    const cog = put(s, 'cog', 0, at(3, 7));
    s = run(s, { type: 'attack', unitId: cog.id, target: target.pos });
    expect(s.cities[0]).toMatchObject({ owner: 1, hp: 0 });
    const sword = put(s, 'swordsman', 0, at(3, 8));
    s = run(s, { type: 'attack', unitId: sword.id, target: target.pos });
    expect(s.cities[0]!.owner).toBe(0);
    expect(s.units.find((u) => u.id === sword.id)!.pos).toBe(target.pos);
  });
});

describe('Landeinheiten auf dem Wasser', () => {
  test('sind um 10 schwächer, beim Angriff und in der Verteidigung', () => {
    const s = islands();
    const a = put(s, 'swordsman', 0, at(3, 8));
    const b = put(s, 'swordsman', 1, at(3, 9));
    const plan = attackOptions(s, a).get(b.pos)!;
    expect(plan.from).toBe(a.pos);
    expect(damageRange(plan.dealt)[1]).toBeLessThan(damageRange(plan.taken)[0]);
    const cog = put(s, 'cog', 1, at(4, 7));
    const sea = attackOptions(s, cog).get(a.pos)!.dealt;
    a.pos = at(3, 4);
    cog.pos = at(4, 5);
    expect(sea / attackOptions(s, cog).get(a.pos)!.dealt).toBeCloseTo(Math.exp(0.4));
  });

  test('schießen nicht, treffen vom Land aus aber Ziele auf dem Wasser', () => {
    const s = islands();
    const archer = put(s, 'archer', 0, at(3, 7));
    const boat = put(s, 'galley', 1, at(3, 6));
    expect(attackOptions(s, archer).size).toBe(0);
    const guard = put(s, 'archer', 0, at(3, 4));
    expect(attackOptions(s, guard).has(boat.pos)).toBe(true);
    expect(attackOptions(s, put(s, 'warrior', 0, at(2, 4))).has(boat.pos)).toBe(false);
  });

  test('verschanzen sich dort nicht', () => {
    let s = islands({ war: false });
    const u = put(s, 'warrior', 0, at(3, 6));
    s = run(s, { type: 'restUnit', unitId: u.id });
    s = run(s, { type: 'endTurn' });
    s = run(s, { type: 'endTurn' });
    expect(s.units[0]!.dug).toBe(0);
  });
});

test('der Hafen bringt Nahrung aus jedem Meeresfeld', () => {
  const s = islands();
  const c = found(s, 0, at(3, 4));
  const sea = s.map.tiles.findIndex((t) => t.city === c.id && t.terrain === 'coast');
  c.locked = [sea];
  const before = cityYields(s, c).food;
  expect(yieldsAt(s, c, sea)).toEqual({ food: 1, production: 0, gold: 1 });
  c.buildings.push('harbor');
  expect(yieldsAt(s, c, sea).food).toBe(2);
  expect(cityYields(s, c).food).toBe(before + 1);
});

test('in der Inselwelt beginnt jedes Volk auf einer eigenen, ausreichend großen Insel', () => {
  for (let k = 0; k < 100; k++) {
    const { map, units } = newGame(k * 7919 + 1, { civ: 'rome', rivals: 3, world: 'islands' });
    const lands = regions(map, (t) => moveCost(t) !== null);
    const homes = units.filter((u) => u.type === 'settler').map((u) => lands.findIndex((r) => r.includes(u.pos)));
    expect(new Set(homes).size).toBe(4);
    for (const h of homes) expect(lands[h]!.length).toBeGreaterThanOrEqual(38);
    expect(lands.length).toBeGreaterThan(4);
  }
});

test('Partien aus Etappe 4 laufen auf dem Festland weiter', () => {
  const s = newGame(9, { civ: 'greece', rivals: 2, difficulty: 'hard' });
  const { world: _, ...old } = s;
  expect(parseSave(JSON.stringify({ ...old, version: 4 }))).toEqual(s);
});
