import { describe, expect, test } from 'vitest';
import { suggestBuild, suggestMission } from '../src/ai/advisor';
import { MISSIONS } from '../src/data/missions';
import type { MissionId } from '../src/data/missions';
import { buildCost, buildObstacle, playerIncome } from '../src/engine/city';
import { applyCommand } from '../src/engine/commands';
import type { GameEvent } from '../src/engine/commands';
import { mood, moodParts } from '../src/engine/mood';
import { newGame } from '../src/engine/newGame';
import { AGENCY_PERCENT, GUARD_PERCENT, SPY_TRAVEL, advanceSpies, missionChance, spyLimit, stealable } from '../src/engine/spies';
import { SAVE_VERSION } from '../src/engine/state';
import type { City, GameState, Spy } from '../src/engine/state';
import { addUnit } from '../src/engine/units';
import { parseSave } from '../src/engine/validate';
import { visibleTiles } from '../src/engine/visibility';
import { must } from './autoplay';

const W = 40;
/** Zwei Völker, die sich kennen, mit je einer Stadt auf Grasland. */
function meadow(): GameState {
  const s = newGame(1, { civ: 'rome', rivals: 1 });
  s.units = [];
  s.map.tiles = s.map.tiles.map(() => ({ terrain: 'grass' as const }));
  s.turn = 40;
  const [a, b] = [addUnit(s, 'settler', 0, 13 * W + 10), addUnit(s, 'settler', 1, 13 * W + 25)];
  let n = must(s, { type: 'foundCity', unitId: a.id });
  const r = applyCommand(n, 1, { type: 'foundCity', unitId: b.id });
  if (!r.ok) throw new Error(r.reason);
  n = r.state;
  Object.assign(n.relations[0]!, { met: true, since: n.turn });
  n.players[0]!.explored = n.players[0]!.explored.map(() => 1);
  return n;
}
function spy(s: GameState, owner = 0, change: Partial<Spy> = {}): Spy {
  const x: Spy = { id: s.nextId++, owner, city: null, mission: null, arrived: false, left: 0, ...change };
  s.spies.push(x);
  return x;
}
const there = (s: GameState): City => s.cities[1]!;
/** Spion, dessen Versuch in dieser Runde endet. */
const ready = (s: GameState, mission: MissionId): Spy => spy(s, 0, { city: there(s).id, mission, arrived: true, left: 1 });
/** Wiederholt denselben Stand mit anderem Zufall, bis das Ereignis eintritt. */
function until(s: GameState, test: (e: GameEvent) => boolean): { state: GameState; events: GameEvent[] } {
  for (let rng = 0; rng < 200; rng++) {
    const state = structuredClone(s);
    state.rng = rng * 7919;
    const events: GameEvent[] = [];
    advanceSpies(state, events);
    if (events.some(test)) return { state, events };
  }
  throw new Error('Ereignis tritt nie ein');
}
const done = (e: GameEvent) => e.type === 'spyDone';

