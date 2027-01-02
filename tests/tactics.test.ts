import { describe, expect, test } from 'vitest';
import { playTurn } from '../src/ai/ai';
import { Volley, borderForts, fortSite } from '../src/ai/tactics';
import { applyCommand, playAutomatically } from '../src/engine/commands';
import { distance } from '../src/engine/hex';
import { newGame } from '../src/engine/newGame';
import { cityAt } from '../src/engine/state';
import type { GameState, Tile } from '../src/engine/state';
import { addUnit } from '../src/engine/units';
import { visibleTiles } from '../src/engine/visibility';

const at = (x: number, y = 13) => y * 40 + x;

/** Zwei Nachbarn auf offenem Gras, 9 Felder voneinander entfernt. */
function border(difficulty: 'easy' | 'normal' = 'normal'): GameState {
  let s = newGame(1, { civ: 'greece', rivals: 1, length: 'epic', difficulty });
  s.units = [];
  s.map.tiles = s.map.tiles.map((): Tile => ({ terrain: 'grass' }));
  for (const [owner, pos] of [[0, at(8)], [1, at(17)]] as const) {
    const { id } = addUnit(s, 'settler', owner, pos);
    const r = applyCommand(s, owner, { type: 'foundCity', unitId: id });
    if (!r.ok) throw new Error(r.reason);
    s = r.state;
  }
  for (const c of s.cities) {
    Object.assign(c, { build: 'walls', pop: 3 });
    s.map.tiles.forEach((t, i) => {
      if (distance(s.map, i, c.pos) <= 2) t.city = c.id;
    });
  }
  for (const p of s.players) {
    Object.assign(p, { research: 'eisen', techs: ['ackerbau', 'bergbau', 'strassenbau', 'mauerwerk', 'bronze'] });
    p.explored.fill(1);
  }
  Object.assign(s.relations[0]!, { met: true, truce: 999 });
  s.turn = 100;
  return s;
}
const war = (s: GameState) => Object.assign(s.relations[0]!, { war: true, since: s.turn, truce: 0 });

describe('Taktik der Computervölker', () => {
  test('die Festung entsteht im eigenen Gebiet auf der Seite des Nachbarn', () => {
    const s = border();
    const site = fortSite(s, 1)!;
    expect(s.map.tiles[site]!.city).toBe(s.cities[1]!.id);
    expect(distance(s.map, site, at(8))).toBeLessThan(9);
    s.map.tiles[site]!.fort = true;
    expect(borderForts(s, 1)).toEqual([site]);
    expect(fortSite(s, 1)).toBeNull();
  });

  test('gegen Verbündete befestigt niemand seine Grenze', () => {
    const s = border();
    Object.assign(s.relations[0]!, { ally: 999 });
    expect(fortSite(s, 1)).toBeNull();
  });

  test('der Pionier baut sie fertig, und eine freie Einheit besetzt sie', () => {
    let s = border();
    addUnit(s, 'pioneer', 1, at(17));
    for (let k = 0; k < 3; k++) addUnit(s, 'spearman', 1, at(17));
    for (let k = 0; k < 14; k++) s = playAutomatically(s, 0).state;
    const [fort] = borderForts(s, 1);
    expect(fort).toBeDefined();
    expect(s.units.some((u) => u.owner === 1 && u.type === 'spearman' && u.pos === fort)).toBe(true);
    expect(cityAt(s, at(17))!.owner).toBe(1);
    expect(s.units.some((u) => u.owner === 1 && u.pos === at(17))).toBe(true);
  });

  test('auf „Leicht“ entstehen keine Festungen', () => {
    let s = border('easy');
    addUnit(s, 'pioneer', 1, at(17));
    for (let k = 0; k < 14; k++) s = playAutomatically(s, 0).state;
    expect(borderForts(s, 1)).toEqual([]);
  });

  test('das Heer rechnet seine Angriffe zusammen, eine Stadt braucht einen Nahkämpfer', () => {
    const s = border();
    war(s);
    const shooters = [at(15), at(15, 12)].map((pos) => addUnit(s, 'catapult', 0, pos));
    const seen = visibleTiles(s, 0);
    const city = s.cities[1]!;
    expect(new Volley(s, shooters, seen).share(s, city.pos, 10, true)).toBeLessThan(1);
    const all = [...shooters, addUnit(s, 'swordsman', 0, at(16))];
    const volley = new Volley(s, all, seen);
    expect(volley.share(s, city.pos, 10, true)).toBeGreaterThan(1);
    for (const u of all) volley.spend(u.id);
    expect(volley.share(s, city.pos, 10, true)).toBe(0);
  });

  test('eine sturmreife Stadt wird genommen', () => {
    const s = border();
    war(s);
    s.cities[0]!.hp = 5;
    for (const x of [10, 11]) addUnit(s, 'swordsman', 1, at(x));
    playTurn(s, 1, [], (cmd) => {
      const r = applyCommand(s, 1, cmd);
      if (r.ok) Object.assign(s, r.state);
      return r.ok;
    });
    expect(s.cities.every((c) => c.owner === 1)).toBe(true);
  });
});
