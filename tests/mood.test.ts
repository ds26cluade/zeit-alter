import { describe, expect, test } from 'vitest';
import { suggestBuild } from '../src/ai/advisor';
import { cityYields, growthCost, turnsToGrow } from '../src/engine/city';
import { applyCommand } from '../src/engine/commands';
import type { GameEvent } from '../src/engine/commands';
import { mood, moodParts } from '../src/engine/mood';
import { newGame } from '../src/engine/newGame';
import { SAVE_VERSION } from '../src/engine/state';
import type { City, GameState } from '../src/engine/state';
import { addUnit } from '../src/engine/units';
import { parseSave } from '../src/engine/validate';
import { must } from './autoplay';

const W = 40;
/** Zwei Völker auf offenem Grasland mit je einer Stadt. */
function meadow({ war = false } = {}): GameState {
  const s = newGame(1, { civ: 'rome', rivals: 1 });
  s.units = [];
  s.map.tiles = s.map.tiles.map(() => ({ terrain: 'grass' as const }));
  s.turn = 40;
  const [a, b] = [addUnit(s, 'settler', 0, 13 * W + 10), addUnit(s, 'settler', 1, 13 * W + 20)];
  let n = must(s, { type: 'foundCity', unitId: a.id });
  const r = applyCommand(n, 1, { type: 'foundCity', unitId: b.id });
  if (!r.ok) throw new Error(r.reason);
  n = r.state;
  Object.assign(n.relations[0]!, { met: true, war, since: n.turn });
  n.cities[0]!.build = 'trade';
  return n;
}
const home = (s: GameState): City => s.cities[0]!;
const part = (s: GameState, reason: string) => moodParts(s, home(s)).find(([r]) => r === reason)?.[1] ?? 0;
function end(s: GameState): { state: GameState; events: GameEvent[] } {
  const events: GameEvent[] = [];
  return { state: must(s, { type: 'endTurn' }, events), events };
}

