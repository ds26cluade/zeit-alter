import { describe, expect, test } from 'vitest';
import { CIVS } from '../src/data/civs';
import type { UnitTypeId } from '../src/data/units';
import { attackOptions, cityTargets, damageRange, openPromotions } from '../src/engine/combat';
import { applyCommand } from '../src/engine/commands';
import type { Command } from '../src/engine/commands';
import type { GameEvent } from '../src/engine/events';
import { cityYields } from '../src/engine/city';
import { distance } from '../src/engine/hex';
import { newGame } from '../src/engine/newGame';
import { findPath, reachableTiles } from '../src/engine/path';
import { techCost } from '../src/engine/research';
import { SAVE_VERSION, moveCost, playerYields, relation } from '../src/engine/state';
import type { GameState } from '../src/engine/state';
import { addUnit } from '../src/engine/units';
import { parseSave } from '../src/engine/validate';

const W = 20;
/** Offenes Grasland mit zwei Völkern, die sich kennen. */
function field(war = true): GameState {
  const tiles = Array.from({ length: W * 9 }, () => ({ terrain: 'grass' as const }));
  return {
    version: SAVE_VERSION, difficulty: 'normal', world: 'continent', length: 'short', seed: 0, rng: 5, turn: 30, nextId: 1, units: [], cities: [], routes: [], spies: [], offers: [], humans: [0], outcome: null,
    map: { width: W, height: 9, tiles },
    relations: [{ a: 0, b: 1, met: true, war, since: 20, truce: 0 }],
    players: (['rome', 'egypt'] as const).map((civ) => ({ civ, techs: [], research: null, science: 0, gold: 0, founded: 0, explored: tiles.map(() => 1) })),
  };
}
const at = (row: number, col: number) => row * W + col;
const put = (s: GameState, type: UnitTypeId, owner: number, pos: number) => addUnit(s, type, owner, pos);
function city(s: GameState, owner: number, pos: number) {
  const u = put(s, 'settler', owner, pos);
  const r = applyCommand(s, owner, { type: 'foundCity', unitId: u.id });
  if (!r.ok) throw new Error(r.reason);
  Object.assign(s, r.state);
  return s.cities.at(-1)!;
}
function run(s: GameState, cmd: Command, player = 0): { state: GameState; events: GameEvent[] } {
  const r = applyCommand(s, player, cmd);
  if (!r.ok) throw new Error(r.reason);
  return r;
}
const refuse = (s: GameState, cmd: Command, player = 0): string => {
  const r = applyCommand(s, player, cmd);
  if (r.ok) throw new Error('Befehl wurde angenommen');
  return r.reason;
};

