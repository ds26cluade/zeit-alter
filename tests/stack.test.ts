import { describe, expect, test } from 'vitest';
import type { UnitTypeId } from '../src/data/units';
import { attackOptions, cityStrength } from '../src/engine/combat';
import { applyCommand } from '../src/engine/commands';
import type { Command, GameEvent } from '../src/engine/commands';
import { findPath } from '../src/engine/path';
import { cargoOf } from '../src/engine/sea';
import { SAVE_VERSION } from '../src/engine/state';
import type { GameState } from '../src/engine/state';
import { neighbors } from '../src/engine/hex';
import { addUnit, freeSpot, landingPlan } from '../src/engine/units';

const W = 14;
/** Zwei Inseln: Spalten 1 bis 4 und 9 bis 12, dazwischen vier Felder Meer. */
function islands(): GameState {
  const tiles = Array.from({ length: W * 7 }, (_, i) => {
    const [r, c] = [Math.floor(i / W), i % W];
    const land = r > 0 && r < 6 && ((c >= 1 && c <= 4) || (c >= 9 && c <= 12));
    return { terrain: land ? ('grass' as const) : ('coast' as const) };
  });
  return {
    version: SAVE_VERSION, difficulty: 'normal', world: 'islands', length: 'short', seed: 0, rng: 5, turn: 30, nextId: 1, units: [], cities: [], routes: [], spies: [], offers: [], humans: [0], outcome: null,
    map: { width: W, height: 7, tiles },
    relations: [{ a: 0, b: 1, met: true, war: true, since: 20, truce: 0 }],
    players: (['rome', 'egypt'] as const).map((civ) => ({ civ, techs: ['toepferei', 'seefahrt', 'ackerbau'], research: null, science: 0, gold: 0, founded: 0, explored: tiles.map(() => 1) })),
  };
}
const at = (row: number, col: number) => row * W + col;
const put = (s: GameState, type: UnitTypeId, owner: number, pos: number) => addUnit(s, type, owner, pos);
let events: GameEvent[] = [];
function run(s: GameState, cmd: Command, player = 0): GameState {
  const r = applyCommand(s, player, cmd);
  if (!r.ok) throw new Error(r.reason);
  events = r.events;
  return r.state;
}
const why = (s: GameState, cmd: Command) => {
  const r = applyCommand(s, 0, cmd);
  return r.ok ? null : r.reason;
};
const find = (s: GameState, id: number) => s.units.find((u) => u.id === id)!;
function found(s: GameState, owner: number, pos: number) {
  Object.assign(s, run(s, { type: 'foundCity', unitId: put(s, 'settler', owner, pos).id }, owner));
  return s.cities.at(-1)!;
}