describe('Spione', () => {
  test('reisen, zeigen nach der Ankunft die Stadt und arbeiten dann', () => {
    let s = meadow();
    const x = spy(s);
    s = must(s, { type: 'sendSpy', spyId: x.id, cityId: there(s).id, mission: 'gold' });
    expect(s.spies[0]).toMatchObject({ arrived: false, left: SPY_TRAVEL });
    expect(visibleTiles(s, 0).has(there(s).pos)).toBe(false);
    const events: GameEvent[] = [];
    for (let k = 0; k < SPY_TRAVEL; k++) advanceSpies(s, events);
    expect(events).toEqual([{ type: 'spyArrived', owner: 0, cityId: there(s).id }]);
    expect(s.spies[0]).toMatchObject({ arrived: true, left: MISSIONS.gold.rounds });
    expect(visibleTiles(s, 0).has(there(s).pos)).toBe(true);
    // Ein neuer Auftrag in derselben Stadt braucht keine Reise, derselbe Auftrag beginnt nicht von vorn.
    s.spies[0]!.left = 2;
    expect(must(s, { type: 'sendSpy', spyId: x.id, cityId: there(s).id, mission: 'gold' }).spies[0]!.left).toBe(2);
    expect(must(s, { type: 'sendSpy', spyId: x.id, cityId: there(s).id, mission: 'sabotage' }).spies[0]).toMatchObject({ arrived: true, left: MISSIONS.sabotage.rounds });
    expect(must(s, { type: 'recallSpy', spyId: x.id }).spies[0]).toMatchObject({ city: null, mission: null, arrived: false });
  });

  test('stehlen Gold, das dem Opfer fehlt, aber nie mehr, als es hat', () => {
    const s = meadow();
    ready(s, 'gold');
    s.players[0]!.gold = 0;
    s.players[1]!.gold = 7.5;
    const { state } = until(s, done);
    expect(state.players.map((p) => p.gold)).toEqual([7, 0.5]);
  });

  test('stehlen die wertvollste Technologie, die schon erforschbar ist', () => {
    const s = meadow();
    s.players[1]!.techs = ['ackerbau', 'toepferei', 'schrift', 'bergbau'];
    s.players[0]!.research = 'bergbau';
    s.players[0]!.science = 9;
    expect(stealable(s, 0, 1)).toBe('bergbau');
    ready(s, 'research');
    const { state, events } = until(s, done);
    expect(state.players[0]).toMatchObject({ techs: ['ackerbau', 'bergbau'], research: null, science: 9 });
    expect(state.players[1]!.techs).toContain('bergbau');
    expect(events).toContainEqual({ type: 'techDone', player: 0, tech: 'bergbau' });
  });

  test('beobachten nur noch, wenn es nichts mehr zu stehlen gibt', () => {
    const s = meadow();
    const x = ready(s, 'research');
    expect(applyCommand(s, 0, { type: 'sendSpy', spyId: spy(s).id, cityId: there(s).id, mission: 'research' }).ok).toBe(false);
    const events: GameEvent[] = [];
    advanceSpies(s, events);
    expect(x.mission).toBe('watch');
    expect(events).toEqual([{ type: 'spyIdle', owner: 0, spyId: x.id, cityId: there(s).id }]);
  });

  test('Sabotage zerstört die halbe Produktion, höchstens 50', () => {
    for (const [before, after] of [[60, 30], [500, 450]] as const) {
      const s = meadow();
      there(s).production = before;
      ready(s, 'sabotage');
      expect(there(until(s, done).state).production).toBe(after);
    }
  });

  test('Unruhe senkt die Zufriedenheit für einige Runden', () => {
    const s = meadow();
    const before = mood(s, there(s));
    ready(s, 'unrest');
    const { state } = until(s, done);
    expect(mood(state, there(state))).toBe(before - 3);
    expect(moodParts(state, there(state))).toContainEqual(['agitation', -3]);
    state.turn += 8;
    expect(mood(state, there(state))).toBe(before);
  });

  test('scheitern an Palast und fremden Spionen öfter', () => {
    const s = meadow();
    there(s).buildings = [];
    const base = missionChance(s, there(s), 'gold');
    expect(base).toBe(MISSIONS.gold.chance);
    for (const guards of [1, 2, 2]) {
      spy(s, 1);
      expect(missionChance(s, there(s), 'gold')).toBe(base - guards * GUARD_PERCENT);
    }
    // Wer selbst unterwegs ist, bewacht niemanden.
    for (const x of s.spies) Object.assign(x, { city: s.cities[0]!.id, mission: 'watch' });
    expect(missionChance(s, there(s), 'gold')).toBe(base);
    there(s).buildings = ['palace'];
    expect(missionChance(s, there(s), 'gold')).toBeLessThan(base);
  });

  test('Aufgeflogene Spione sind verloren und beenden den Friedensvertrag, nicht den Frieden', () => {
    const s = meadow();
    s.relations[0]!.truce = s.turn + 10;
    ready(s, 'sabotage');
    const caught = until(s, (e) => e.type === 'spyFailed' && e.caught).state;
    expect(caught.spies).toEqual([]);
    expect(caught.relations[0]).toMatchObject({ truce: s.turn, war: false });
    const escaped = until(s, (e) => e.type === 'spyFailed' && !e.caught).state;
    expect(escaped.spies[0]).toMatchObject({ mission: 'sabotage', left: MISSIONS.sabotage.rounds });
    expect(escaped.relations[0]!.truce).toBe(s.turn + 10);
  });

  test('scheitern an einem Geheimdienst meist und fliegen dann fast immer auf', () => {
    const s = meadow();
    there(s).buildings = [];
    ready(s, 'gold');
    const count = () => {
      const n = { done: 0, caught: 0, escaped: 0 };
      for (let rng = 0; rng < 1000; rng++) {
        const state = structuredClone(s);
        state.rng = rng * 7919;
        const events: GameEvent[] = [];
        advanceSpies(state, events);
        const e = events[0]!;
        n[e.type === 'spyFailed' ? (e.caught ? 'caught' : 'escaped') : 'done']++;
      }
      return n;
    };
    const open = count();
    there(s).buildings = ['agency'];
    expect(missionChance(s, there(s), 'gold')).toBe(MISSIONS.gold.chance - AGENCY_PERCENT);
    const guarded = count();
    // Ohne: 70 % gelingen, 15 % fliegen auf. Mit: 30 % gelingen, 63 % fliegen auf.
    expect(Math.abs(open.done - 700)).toBeLessThan(50);
    expect(Math.abs(open.caught - 150)).toBeLessThan(50);
    expect(Math.abs(guarded.done - 300)).toBeLessThan(50);
    expect(Math.abs(guarded.caught - 630)).toBeLessThan(50);
    // Andere Städte desselben Volkes schützt er nicht.
    expect(missionChance(s, { ...there(s), id: 99, buildings: [] }, 'gold')).toBe(MISSIONS.gold.chance);
  });

  test('Ein Geheimdienst kostet jede Runde Gold, wird mit jedem weiteren teurer und geht bei der Eroberung verloren', () => {
    const s = meadow();
    const [c] = s.cities;
    s.players[0]!.civ = 'celts';
    expect(buildObstacle(s, c!, 'agency')).toBe('Technologie fehlt');
    s.players[0]!.techs.push('bildung');
    expect(buildObstacle(s, c!, 'agency')).toBeNull();
    expect(buildCost(s, c!, 'agency')).toBe(160);
    const before = playerIncome(s, 0).gold;
    c!.buildings.push('agency');
    expect(playerIncome(s, 0).gold).toBe(before - 4);
    const second = { ...structuredClone(c!), id: 77, pos: 5, buildings: [] };
    s.cities.push(second);
    expect(buildCost(s, second, 'agency')).toBe(200);
    // Fremde Geheimdienste zählen nicht mit.
    there(s).buildings.push('agency');
    expect(buildCost(s, second, 'agency')).toBe(200);
  });

  test('gehen nur in bekannte fremde Städte und hören nur auf ihr Volk', () => {
    const s = meadow();
    const x = spy(s);
    const send = (player: number, city: City) => applyCommand(s, player, { type: 'sendSpy', spyId: x.id, cityId: city.id, mission: 'watch' }).ok;
    expect(send(0, there(s))).toBe(true);
    expect(send(0, s.cities[0]!)).toBe(false);
    expect(send(1, s.cities[0]!)).toBe(false);
    s.players[0]!.explored[there(s).pos] = 0;
    expect(send(0, there(s))).toBe(false);
    s.players[0]!.explored[there(s).pos] = 1;
    s.relations[0]!.met = false;
    expect(send(0, there(s))).toBe(false);
  });

  test('werden in Städten ausgebildet, je Zeitalter ab der Klassik einer', () => {
    let s = meadow();
    const [c] = s.cities;
    const build = (n: GameState) => applyCommand(n, 0, { type: 'setBuild', cityId: c!.id, item: 'spy' });
    expect(build(s).ok).toBe(false);
    s.players[0]!.techs.push('mathematik');
    expect(spyLimit(s, 0)).toBe(1);
    s = must(s, { type: 'setBuild', cityId: c!.id, item: 'spy' });
    s.cities[0]!.production = 50;
    s = must(s, { type: 'endTurn' });
    expect(s.spies).toMatchObject([{ owner: 0, city: null }]);
    expect(build(s).ok).toBe(false);
    s.players[0]!.techs.push('bildung');
    expect(build(s).ok).toBe(true);
  });

  test('Vorschläge: Wer am Sieg baut, wird sabotiert, und zwei Spione tun nicht dasselbe', () => {
    const s = meadow();
    const [a, b] = [spy(s), spy(s)];
    there(s).build = 'observatory';
    const plan = suggestMission(s, a)!;
    expect(plan).toMatchObject({ mission: 'sabotage', city: { id: there(s).id } });
    Object.assign(a, { city: there(s).id, mission: 'sabotage' });
    expect(suggestMission(s, b)!.mission).not.toBe('sabotage');
    expect(suggestBuild(s, s.cities[0]!)).not.toBe('spy');
  });

  test('ein Spielstand mit Spionen lässt sich laden, ein älterer bekommt keine', () => {
    const s = newGame(3, { civ: 'rome', rivals: 1 });
    const { spies: _, ...old } = s;
    expect(parseSave(JSON.stringify({ ...old, version: 8 }))).toEqual({ ...s, version: SAVE_VERSION });
    const m = newGame(3, { civ: 'rome', rivals: 1 });
    spy(m);
    expect(parseSave(JSON.stringify(m))).toEqual(m);
    m.spies[0]!.city = 999;
    expect(parseSave(JSON.stringify(m))).toBeNull();
  });
});
