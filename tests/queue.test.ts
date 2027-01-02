import { describe, expect, test } from 'vitest';
import { applyCommand } from '../src/engine/commands';
import { parseCommand } from '../src/engine/parse';
import type { BuildId } from '../src/data/buildings';
import { newGame } from '../src/engine/newGame';
import type { City, GameState, Tile } from '../src/engine/state';
import { addUnit } from '../src/engine/units';
import { parseSave } from '../src/engine/validate';
import { must } from './autoplay';

const ROM = 13 * 40 + 8;
function land(): GameState {
  const s = newGame(1, { civ: 'egypt', rivals: 1 });
  s.units = [];
  s.map.tiles = s.map.tiles.map((): Tile => ({ terrain: 'grass' }));
  for (const [owner, pos] of [[0, ROM], [0, ROM + 5], [1, ROM + 20]] as const) {
    const { id } = addUnit(s, 'settler', owner, pos);
    const r = applyCommand(s, owner, { type: 'foundCity', unitId: id });
    if (!r.ok) throw new Error(r.reason);
    Object.assign(s, r.state);
  }
  s.players[0]!.techs.push('toepferei', 'bergbau', 'schrift', 'bronze', 'mauerwerk', 'waehrung');
  s.players[0]!.research = 'tierzucht';
  for (const c of s.cities) c.build = 'walls';
  s.cities[0]!.build = 'granary';
  return s;
}
const rome = (s: GameState): City => s.cities[0]!;
const queue = (s: GameState, items: BuildId[], k = 0) => applyCommand(s, 0, { type: 'setQueue', cityId: s.cities[k]!.id, items });
/** Der laufende Auftrag wird am Rundenende fertig. */
function finish(s: GameState): GameState {
  const n = structuredClone(s);
  rome(n).production = 1000;
  return must(n, { type: 'endTurn' });
}

describe('Bauliste', () => {
  test('nach dem laufenden Auftrag geht es der Reihe nach weiter', () => {
    let s = must(land(), { type: 'setQueue', cityId: rome(land()).id, items: ['library', 'walls'] });
    expect(rome(s).build).toBe('granary');
    expect(parseSave(JSON.stringify(s))).toEqual(s);
    s = finish(s);
    expect(rome(s)).toMatchObject({ build: 'library', queue: ['walls'] });
    s = finish(s);
    expect(rome(s).build).toBe('walls');
    expect(rome(s).queue).toBeUndefined();
    s = finish(s);
    expect(rome(s).build).toBeNull();
  });

  test('ohne laufenden Auftrag oder beim Verkauf von Waren beginnt sie sofort', () => {
    for (const build of [null, 'trade'] as const) {
      const s = land();
      rome(s).build = build;
      const n = must(s, { type: 'setQueue', cityId: rome(s).id, items: ['library', 'walls'] });
      expect(rome(n)).toMatchObject({ build: 'library', queue: ['walls'] });
    }
  });

  test('was gerade nicht geht, wartet und blockiert nichts', () => {
    const s = must(land(), { type: 'setQueue', cityId: rome(land()).id, items: ['settler', 'library'] });
    rome(s).pop = 1;
    const n = finish(s);
    expect(rome(n)).toMatchObject({ build: 'library', queue: ['settler'] });
  });

  test('doppelte, fehlende und entscheidende Vorhaben sind ausgeschlossen, Einheiten gehen mehrfach', () => {
    const s = land();
    expect(queue(s, ['warrior', 'warrior', 'warrior']).ok).toBe(true);
    for (const items of [['granary'], ['library', 'library'], ['university'], ['trade'], ['observatory'], Array(6).fill('warrior')] as BuildId[][]) expect(queue(s, items).ok).toBe(false);
  });

  test('wer ein geplantes Gebäude vorzieht, baut es nicht zweimal', () => {
    const s = must(land(), { type: 'setQueue', cityId: rome(land()).id, items: ['library', 'walls'] });
    const n = must(s, { type: 'setBuild', cityId: rome(s).id, item: 'library' });
    expect(rome(n)).toMatchObject({ build: 'library', queue: ['walls'] });
  });

  test('eine Stadt baut auf Wunsch selbst, aber erst nach der Liste', () => {
    let s = must(land(), { type: 'autoBuild', cityId: rome(land()).id, on: true });
    expect(rome(s).build).toBe('granary');
    s = must(s, { type: 'setQueue', cityId: rome(s).id, items: ['walls'] });
    s = finish(s);
    expect(rome(s).build).toBe('walls');
    for (let k = 0; k < 12; k++) {
      s = finish(s);
      expect(rome(s).build).not.toBeNull();
      expect(['settler', 'pioneer', 'spy', 'observatory']).not.toContain(rome(s).build);
    }
    expect(parseSave(JSON.stringify(s))).toEqual(s);
    s = must(s, { type: 'autoBuild', cityId: rome(s).id, on: false });
    expect(rome(s).auto).toBeUndefined();
  });

  test('alle eigenen Städte lassen sich auf einmal umstellen', () => {
    const s = must(land(), { type: 'autoBuild', cityId: rome(land()).id, on: true, all: true });
    expect(s.cities.map((c) => !!c.auto)).toEqual([true, true, false]);
  });

  test('der Mitspieler darf nur gültige Listen schicken', () => {
    expect(parseCommand({ type: 'setQueue', cityId: 1, items: ['library'] })).toEqual({ type: 'setQueue', cityId: 1, items: ['library'] });
    for (const items of [['quatsch'], 'library', Array(6).fill('warrior')]) expect(parseCommand({ type: 'setQueue', cityId: 1, items })).toBeNull();
    expect(parseCommand({ type: 'autoBuild', cityId: 1, on: 'ja' })).toBeNull();
  });

  test('eine eroberte Stadt beginnt ohne Liste', () => {
    const s = land();
    const foe = s.cities[2]!;
    Object.assign(foe, { queue: ['warrior'], auto: true, hp: 1 });
    Object.assign(s.relations[0]!, { met: true, war: true });
    s.players[0]!.explored.fill(1);
    const u = addUnit(s, 'swordsman', 0, foe.pos - 1);
    const n = must(s, { type: 'attack', unitId: u.id, target: foe.pos });
    expect(n.cities[2]).toMatchObject({ owner: 0, build: null });
    expect(n.cities[2]!.queue ?? n.cities[2]!.auto).toBeUndefined();
  });
});