describe('Mehrere Einheiten auf einem Feld', () => {
  test('drei Kampfeinheiten und drei zivile haben Platz, die vierte nicht', () => {
    const s = islands();
    for (const type of ['warrior', 'archer', 'worker', 'worker'] as const) put(s, type, 0, at(3, 3));
    const third = put(s, 'warrior', 0, at(3, 2));
    const full = run(s, { type: 'moveUnit', unitId: third.id, target: at(3, 3) });
    expect(find(full, third.id).pos).toBe(at(3, 3));
    const fourth = put(full, 'warrior', 0, at(3, 2));
    expect(findPath(full, fourth, at(3, 3))).toBeNull();
    expect(findPath(full, put(full, 'settler', 0, at(3, 2)), at(3, 3))).not.toBeNull();
  });

  test('neue Einheiten bleiben in der Stadt, bis sie voll ist', () => {
    const s = islands();
    const city = found(s, 0, at(3, 3));
    for (let k = 0; k < 3; k++) {
      expect(freeSpot(s, 'warrior', 0, city.pos)).toBe(city.pos);
      put(s, 'warrior', 0, city.pos);
    }
    expect(freeSpot(s, 'warrior', 0, city.pos)).not.toBe(city.pos);
  });

  test('es verteidigt, wer am längsten durchhält, und das Feld fällt erst mit dem Letzten', () => {
    let s = islands();
    found(s, 1, at(3, 11));
    const weak = put(s, 'archer', 1, at(3, 3));
    const strong = put(s, 'swordsman', 1, at(3, 3));
    const loot = put(s, 'worker', 1, at(3, 3));
    const knights = [0, 1].map(() => put(s, 'knight', 0, at(3, 1)));
    expect(attackOptions(s, knights[0]!).get(at(3, 3))!.target.id).toBe(strong.id);
    strong.hp = 5;
    expect(attackOptions(s, knights[0]!).get(at(3, 3))!.target.id).toBe(weak.id);
    weak.hp = 1;
    strong.hp = 1;
    s = run(s, { type: 'attack', unitId: knights[0]!.id, target: at(3, 3) });
    expect(find(s, knights[0]!.id).pos).not.toBe(at(3, 3));
    s = run(s, { type: 'attack', unitId: knights[1]!.id, target: at(3, 3) });
    expect(find(s, knights[1]!.id).pos).toBe(at(3, 3));
    expect(find(s, loot.id).owner).toBe(0);
  });

  test('mit einer Kaserne haben 20 Kampfeinheiten in der Stadt Platz, aber nur dort', () => {
    let s = islands();
    const city = found(s, 0, at(3, 3));
    for (let n = 0; n < 3; n++) put(s, 'warrior', 0, city.pos);
    const extra = put(s, 'warrior', 0, at(3, 4));
    expect(why(s, { type: 'station', unitId: extra.id, target: city.pos })).toBe('In dieser Stadt ist kein Platz mehr.');
    s.cities[0]!.buildings.push('barracks');
    s = run(s, { type: 'station', unitId: extra.id, target: city.pos });
    expect(find(s, extra.id)).toMatchObject({ pos: city.pos, resting: true });
    for (let n = 0; n < 15; n++) put(s, 'archer', 0, city.pos);
    const last = put(s, 'warrior', 0, at(3, 4));
    expect(freeSpot(s, 'warrior', 0, city.pos)).toBe(city.pos);
    s = run(s, { type: 'moveUnit', unitId: last.id, target: city.pos });
    expect(s.units.filter((u) => u.pos === city.pos)).toHaveLength(20);
    // Die 21. passt nicht mehr, und zivile Einheiten haben weiter drei Plätze.
    const late = put(s, 'warrior', 0, at(3, 4));
    expect(findPath(s, late, city.pos)).toBeNull();
    expect(freeSpot(s, 'warrior', 0, city.pos)).not.toBe(city.pos);
    for (let n = 0; n < 3; n++) put(s, 'worker', 0, city.pos);
    expect(findPath(s, put(s, 'worker', 0, at(3, 4)), city.pos)).toBeNull();
    // Neben der Stadt gilt die alte Grenze.
    for (let n = 0; n < 2; n++) put(s, 'archer', 0, at(3, 2));
    expect(findPath(s, put(s, 'warrior', 0, at(3, 1)), at(3, 2))).not.toBeNull();
    put(s, 'archer', 0, at(3, 2));
    expect(findPath(s, put(s, 'warrior', 0, at(3, 1)), at(3, 2))).toBeNull();
  });

  test('eine volle Kaserne macht die Stadt höchstens um 10 stärker', () => {
    const s = islands();
    const city = found(s, 0, at(3, 3));
    s.cities[0]!.buildings.push('barracks');
    put(s, 'warrior', 0, city.pos);
    const one = cityStrength(s, city);
    for (let n = 0; n < 5; n++) put(s, 'warrior', 0, city.pos);
    expect(cityStrength(s, city)).toBe(one + 10);
    for (let n = 0; n < 14; n++) put(s, 'warrior', 0, city.pos);
    expect(cityStrength(s, city)).toBe(one + 10);
  });

  test('jede weitere Einheit macht die Stadt um 2 stärker', () => {
    const s = islands();
    const city = found(s, 0, at(3, 3));
    put(s, 'archer', 0, city.pos);
    put(s, 'swordsman', 0, city.pos);
    const two = cityStrength(s, city);
    put(s, 'archer', 0, city.pos);
    expect(cityStrength(s, city)).toBe(two + 2);
    s.units = s.units.filter((u) => u.type === 'swordsman');
    expect(cityStrength(s, city)).toBe(two - 2);
  });

  test('Schiffe direkt neben der Stadt verteidigen mit, bis sie sinken', () => {
    const s = islands();
    const city = found(s, 0, at(3, 4));
    const bare = cityStrength(s, city);
    const near = neighbors(s.map, city.pos).filter((i) => s.map.tiles[i]!.terrain === 'coast');
    // Ein Feld weiter draußen und fremde Schiffe zählen nicht.
    put(s, 'galley', 0, at(3, 6));
    expect(cityStrength(s, city)).toBe(bare);
    const ship = put(s, 'galley', 0, near[0]!);
    expect(cityStrength(s, city)).toBe(bare + 6);
    put(s, 'warrior', 0, city.pos);
    expect(cityStrength(s, city)).toBe(bare + 8);
    s.units = s.units.filter((u) => u.id !== ship.id);
    put(s, 'cog', 1, near[0]!);
    expect(cityStrength(s, city)).toBe(bare + 4);
  });

  test('ein Angriff auf die Stadt trifft schwächer, solange ein Schiff davor liegt', () => {
    const s = islands();
    const city = found(s, 1, at(3, 9));
    const cog = put(s, 'cog', 0, at(3, 7));
    const ship = put(s, 'galley', 1, neighbors(s.map, city.pos).find((i) => s.map.tiles[i]!.terrain === 'coast')!);
    const guarded = attackOptions(s, cog).get(city.pos)!.dealt;
    // Das Schiff selbst ist ein eigenes Ziel.
    expect(attackOptions(s, cog).get(ship.pos)!.target).toBe(ship);
    s.units = s.units.filter((u) => u.id !== ship.id);
    expect(attackOptions(s, cog).get(city.pos)!.dealt).toBeGreaterThan(guarded);
  });

  test('zwei Arbeiter erledigen auf einem Feld nicht dasselbe', () => {
    const s = islands();
    found(s, 0, at(3, 3));
    const [a, b] = [0, 1].map(() => put(s, 'worker', 0, at(3, 2)));
    const busy = run(s, { type: 'work', unitId: a!.id, kind: 'farm' });
    expect(why(busy, { type: 'work', unitId: b!.id, kind: 'farm' })).toBe('Das geht auf diesem Feld nicht.');
  });
});