describe('Kampf', () => {
  test('gleich starke Einheiten fügen sich je rund 30 Schaden zu, innerhalb der Vorschau', () => {
    for (let seed = 0; seed < 40; seed++) {
      const s = field();
      s.rng = seed;
      const a = put(s, 'warrior', 0, at(4, 5));
      const b = put(s, 'warrior', 1, at(4, 6));
      const plan = attackOptions(s, a).get(b.pos)!;
      expect(damageRange(plan.dealt)).toEqual([26, 35]);
      const { state } = run(s, { type: 'attack', unitId: a.id, target: b.pos });
      for (const u of state.units) {
        expect(100 - u.hp).toBeGreaterThanOrEqual(25);
        expect(100 - u.hp).toBeLessThanOrEqual(35);
      }
      expect(state.units[0]).toMatchObject({ moves: 0, xp: 5 });
    }
  });

  test('derselbe Spielstand liefert denselben Kampf', () => {
    const s = field();
    const a = put(s, 'warrior', 0, at(4, 5));
    put(s, 'warrior', 1, at(4, 6));
    const cmd: Command = { type: 'attack', unitId: a.id, target: at(4, 6) };
    expect(run(JSON.parse(JSON.stringify(s)), cmd)).toEqual(run(s, cmd));
  });

  test('Fernkämpfer treffen über zwei Felder ohne Gegenschaden und rücken nicht vor', () => {
    const s = field();
    const a = put(s, 'archer', 0, at(4, 5));
    const b = put(s, 'warrior', 1, at(4, 7));
    b.hp = 5;
    const { state } = run(s, { type: 'attack', unitId: a.id, target: b.pos });
    expect(state.units).toHaveLength(1);
    expect(state.units[0]).toMatchObject({ pos: at(4, 5), hp: 100 });
  });

  test('Nahkämpfer ziehen heran und rücken nach dem Sieg vor', () => {
    const s = field();
    const a = put(s, 'horseman', 0, at(4, 4));
    put(s, 'warrior', 1, at(4, 6)).hp = 5;
    const { state, events } = run(s, { type: 'attack', unitId: a.id, target: at(4, 6) });
    expect(events.filter((e) => e.type === 'step')).toHaveLength(2);
    expect(state.units).toHaveLength(1);
    expect(state.units[0]!.pos).toBe(at(4, 6));
  });

  test('Hügel, Verschanzen und Speer gegen Reiter helfen', () => {
    const s = field();
    const a = put(s, 'horseman', 0, at(4, 5));
    const b = put(s, 'spearman', 1, at(4, 6));
    const plain = attackOptions(s, a).get(b.pos)!;
    s.map.tiles[b.pos]!.terrain = 'hill';
    const hill = attackOptions(s, a).get(b.pos)!;
    b.dug = 2;
    const dug = attackOptions(s, a).get(b.pos)!;
    expect(hill.dealt).toBeCloseTo(plain.dealt * Math.exp(-0.12));
    expect(dug.dealt).toBeCloseTo(plain.dealt * Math.exp(-0.36));
    b.type = 'warrior';
    expect(attackOptions(s, a).get(b.pos)!.dealt).toBeGreaterThan(dug.dealt * 1.4);
  });

  test('im Frieden, außer Reichweite oder ungesehen geht kein Angriff', () => {
    const s = field(false);
    const a = put(s, 'warrior', 0, at(4, 5));
    put(s, 'warrior', 1, at(4, 6));
    expect(refuse(s, { type: 'attack', unitId: a.id, target: at(4, 6) })).toMatch(/Reichweite/);
    s.relations[0]!.war = true;
    s.units[1]!.pos = at(4, 9);
    expect(refuse(s, { type: 'attack', unitId: a.id, target: at(4, 9) })).toMatch(/Reichweite/);
  });

  test('Zivilisten werden erbeutet, Siedler werden dabei zu Arbeitern', () => {
    const s = field();
    const a = put(s, 'warrior', 0, at(4, 5));
    put(s, 'settler', 1, at(4, 6));
    city(s, 1, at(4, 15));
    const { state } = run(s, { type: 'attack', unitId: a.id, target: at(4, 6) });
    expect(state.units).toHaveLength(2);
    expect(state.units.every((u) => u.owner === 0 && u.pos === at(4, 6))).toBe(true);
    expect(state.units[1]!.type).toBe('worker');
  });

  test('Erfahrung bringt Beförderungen, jede höchstens einmal', () => {
    let s = field();
    const a = put(s, 'warrior', 0, at(4, 5));
    a.xp = 45;
    expect(openPromotions(a)).toBe(2);
    s = run(s, { type: 'promote', unitId: a.id, promotion: 'attack' }).state;
    expect(refuse(s, { type: 'promote', unitId: a.id, promotion: 'attack' })).toBeTruthy();
    s = run(s, { type: 'promote', unitId: a.id, promotion: 'healing' }).state;
    expect(openPromotions(s.units[0]!)).toBe(0);
  });

  test('ruhende Einheiten heilen und verschanzen sich, ziehende nicht', () => {
    let s = field(false);
    city(s, 0, at(1, 1));
    const a = put(s, 'warrior', 0, at(4, 5));
    const b = put(s, 'warrior', 0, at(6, 5));
    a.hp = b.hp = 50;
    s = run(s, { type: 'restUnit', unitId: a.id }).state;
    s = run(s, { type: 'moveUnit', unitId: b.id, target: at(6, 6) }).state;
    s = run(s, { type: 'endTurn' }).state;
    expect(s.units.map((u) => [u.hp, u.dug])).toEqual([[60, 1], [50, 0]]);
  });
});

