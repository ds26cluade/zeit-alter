import { describe, expect, test } from 'vitest';
import { suggestBase, suggestBuild } from '../src/ai/advisor';
import { TECH_IDS } from '../src/data/techs';
import type { UnitTypeId } from '../src/data/units';
import { hangarObstacle, planesAt, rebaseOptions } from '../src/engine/air';
import { buildObstacle } from '../src/engine/city';
import { attackOptions, cityStrength } from '../src/engine/combat';
import { applyCommand, playAutomatically } from '../src/engine/commands';
import type { Command } from '../src/engine/commands';
import type { GameEvent } from '../src/engine/events';
import { hasGarrison } from '../src/engine/mood';
import { newGame } from '../src/engine/newGame';
import { findPath } from '../src/engine/path';
import type { City, GameState } from '../src/engine/state';
import { addUnit } from '../src/engine/units';
import { parseSave } from '../src/engine/validate';

const W = 40;
const at = (x: number, y = 13) => y * W + x;

function run(s: GameState, cmd: Command, player = 0): { state: GameState; events: GameEvent[] } {
  const r = applyCommand(s, player, cmd);
  if (!r.ok) throw new Error(r.reason);
  return r;
}
const refusal = (s: GameState, cmd: Command, player = 0) => {
  const r = applyCommand(s, player, cmd);
  return r.ok ? null : r.reason;
};

/** Krieg auf Grasland: Rom mit zwei Flughäfen, Gegner in 6 Feldern Entfernung zur ersten Stadt. */
function war(): GameState {
  let s = newGame(1, { civ: 'rome', rivals: 1, length: 'epic' });
  s.units = [];
  s.map.tiles = s.map.tiles.map(() => ({ terrain: 'grass' as const }));
  for (const [owner, pos] of [[0, at(14)], [0, at(6)], [1, at(20)], [1, at(34)]] as const) {
    const { id } = addUnit(s, 'settler', owner, pos);
    s = run(s, { type: 'foundCity', unitId: id }, owner).state;
  }
  for (const p of s.players) Object.assign(p, { techs: [...TECH_IDS], explored: p.explored.map(() => 1) });
  for (const c of s.cities) Object.assign(c, { build: 'walls', buildings: [...c.buildings, 'airport'] });
  Object.assign(s.relations[0]!, { met: true, war: true });
  return s;
}
const put = (s: GameState, type: UnitTypeId, city: number, more = {}) => Object.assign(addUnit(s, type, s.cities[city]!.owner, s.cities[city]!.pos), more);
const unit = (s: GameState, id: number) => s.units.find((u) => u.id === id);
const hit = (c: City) => c.hp;

describe('Stationierung', () => {
  test('Flugzeuge brauchen einen Flughafen mit freiem Platz und lassen der Besatzung ihren', () => {
    const s = war();
    const home = s.cities[0]!;
    home.buildings = home.buildings.filter((b) => b !== 'airport');
    expect(buildObstacle(s, home, 'jetbomber')).toBe('braucht einen Flughafen');
    home.buildings.push('airport');
    expect(buildObstacle(s, home, 'jetbomber')).toBeNull();
    put(s, 'bomber', 0);
    const bare = cityStrength(s, home);
    expect(hasGarrison(s, home)).toBe(false);
    put(s, 'infantry', 0);
    expect(cityStrength(s, home)).toBeGreaterThan(bare);
    put(s, 'fighterplane', 0);
    expect(hangarObstacle(s, home)).toBe('Flughafen ist voll');
    expect(buildObstacle(s, home, 'jetbomber')).toBe('Flughafen ist voll');
  });

  test('ein fertiges Flugzeug steht auf dem Flughafen', () => {
    const s = war();
    Object.assign(s.cities[0]!, { build: 'jetfighter', production: 9000 });
    put(s, 'infantry', 0);
    expect(planesAt(run(s, { type: 'endTurn' }).state, at(14)).map((u) => u.type)).toEqual(['jetfighter']);
  });

  test('sie ziehen nicht über Land, sondern werden in eine andere eigene Stadt verlegt', () => {
    const s = war();
    const b = put(s, 'bomber', 0);
    expect(findPath(s, b, at(15))).toBeNull();
    expect(refusal(s, { type: 'moveUnit', unitId: b.id, target: at(15) })).toMatch(/verlegen/);
    expect(refusal(s, { type: 'moveUnit', unitId: b.id, target: at(20) })).toMatch(/eigene/);
    expect(rebaseOptions(s, b).map((c) => c.pos)).toEqual([at(6)]);
    const n = run(s, { type: 'moveUnit', unitId: b.id, target: at(6) }).state;
    expect(unit(n, b.id)).toMatchObject({ pos: at(6), moves: 0 });
    expect(refusal(n, { type: 'moveUnit', unitId: b.id, target: at(14) })).toMatch(/schon in der Luft/);
    expect(parseSave(JSON.stringify(n))).toEqual(n);
  });

  test('volle Flughäfen nehmen niemanden auf, auch Flugzeuge im Bau zählen', () => {
    const s = war();
    const b = put(s, 'bomber', 0);
    put(s, 'bomber', 1);
    s.cities[1]!.build = 'jetfighter';
    expect(refusal(s, { type: 'moveUnit', unitId: b.id, target: at(6) })).toMatch(/voll/);
  });

  test('fällt die Stadt, sind ihre Flugzeuge verloren', () => {
    const s = war();
    const b = put(s, 'bomber', 0);
    s.cities[0]!.hp = 1;
    const t = addUnit(s, 'heavytank', 1, at(15));
    const n = run(s, { type: 'attack', unitId: t.id, target: at(14) }, 1).state;
    expect(n.cities[0]!.owner).toBe(1);
    expect(unit(n, b.id)).toBeUndefined();
  });
});