describe('Truppentransport', () => {
  test('an Bord gehen, mitfahren und gemeinsam landen', () => {
    let s = islands();
    const ship = put(s, 'galley', 0, at(3, 5));
    const troops = (['warrior', 'archer', 'settler'] as const).map((t) => put(s, t, 0, at(3, 4)));
    for (const u of troops) s = run(s, { type: 'moveUnit', unitId: u.id, target: at(3, 5) });
    expect(troops.map((u) => find(s, u.id))).toEqual(troops.map(() => expect.objectContaining({ pos: at(3, 5), moves: 0, resting: true })));
    // Das Schiff legt noch in derselben Runde ab.
    s = run(s, { type: 'moveUnit', unitId: ship.id, target: at(3, 8) });
    expect(events.find((e) => e.type === 'step')).toMatchObject({ unitId: ship.id, cargo: troops.map((u) => u.id) });
    while (find(s, ship.id).pos !== at(3, 8)) s = run(s, { type: 'endTurn' });
    expect(troops.every((u) => find(s, u.id).pos === at(3, 8))).toBe(true);
    if (find(s, troops[0]!.id).moves <= 0) {
      // Wer noch nicht aussteigen kann, landet in der nächsten Runde von selbst.
      expect(find(run(s, { type: 'land', unitId: ship.id, target: at(3, 9) }), ship.id).task).toEqual({ kind: 'land', tile: at(3, 9) });
      s = run(s, { type: 'endTurn' });
    }
    expect(why(s, { type: 'land', unitId: ship.id, target: at(3, 10) })).toContain('nicht am Wasser');
    s = run(s, { type: 'land', unitId: ship.id, target: at(3, 9) });
    expect(troops.map((u) => find(s, u.id))).toEqual(troops.map(() => expect.objectContaining({ pos: at(3, 9), moves: 0, resting: false, goto: null })));
    expect(find(s, ship.id).pos).toBe(at(3, 8));
    expect(why(s, { type: 'land', unitId: ship.id, target: at(3, 9) })).toBe('Auf diesem Schiff ist niemand.');
  });

  test('zu einer fernen Küste fährt das Schiff von selbst und setzt alle ab', () => {
    let s = islands();
    const ship = put(s, 'galley', 0, at(3, 0));
    const crew = (['warrior', 'archer', 'settler'] as const).map((t) => put(s, t, 0, at(3, 0)));
    const goal = at(1, 9);
    // Ein Feind an Land hält die Landung nicht auf.
    put(s, 'warrior', 1, at(3, 11));
    s = run(s, { type: 'land', unitId: ship.id, target: goal });
    const all: GameEvent[] = [];
    let turns = 0;
    for (; find(s, ship.id).task && turns < 10; turns++) {
      expect(cargoOf(s, find(s, ship.id))).toHaveLength(3);
      s = run(s, { type: 'endTurn' });
      all.push(...events);
    }
    expect(turns).toBeGreaterThan(0);
    expect(turns).toBeLessThan(5);
    expect(crew.map((u) => find(s, u.id).pos)).toEqual([goal, goal, goal]);
    expect(all).toContainEqual({ type: 'landed', unitId: ship.id, owner: 0, tile: goal, count: 3 });
    expect(all.some((e) => e.type === 'orderBlocked')).toBe(false);
  });

  test('ein feindliches Schiff hält die Fahrt zur Landung an, ein besetztes Ziel beendet sie', () => {
    let s = islands();
    const ship = put(s, 'galley', 0, at(6, 3));
    const guest = put(s, 'warrior', 0, at(6, 3));
    const foe = put(s, 'galley', 1, at(6, 9));
    foe.resting = true;
    const stopped = run(s, { type: 'land', unitId: ship.id, target: at(5, 9) });
    expect(events.some((e) => e.type === 'orderBlocked')).toBe(true);
    expect(find(stopped, ship.id).task).toBeUndefined();
    expect(find(stopped, guest.id).pos).toBe(find(stopped, ship.id).pos);
    s = islands();
    const again = put(s, 'galley', 0, at(3, 8));
    put(s, 'warrior', 0, at(3, 8));
    put(s, 'warrior', 1, at(3, 9));
    expect(why(s, { type: 'land', unitId: again.id, target: at(3, 9) })).toContain('gesperrt');
  });

  test('alle auf einmal an Land, ohne ein Feld zu wählen', () => {
    let s = islands();
    const ship = put(s, 'galley', 0, at(3, 8));
    const crew = (['warrior', 'archer', 'spearman', 'settler', 'worker'] as const).map((t) => put(s, t, 0, at(3, 8)));
    s = run(s, { type: 'land', unitId: ship.id });
    const spots = new Set(crew.map((u) => find(s, u.id).pos));
    expect(spots.size).toBe(1);
    expect(s.map.tiles[[...spots][0]!]!.terrain).toBe('grass');
    expect(cargoOf(s, find(s, ship.id))).toEqual([]);
    expect(why(s, { type: 'land', unitId: ship.id })).toBe('Hier kann niemand an Land gehen.');
  });

  test('reicht ein Feld nicht, verteilen sie sich, und wer keinen Platz hat, bleibt an Bord', () => {
    const s = islands();
    const ship = put(s, 'galley', 0, at(3, 8));
    const crew = (['warrior', 'archer', 'spearman'] as const).map((t) => put(s, t, 0, at(3, 8)));
    const shore = neighbors(s.map, at(3, 8)).filter((i) => s.map.tiles[i]!.terrain === 'grass');
    expect(shore.length).toBeGreaterThan(1);
    for (const i of shore) for (let n = 0; n < 2; n++) put(s, 'warrior', 0, i);
    const wish = shore.at(-1)!;
    expect(landingPlan(s, ship, wish)[0]!.tile).toBe(wish);
    const after = run(s, { type: 'land', unitId: ship.id, target: wish });
    const landed = crew.filter((u) => find(after, u.id).pos !== at(3, 8));
    expect(landed).toHaveLength(Math.min(3, shore.length));
    expect(new Set(landed.map((u) => find(after, u.id).pos)).size).toBe(landed.length);
    expect(cargoOf(after, find(after, ship.id))).toHaveLength(3 - landed.length);
    for (const i of shore) expect(after.units.filter((u) => u.pos === i).length).toBeLessThanOrEqual(3);
  });

  test('die eigene Stadt geht vor, Felder neben Feinden kommen zuletzt', () => {
    const s = islands();
    const ship = put(s, 'galley', 0, at(3, 8));
    put(s, 'warrior', 0, at(3, 8));
    const shore = neighbors(s.map, at(3, 8)).filter((i) => s.map.tiles[i]!.terrain === 'grass');
    const first = landingPlan(s, ship)[0]!.tile;
    // Ein Feind, der nur an das bisher beste Feld grenzt.
    const foe = neighbors(s.map, first).find((i) => s.map.tiles[i]!.terrain === 'grass' && !shore.includes(i) && shore.some((o) => o !== first && !neighbors(s.map, o).includes(i)))!;
    put(s, 'warrior', 1, foe);
    const second = landingPlan(s, ship)[0]!.tile;
    expect(second).not.toBe(first);
    const city = found(s, 0, first);
    expect(landingPlan(s, find(s, ship.id))[0]!.tile).toBe(city.pos);
  });

  test('im Frieden landet niemand in fremdem Gebiet', () => {
    const s = islands();
    const ship = put(s, 'galley', 0, at(3, 8));
    put(s, 'warrior', 0, at(3, 8));
    const city = found(s, 1, at(3, 10));
    // Das ganze Ufer ist fremd, das Schiff liegt davor.
    for (const i of neighbors(s.map, at(3, 8))) if (s.map.tiles[i]!.terrain === 'grass') s.map.tiles[i]!.city = city.id;
    delete s.map.tiles[at(3, 8)]!.city;
    expect(landingPlan(s, ship)).toHaveLength(1);
    s.relations[0]!.war = false;
    expect(landingPlan(s, ship)).toEqual([]);
    expect(why(s, { type: 'land', unitId: ship.id })).toBe('Hier kann niemand an Land gehen.');
  });

  test('das Schiff fährt nur, wohin auch die Ladung passt, und im Hafen steigt sie aus', () => {
    const s = islands();
    const city = found(s, 0, at(3, 4));
    const ship = put(s, 'galley', 0, at(3, 5));
    const troops = [0, 1].map(() => put(s, 'warrior', 0, at(3, 5)));
    put(s, 'archer', 0, city.pos);
    const extra = put(s, 'archer', 0, city.pos);
    expect(findPath(s, ship, city.pos)).toBeNull();
    s.units = s.units.filter((u) => u.id !== extra.id);
    const home = run(s, { type: 'moveUnit', unitId: ship.id, target: city.pos });
    expect(troops.map((u) => find(home, u.id))).toEqual(troops.map(() => expect.objectContaining({ pos: city.pos, moves: 0, resting: false })));
    // Aus dem Hafen läuft das Schiff ohne die Besatzung der Stadt aus.
    const next = run(home, { type: 'endTurn' });
    expect(cargoOf(next, find(next, ship.id))).toEqual([]);
  });

  test('wer selbst ein Ziel hat, bleibt nicht am Schiff hängen', () => {
    const s = islands();
    const ship = put(s, 'galley', 0, at(3, 6));
    const settler = put(s, 'settler', 0, at(3, 6));
    settler.goto = at(3, 9);
    expect(cargoOf(s, ship)).toEqual([]);
  });

  test('sinkt das Schiff, treiben die Truppen weiter und fragen nach Befehlen', () => {
    const s = islands();
    found(s, 1, at(3, 11));
    const ship = put(s, 'galley', 1, at(3, 6));
    const troop = put(s, 'warrior', 1, at(3, 6));
    Object.assign(ship, { hp: 1 });
    troop.resting = true;
    const own = put(s, 'galley', 0, at(3, 7));
    const after = run(s, { type: 'attack', unitId: own.id, target: at(3, 6) });
    expect(after.units.some((u) => u.id === ship.id)).toBe(false);
    expect(find(after, troop.id)).toMatchObject({ pos: at(3, 6), resting: false });
  });
});