describe('Städte im Krieg', () => {
  test('schießen einmal je Runde, sonst von selbst am Rundenende', () => {
    const s = field();
    const c = city(s, 0, at(4, 5));
    put(s, 'catapult', 1, at(4, 7));
    expect([...cityTargets(s, c).keys()]).toEqual([at(4, 7)]);
    const shot = run(s, { type: 'cityAttack', cityId: c.id, target: at(4, 7) }).state;
    expect(shot.units[0]!.hp).toBeLessThan(100);
    expect(refuse(shot, { type: 'cityAttack', cityId: c.id, target: at(4, 7) })).toMatch(/schon geschossen/);
    expect(run(s, { type: 'endTurn' }).events.some((e) => e.type === 'combat' && e.attacker.city === c.id)).toBe(true);
  });

  test('Fernkampf nimmt keine Stadt ein, Nahkampf schon', () => {
    const s = field();
    city(s, 1, at(4, 6));
    const second = city(s, 1, at(4, 12));
    const target = s.cities[0]!;
    Object.assign(target, { hp: 1, pop: 5, buildings: ['palace', 'granary', 'walls', 'agency'] });
    const archer = put(s, 'archer', 0, at(4, 4));
    const sword = put(s, 'swordsman', 0, at(3, 5));
    let r = run(s, { type: 'attack', unitId: archer.id, target: target.pos });
    expect(r.state.cities[0]).toMatchObject({ owner: 1, hp: 0 });
    r = run(r.state, { type: 'attack', unitId: sword.id, target: target.pos });
    expect(r.state.cities[0]).toMatchObject({ owner: 0, pop: 3, buildings: ['palace', 'granary'], capitalOf: 1, build: null });
    expect(r.state.cities.find((c) => c.id === second.id)!.buildings).toContain('palace');
    expect(r.state.units.find((u) => u.id === sword.id)!.pos).toBe(target.pos);
    expect(r.state.outcome).toEqual({ reason: 'conquest', player: 0 });
  });

  test('wer die letzte Stadt verliert, scheidet aus und der Mensch verliert die Partie', () => {
    const s = field();
    city(s, 1, at(4, 15));
    const c = city(s, 0, at(4, 6));
    c.hp = 1;
    put(s, 'warrior', 0, at(8, 1));
    const enemy = put(s, 'swordsman', 1, at(4, 5));
    const { state, events } = run(s, { type: 'attack', unitId: enemy.id, target: c.pos }, 1);
    expect(state.outcome).toEqual({ reason: 'eliminated', player: 1 });
    expect(state.units.every((u) => u.owner === 1)).toBe(true);
    expect(events.at(-1)).toEqual({ type: 'gameOver' });
  });
});

describe('Krieg und Frieden', () => {
  test('fremdes Gebiet ist nur im Krieg betretbar', () => {
    const s = field(false);
    const c = city(s, 1, at(4, 10));
    const u = put(s, 'horseman', 0, at(4, 7));
    const inside = at(4, 9);
    expect(findPath(s, u, inside)).toBeNull();
    expect(reachableTiles(s, u).has(inside)).toBe(false);
    s.relations[0]!.war = true;
    expect(findPath(s, u, inside)).not.toBeNull();
    // Friedensschluss: Wer noch im fremden Land steht, darf hinaus.
    u.pos = inside;
    s.relations[0]!.war = false;
    expect(findPath(s, u, at(4, 7))).not.toBeNull();
    expect(findPath(s, u, c.pos)).toBeNull();
  });

  test('Kriegserklärung braucht Bekanntschaft und achtet den Friedensvertrag', () => {
    const s = field(false);
    s.relations[0]!.met = false;
    expect(refuse(s, { type: 'declareWar', on: 1 })).toMatch(/kennt/);
    Object.assign(s.relations[0]!, { met: true, truce: 35 });
    expect(refuse(s, { type: 'declareWar', on: 1 })).toMatch(/Runde 35/);
    s.relations[0]!.truce = 30;
    expect(relation(run(s, { type: 'declareWar', on: 1 }).state, 1, 0)).toMatchObject({ war: true, since: 30 });
  });

  test('ein schwaches Volk nimmt Frieden an, ein überlegenes lehnt ab', () => {
    const s = field();
    put(s, 'knight', 0, at(4, 5));
    put(s, 'warrior', 1, at(8, 15));
    const peace = run(s, { type: 'makePeace', with: 1 }).state;
    expect(relation(peace, 0, 1)).toMatchObject({ war: false, truce: 40 });
    s.units[0]!.owner = 1;
    expect(refuse(s, { type: 'makePeace', with: 1 })).toMatch(/lehnen ab/);
    s.offers = [{ by: 1, to: 0, turn: s.turn }];
    expect(relation(run(s, { type: 'makePeace', with: 1 }).state, 0, 1)!.war).toBe(false);
  });

  test('der Bau der Sternwarte wird allen bekannt', () => {
    const s = field(false);
    s.relations[0]!.met = false;
    const c = city(s, 1, at(4, 15));
    s.players[1]!.techs = ['astronomie'];
    s.players[0]!.explored.fill(0);
    const { state, events } = run(s, { type: 'setBuild', cityId: c.id, item: 'observatory' }, 1);
    expect(events).toContainEqual({ type: 'goalStarted', player: 1, cityId: c.id });
    expect(state.players[0]!.explored[c.pos]).toBe(1);
    expect(relation(state, 0, 1)!.met).toBe(true);
  });
});