describe('Luftangriff', () => {
  test('trifft Ziele in Reichweite, kehrt zurück und nimmt keine Stadt ein', () => {
    const s = war();
    const b = put(s, 'jetbomber', 0);
    s.cities[2]!.hp = 5;
    expect([...attackOptions(s, b).keys()]).toEqual([at(20)]);
    const n = run(s, { type: 'attack', unitId: b.id, target: at(20) }).state;
    expect(unit(n, b.id)).toMatchObject({ pos: at(14), moves: 0 });
    expect(n.cities[2]).toMatchObject({ owner: 1, hp: 0 });
    expect(attackOptions(n, unit(n, b.id)!).size).toBe(0);
  });

  test('Städte, Infanterie und Zerstörer schießen zurück, andere nicht', () => {
    const s = war();
    const b = put(s, 'bomber', 0);
    addUnit(s, 'infantry', 1, at(16));
    addUnit(s, 'rifleman', 1, at(16, 14));
    const plans = attackOptions(s, b);
    expect(plans.get(at(20))!.taken).toBeGreaterThan(0);
    expect(plans.get(at(16))!.taken).toBeGreaterThan(0);
    expect(plans.get(at(16, 14))!.taken).toBe(0);
  });

  test('ein Jäger fängt einmal je Runde ab, die Vorschau warnt nur vor sichtbaren', () => {
    const s = war();
    const [a, b] = [put(s, 'bomber', 0), put(s, 'bomber', 0)];
    const guard = put(s, 'fighterplane', 2);
    expect(attackOptions(s, a).get(at(20))!.interceptor).toBeNull();
    addUnit(s, 'scout', 0, at(18));
    expect(attackOptions(s, a).get(at(20))).toMatchObject({ interceptor: { id: guard.id } });
    const first = run(s, { type: 'attack', unitId: a.id, target: at(20) });
    const fights = first.events.filter((e) => e.type === 'combat');
    expect(fights.map((e) => e.type === 'combat' && !!e.intercepted)).toEqual([true, false]);
    expect(unit(first.state, a.id)!.hp).toBeLessThan(60);
    expect(unit(first.state, guard.id)).toMatchObject({ flown: true });
    expect(parseSave(JSON.stringify(first.state))).toEqual(first.state);
    const second = run(first.state, { type: 'attack', unitId: b.id, target: at(20) });
    expect(second.events.filter((e) => e.type === 'combat')).toHaveLength(1);
    expect(unit(run(second.state, { type: 'endTurn' }).state, guard.id)?.flown).toBeUndefined();
  });

  test('ein abgeschossener Bomber richtet am Ziel nichts mehr an', () => {
    const s = war();
    const a = put(s, 'bomber', 0, { hp: 20 });
    put(s, 'jetfighter', 2);
    const r = run(s, { type: 'attack', unitId: a.id, target: at(20) });
    expect(unit(r.state, a.id)).toBeUndefined();
    expect(hit(r.state.cities[2]!)).toBe(hit(s.cities[2]!));
  });

  test('angeschlagene und weit entfernte Jäger greifen nicht ein', () => {
    const s = war();
    const a = put(s, 'bomber', 0);
    put(s, 'fighterplane', 2, { hp: 40 });
    put(s, 'fighterplane', 3);
    expect(run(s, { type: 'attack', unitId: a.id, target: at(20) }).events.filter((e) => e.type === 'combat')).toHaveLength(1);
  });

  test('ein Gegner sieht ein Flugzeug nicht als Einheit vor der Stadt und plündert mit ihm nicht', () => {
    const s = war();
    put(s, 'fighterplane', 0);
    expect(attackOptions(s, addUnit(s, 'howitzer', 1, at(16))).get(at(14))!.target).toMatchObject({ pop: 1 });
  });
});

describe('Vorschläge', () => {
  test('im Krieg erst ein Flughafen, dann ein Jäger, dann ein Bomber', () => {
    const s = war();
    s.map.tiles.forEach((t) => { if (t.city !== undefined) t.improvement = 'farm'; });
    for (const pos of [at(14), at(6), at(13), at(7)]) addUnit(s, 'mechanized', 0, pos);
    const home = s.cities[0]!;
    const all = home.buildings;
    s.cities.forEach((c) => { if (c.owner === 0) c.buildings = c.buildings.filter((b) => b !== 'airport'); });
    for (const p of s.players) p.techs = p.techs.filter((t) => t !== 'raumfahrt');
    const extra = () => { for (let k = 0; k < 6; k++) addUnit(s, 'mechanized', 0, at(5 + k, 16)); };
    extra();
    expect(suggestBuild(s, home)).toBe('airport');
    home.buildings = all;
    expect(suggestBuild(s, home)).toBe('jetfighter');
    put(s, 'jetfighter', 0);
    expect(suggestBuild(s, home)).toBe('jetbomber');
  });

  test('Flugzeuge außer Reichweite sollen näher an den Feind', () => {
    const s = war();
    expect(suggestBase(s, put(s, 'bomber', 1))!.pos).toBe(at(14));
    expect(suggestBase(s, put(s, 'bomber', 0))).toBeNull();
  });

  test('Computervölker verlegen Flugzeuge und greifen mit ihnen an', () => {
    const s = war();
    const [near, far] = [put(s, 'jetbomber', 0), put(s, 'bomber', 1)];
    const r = playAutomatically(s, 0);
    expect(r.events.some((e) => e.type === 'combat' && e.attacker.unit === near.id)).toBe(true);
    expect(r.events.some((e) => e.type === 'step' && e.unitId === far.id && e.to === at(14))).toBe(true);
  });
});
