import { describe, expect, test } from 'vitest';
import { suggestBuild } from '../src/ai/advisor';
import { BUILDINGS, WONDER_IDS } from '../src/data/buildings';
import { buildObstacle, buyPrice, cityYields } from '../src/engine/city';
import { cityStrength } from '../src/engine/combat';
import { applyCommand } from '../src/engine/commands';
import type { GameEvent } from '../src/engine/commands';
import { mood } from '../src/engine/mood';
import { newGame } from '../src/engine/newGame';
import { fullMoves } from '../src/engine/sea';
import { hasWonder, score, wondersOf } from '../src/engine/state';
import type { City, GameState, Tile } from '../src/engine/state';
import { addUnit } from '../src/engine/units';
import { parseSave } from '../src/engine/validate';
import { must } from './autoplay';

const at = (x: number, y = 13) => y * 40 + x;
function land(): GameState {
  let s = newGame(1, { civ: 'greece', rivals: 1, length: 'epic' });
  s.units = [];
  s.map.tiles = s.map.tiles.map((): Tile => ({ terrain: 'grass' }));
  for (const [owner, pos] of [[0, at(8)], [0, at(13)], [1, at(28)]] as const) {
    const { id } = addUnit(s, 'settler', owner, pos);
    const r = applyCommand(s, owner, { type: 'foundCity', unitId: id });
    if (!r.ok) throw new Error(r.reason);
    s = r.state;
  }
  for (const c of s.cities) Object.assign(c, { build: 'barracks', pop: 3 });
  for (const p of s.players) Object.assign(p, { research: 'tierzucht', techs: ['ackerbau', 'bergbau', 'toepferei', 'schrift', 'mauerwerk', 'philosophie', 'mathematik', 'bronze'] });
  return s;
}
const [A, B, FOE] = [0, 1, 2];
const city = (s: GameState, k: number): City => s.cities[k]!;
function complete(s: GameState, k: number, item: City['build'], events: GameEvent[] = []): GameState {
  const n = structuredClone(s);
  Object.assign(city(n, k), { build: item, production: 2000 });
  return must(n, { type: 'endTurn' }, events);
}
const why = (s: GameState, k: number, item: City['build']) => buildObstacle(s, city(s, k), item!);

describe('Weltwunder', () => {
  test('jedes gibt es nur einmal, und ein Volk baut es nur an einem Ort', () => {
    const s = land();
    expect(why(s, A, 'pyramids')).toBeNull();
    const busy = must(s, { type: 'setBuild', cityId: city(s, A).id, item: 'pyramids' });
    expect(why(busy, B, 'pyramids')).toBe(`im Bau in ${city(s, A).name}`);
    expect(buyPrice(busy, city(busy, A))).toBeNull();
    const n = complete(s, A, 'pyramids');
    expect(hasWonder(n, 0, 'pyramids')).toBe(true);
    expect(why(n, B, 'pyramids')).toBe(`steht schon in ${city(s, A).name}`);
    expect(why(n, FOE, 'pyramids')).toBe('schon errichtet');
    expect(parseSave(JSON.stringify(n))).toEqual(n);
  });

  test('wer zu spät kommt, behält die Produktion und bekommt Bescheid', () => {
    const s = land();
    Object.assign(city(s, FOE), { build: 'oracle', production: 40 });
    city(s, B).queue = ['oracle', 'library'];
    const events: GameEvent[] = [];
    const n = complete(s, A, 'oracle', events);
    expect(events).toContainEqual({ type: 'wonderLost', cityId: city(s, FOE).id, item: 'oracle', to: city(s, A).id });
    expect(city(n, FOE).build).not.toBe('oracle');
    expect(city(n, FOE).production).toBeGreaterThanOrEqual(40);
    expect(city(n, B).queue).toEqual(['library']);
  });

  test('werden zwei in derselben Runde fertig, zählt nur das erste', () => {
    const s = land();
    Object.assign(city(s, FOE), { build: 'pyramids', production: 2000 });
    const n = complete(s, A, 'pyramids');
    expect(n.cities.filter((c) => c.buildings.includes('pyramids'))).toHaveLength(1);
  });

  test('die Wirkung gilt in jeder Stadt des Volkes', () => {
    const s = land();
    const before = s.cities.map((c) => ({ y: cityYields(s, c), m: mood(s, c), f: cityStrength(s, c) }));
    const n = structuredClone(s);
    city(n, A).buildings.push('pyramids', 'cathedral', 'greatwall', 'irontower');
    for (const k of [A, B]) {
      expect(cityYields(n, city(n, k)).production).toBeGreaterThan(before[k]!.y.production);
      expect(cityYields(n, city(n, k)).gold).toBeGreaterThanOrEqual(before[k]!.y.gold + 4);
      expect(mood(n, city(n, k))).toBe(before[k]!.m + 2);
      expect(cityStrength(n, city(n, k))).toBe(before[k]!.f + 6);
    }
    expect(cityYields(n, city(n, FOE))).toEqual(before[FOE]!.y);
  });

  test('Gärten, Orakel, Leuchtturm und Lazarett wirken wie beschrieben', () => {
    const s = land();
    const gardens = complete(s, A, 'gardens');
    expect(city(gardens, B).pop).toBeGreaterThanOrEqual(4);
    expect(city(gardens, FOE).pop).toBeLessThan(5);
    const wise = complete(s, A, 'oracle');
    expect(wise.players[0]!.techs).toContain('tierzucht');
    const n = structuredClone(s);
    const moves = fullMoves(n, { type: 'galley', owner: 0 }, at(8));
    city(n, A).buildings.push('lighthouse', 'infirmary');
    expect(fullMoves(n, { type: 'galley', owner: 0 }, at(8))).toBe(moves + 1);
    const u = addUnit(n, 'warrior', 0, at(8));
    Object.assign(u, { hp: 40, resting: true });
    expect(must(n, { type: 'endTurn' }).units.find((x) => x.id === u.id)!.hp).toBe(70);
  });

  test('es zählt Punkte und geht mit der Stadt an den Eroberer', () => {
    const s = land();
    const points = score(s, 0).total;
    city(s, A).buildings.push('pyramids');
    expect(score(s, 0).total).toBe(points + 15);
    city(s, A).owner = 1;
    expect(wondersOf(s, 1)).toEqual(['pyramids']);
  });

  test('Computervölker bauen sie, selbst bauende Städte nicht von sich aus', () => {
    const s = land();
    const c = city(s, A);
    c.buildings.push('granary', 'library', 'barracks');
    c.production = 200;
    for (let k = 0; k < 4; k++) addUnit(s, 'warrior', 0, at(8 + (k % 2) * 5));
    for (let k = 0; k < 3; k++) addUnit(s, 'worker', 0, at(8 + k));
    s.turn = 110;
    expect(WONDER_IDS).toContain(suggestBuild(s, c));
    expect(WONDER_IDS).not.toContain(suggestBuild(s, c, 0, [...WONDER_IDS]));
  });

  test('jedes Weltwunder hat Kosten, Technologie und Wirkung', () => {
    for (const id of WONDER_IDS) expect(BUILDINGS[id].tech && BUILDINGS[id].cost && BUILDINGS[id].effect).toBeTruthy();
    expect(WONDER_IDS).toHaveLength(12);
  });
});