test('Volksvorteile', () => {
  const s = field();
  const farm = { terrain: 'grass', improvement: 'farm' } as const;
  expect(playerYields(s.players[1]!, farm).gold).toBe(playerYields(s.players[0]!, farm).gold + 1);
  const wood = { terrain: 'grass', forest: true } as const;
  expect(moveCost(wood, 'celts')).toBe(1);
  expect(moveCost(wood, 'rome')).toBe(2);
  expect(playerYields({ ...s.players[0]!, civ: 'celts' }, wood).gold).toBe(playerYields(s.players[0]!, wood).gold + 1);
  const greek = { ...s.players[0]!, civ: 'greece' as const, techs: ['ackerbau' as const] };
  expect(techCost(greek, 'waehrung')).toBe(Math.round((techCost(s.players[0]!, 'waehrung') * 2) / 3));
  greek.techs.push('eisen' as never);
  expect(techCost(greek, 'waehrung')).toBe(techCost(s.players[0]!, 'waehrung'));
  expect(new Set(Object.values(CIVS).map((c) => c.token)).size).toBe(4);
});

test('mehrere Völker starten weit auseinander', () => {
  for (let seed = 1; seed <= 60; seed++) {
    const s = newGame(seed, { civ: 'celts', rivals: 3 });
    expect(new Set(s.players.map((p) => p.civ)).size).toBe(4);
    const starts = s.units.filter((u) => u.type === 'settler').map((u) => u.pos);
    starts.forEach((a, k) => starts.slice(k + 1).forEach((b) => expect(distance(s.map, a, b)).toBeGreaterThanOrEqual(8)));
  }
});

test('Spielstände aus Etappe 2 laufen ohne Gegner weiter', () => {
  let s = newGame(9);
  s = run(s, { type: 'foundCity', unitId: s.units[0]!.id }).state;
  const old = JSON.parse(JSON.stringify(s));
  old.version = 2;
  delete old.relations;
  delete old.offers;
  delete old.difficulty;
  for (const p of old.players) {
    delete p.civ;
    p.name = 'Rom';
  }
  for (const u of old.units) for (const k of ['xp', 'promotions', 'dug', 'acted']) delete u[k];
  for (const c of old.cities) for (const k of ['hp', 'fired', 'hit', 'capitalOf']) delete c[k];
  const loaded = parseSave(JSON.stringify(old))!;
  expect(loaded).toMatchObject({ version: SAVE_VERSION, turn: s.turn, relations: [] });
  expect(loaded.cities[0]).toMatchObject({ hp: 200, capitalOf: 0 });
  expect(run(loaded, { type: 'endTurn' }).state.outcome).toBeNull();
});

test('Spielstände aus Etappe 3 laufen auf Normal weiter', () => {
  const s = newGame(9, { civ: 'greece', rivals: 2, difficulty: 'normal' });
  const { difficulty, ...old } = s;
  expect(difficulty).toBe('normal');
  expect(parseSave(JSON.stringify({ ...old, version: 3 }))).toEqual(s);
});

test('der Schwierigkeitsgrad ändert nur die Erträge der Computervölker', () => {
  const yields = (['easy', 'normal', 'hard'] as const).map((difficulty) => {
    const s = field(false);
    s.difficulty = difficulty;
    city(s, 0, at(4, 4));
    city(s, 1, at(4, 15));
    for (const c of s.cities) c.pop = 10;
    return s.cities.map((c) => cityYields(s, c));
  });
  const [easy, normal, hard] = yields.map((y) => y[1]!);
  expect(new Set(yields.map((y) => JSON.stringify(y[0]))).size).toBe(1);
  expect(easy!.science).toBe(Math.round(normal!.science * 0.8));
  expect(hard!.science).toBe(Math.round(normal!.science * 1.15));
  expect(easy!.surplus).toBe(normal!.surplus);
});

test('auch auf Leicht produziert jede Computerstadt etwas', () => {
  const s = field(false);
  s.difficulty = 'easy';
  expect(cityYields(s, city(s, 1, at(4, 15))).production).toBeGreaterThan(0);
});

test('beschädigte Spielstände werden abgelehnt', () => {
  const good = newGame(3, { civ: 'rome', rivals: 2 });
  expect(parseSave(JSON.stringify(good))).toEqual(good);
  for (const spoil of [
    (s: GameState) => { s.units[0]!.owner = 3; },
    (s: GameState) => { s.relations.pop(); },
    (s: GameState) => { s.players[1]!.civ = 'atlantis' as never; },
    (s: GameState) => { s.outcome = { reason: 'conquest', player: 9 }; },
  ]) {
    const bad = structuredClone(good);
    spoil(bad);
    expect(parseSave(JSON.stringify(bad))).toBeNull();
  }
});