describe('Zufriedenheit', () => {
  test('setzt sich aus Grundwert, Palast, Gebäuden, Besatzung und Einwohnern zusammen', () => {
    const s = meadow();
    const c = home(s);
    c.pop = 6;
    expect(mood(s, c)).toBe(5 + 3 - 6);
    c.buildings.push('temple', 'theater');
    expect(mood(s, c)).toBe(5 + 3 - 6 + 5);
    addUnit(s, 'worker', 0, c.pos);
    expect(part(s, 'garrison')).toBe(0);
    addUnit(s, 'warrior', 0, c.pos);
    expect(part(s, 'garrison')).toBe(1);
  });

  test('ein Handelsweg hilft beiden Städten', () => {
    const s = meadow();
    s.routes = [{ city: home(s).id, to: s.cities[1]!.id, path: [s.cities[1]!.pos], raided: false }];
    for (const c of s.cities) expect(moodParts(s, c)).toContainEqual(['trade', 1]);
  });

  test('bei 0 endet das Wachstum ohne Unruhe, danach geht es sofort weiter', () => {
    let s = meadow();
    home(s).pop = 8;
    home(s).food = growthCost(8) - 1;
    expect(mood(s, home(s))).toBe(0);
    expect(turnsToGrow(s, home(s))).toBeNull();
    for (let k = 0; k < 4; k++) s = end(s).state;
    expect(home(s)).toMatchObject({ pop: 8, restless: false });
    expect(home(s).food).toBeLessThanOrEqual(growthCost(8));
    home(s).food = growthCost(8);
    home(s).buildings.push('theater');
    expect(home(end(s).state).pop).toBe(9);
  });

  test('ein voller Speicher und eine satte Stadt verlieren keine Einwohner', () => {
    let s = meadow();
    home(s).pop = 8;
    for (let k = 0; k < 30; k++) s = end(s).state;
    expect(home(s).pop).toBeGreaterThanOrEqual(8);
  });

  test('Unruhe kostet ein Viertel, ein Fest bringt ein Zehntel der Erträge', () => {
    const s = meadow();
    const c = home(s);
    Object.assign(c, { pop: 5, build: null });
    c.buildings.push('workshop', 'factory');
    const plain = { ...c, taken: s.turn, grace: 2 };
    expect(mood(s, plain)).toBe(2);
    // Gleiche Verteilung der Einwohner, nur die Stimmung ist anders.
    const base = cityYields(s, plain).production;
    expect(cityYields(s, { ...plain, grace: 3 }).production).toBeGreaterThan(base);
    expect(cityYields(s, { ...plain, grace: -1 }).production).toBeLessThan(base);
  });

  test('langer Krieg macht unzufrieden, Frieden hilft sofort', () => {
    const s = meadow({ war: true });
    expect(part(s, 'war')).toBe(0);
    s.turn += 15;
    expect(part(s, 'war')).toBe(-1);
    s.turn += 40;
    expect(part(s, 'war')).toBe(-2);
    s.relations[0]!.war = false;
    expect(part(s, 'war')).toBe(0);
  });

  test('Beginn und Ende der Unruhe werden je einmal gemeldet', () => {
    let s = meadow();
    home(s).pop = 8;
    home(s).taken = s.turn;
    const seen: string[] = [];
    for (let k = 0; k < 20; k++) {
      const r = end(s);
      s = r.state;
      seen.push(...r.events.filter((e) => e.type === 'unrest' || e.type === 'calm').map((e) => e.type));
    }
    expect(seen).toEqual(['unrest', 'calm']);
  });

  test('Eroberte Städte grollen, wer die eigene befreit, wird begrüßt', () => {
    const s = meadow({ war: true });
    const target = s.cities[1]!;
    const take = (state: GameState, by: number): GameState => {
      const c = state.cities[1]!;
      c.hp = 0;
      state.units = state.units.filter((u) => u.pos !== c.pos);
      const u = addUnit(state, 'swordsman', by, c.pos + 1);
      const r = applyCommand(state, by, { type: 'attack', unitId: u.id, target: c.pos });
      if (!r.ok) throw new Error(r.reason);
      return r.state;
    };
    // Eine zweite Stadt, damit die Ägypter im Spiel bleiben.
    const other = addUnit(s, 'settler', 1, target.pos + 6);
    const f = applyCommand(s, 1, { type: 'foundCity', unitId: other.id });
    if (!f.ok) throw new Error(f.reason);
    f.state.cities[1]!.capitalOf = null;
    const lost = take(f.state, 0);
    expect(lost.cities[1]).toMatchObject({ owner: 0, founder: 1, taken: lost.turn });
    expect(moodParts(lost, lost.cities[1]!)).toContainEqual(['conquest', -3]);
    lost.turn += 5;
    expect(moodParts(lost, lost.cities[1]!)).toContainEqual(['conquest', -2]);
    expect(take(lost, 1).cities[1]).toMatchObject({ owner: 1, taken: null });
  });

  test('der Vorschlag sorgt rechtzeitig für ein passendes Gebäude', () => {
    const s = meadow();
    s.turn = 110;
    const c = home(s);
    c.buildings.push('granary', 'library');
    s.players[0]!.techs.push('toepferei', 'schrift', 'bergbau', 'mauerwerk', 'waehrung');
    for (const i of [0, 1, 2]) addUnit(s, 'warrior', 0, c.pos + i);
    for (const i of [0, 1]) addUnit(s, 'worker', 0, c.pos + i);
    c.pop = 8;
    expect(mood(s, c)).toBe(1);
    expect(suggestBuild(s, c)).toBe('theater');
    c.pop = 4;
    expect(suggestBuild(s, c)).toBe('market');
  });
});

test('Partien aus der vorigen Fassung laufen ohne plötzliche Unruhe weiter', () => {
  const s = meadow({ war: true });
  s.turn = 100;
  home(s).pop = 14;
  const old = { ...s, version: 7, cities: s.cities.map(({ founder: _f, taken: _t, restless: _r, ...c }) => c) };
  const now = parseSave(JSON.stringify(old))!;
  expect(now.version).toBe(SAVE_VERSION);
  expect(mood(now, home(now))).toBe(0);
  expect(end(now).events.some((e) => e.type === 'unrest')).toBe(false);
  // Der Ausgleich bleibt beim nächsten Speichern erhalten und wächst nicht weiter.
  home(now).pop = 20;
  expect(parseSave(JSON.stringify(now))).toEqual(now);
});
