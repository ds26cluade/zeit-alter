import { describe, expect, test } from 'vitest';
import type { WayId } from '../src/data/improvements';
import { applyCommand } from '../src/engine/commands';
import type { GameEvent } from '../src/engine/commands';
import { newGame } from '../src/engine/newGame';
import { findPath, movesLeftAt } from '../src/engine/path';
import { learnTech } from '../src/engine/research';
import { nextRoad, roadPath, roadPlans } from '../src/engine/roads';
import { Rng } from '../src/engine/rng';
import { fullMoves } from '../src/engine/sea';
import { possibleWorks } from '../src/engine/state';
import type { GameState, Unit } from '../src/engine/state';
import { addUnit } from '../src/engine/units';
import { parseSave } from '../src/engine/validate';
import { openWorks } from '../src/engine/worker';
import { must } from './autoplay';

const W = 40;
const at = (x: number, y = 13) => y * W + x;
/** Grasland mit eigenen Städten und einer fremden Stadt in einer epischen Partie. */
function land(cities = [at(8), at(14)], foreign = at(34)): GameState {
  let s = newGame(1, { civ: 'rome', rivals: 1, length: 'epic' });
  s.units = [];
  s.map.tiles = s.map.tiles.map(() => ({ terrain: 'grass' as const }));
  s.players[0]!.techs.push('bergbau', 'strassenbau');
  s.players[0]!.explored.fill(1);
  for (const pos of cities) s = must(s, { type: 'foundCity', unitId: addUnit(s, 'settler', 0, pos).id });
  const r = applyCommand(s, 1, { type: 'foundCity', unitId: addUnit(s, 'settler', 1, foreign).id });
  if (!r.ok) throw new Error(r.reason);
  for (const c of r.state.cities) c.build = 'walls';
  return r.state;
}
const lay = (s: GameState, tiles: number[], way: WayId = 'road') => tiles.forEach((i) => Object.assign(s.map.tiles[i]!, { road: true }, way === 'road' ? {} : { way }));
const row = (from: number, to: number, y = 13) => Array.from({ length: to - from + 1 }, (_, k) => at(from + k, y));
const unit = (s: GameState, id: number): Unit => s.units.find((u) => u.id === id)!;
function rounds(s: GameState, n: number, events: GameEvent[] = []): GameState {
  for (let k = 0; k < n; k++) s = must(s, { type: 'endTurn' }, events);
  return s;
}
/** Weitestes Feld in der Reihe, das ein Krieger in einer Runde erreicht. */
const reach = (s: GameState, x: number) => {
  const u = addUnit(s, 'warrior', 0, at(x));
  const far = Math.max(...[...movesLeftAt(s, u).keys()].filter((i) => Math.floor(i / W) === 13).map((i) => (i % W) - x));
  s.units.pop();
  return far;
};

describe('Eisenbahn und Autobahn', () => {
  test('Tempo zwei, drei und vier', () => {
    const far = (way: WayId) => {
      const s = land([at(4)]);
      lay(s, row(10, 25), way);
      return reach(s, 10);
    };
    const moves = 2;
    expect([far('road'), far('rail'), far('motorway')]).toEqual([2 * moves, 3 * moves, 4 * moves]);
  });

  test('das langsamere Ende zählt, durch Städte geht es ohne Bremse', () => {
    const s = land([at(4), at(13)]);
    lay(s, row(10, 25), 'motorway');
    delete s.map.tiles[at(13)]!.way;
    expect(reach(s, 10)).toBe(8);
    // Ein einzelnes Straßenfeld bremst dagegen auf beiden Seiten.
    delete s.map.tiles[at(16)]!.way;
    expect(reach(s, 10)).toBeLessThan(8);
  });

  test('beim Kriegsgegner ist eine Autobahn nur so schnell wie eine Straße', () => {
    const s = land([at(4)], at(20));
    lay(s, row(18, 22), 'motorway');
    s.players[0]!.explored.fill(1);
    const cost = (war: boolean) => {
      Object.assign(s.relations[0]!, { met: true, war });
      const u = addUnit(s, 'warrior', 0, at(18));
      const left = movesLeftAt(s, u).get(at(19));
      s.units.pop();
      return left;
    };
    expect(cost(true)).toBe(1.5);
  });

  test('gebrochene Bewegungspunkte gehen genau auf', () => {
    const s = land([at(4)]);
    lay(s, row(10, 25), 'rail');
    const u = addUnit(s, 'warrior', 0, at(10));
    let n = s;
    for (let x = 11; x <= 16; x++) n = must(n, { type: 'moveUnit', unitId: u.id, target: at(x) });
    expect(unit(n, u.id)).toMatchObject({ pos: at(16), moves: 0 });
  });

  test('kein anderer Weg kommt früher an', () => {
    const rng = new Rng(11);
    for (let n = 0; n < 4; n++) {
      const s = land([at(4)]);
      s.map.tiles = s.map.tiles.map((t) => {
        if (t.city !== undefined) return t;
        const [r, w] = [rng.next(), rng.next()];
        return {
          terrain: r < 0.1 ? ('mountain' as const) : r < 0.35 ? ('hill' as const) : ('grass' as const),
          ...(w < 0.5 ? { road: true as const } : {}), ...(w < 0.15 ? { way: 'motorway' as const } : w < 0.35 ? { way: 'rail' as const } : {}),
        };
      });
      const u = addUnit(s, n % 2 ? 'warrior' : 'horseman', 0, at(12));
      const first = new Map([[u.pos, 0]]);
      // Je Feld genügt der beste Stand am Rundenanfang, denn dann sind alle Bewegungspunkte wieder da.
      let front: Unit[] = [u];
      for (let turn = 0; turn < 4; turn++) {
        const next = new Set<number>();
        for (const from of front) for (const tile of movesLeftAt(s, from).keys()) {
          if (!first.has(tile)) first.set(tile, turn);
          next.add(tile);
        }
        front = [...next].map((pos) => ({ ...u, pos })).map((x) => ({ ...x, moves: fullMoves(s, x, x.pos) }));
      }
      for (const [tile, turn] of first) if (tile !== u.pos) expect(findPath(s, u, tile)!.at(-1)!.turn).toBe(turn);
    }
  });
});

describe('Ausbau durch Pioniere', () => {
  test('erst mit der Technik, und nur Pioniere', () => {
    const s = land();
    const p = addUnit(s, 'pioneer', 0, at(8));
    const cmd = { type: 'buildRoad', unitId: p.id, target: at(14), way: 'rail' } as const;
    const no = applyCommand(s, 0, cmd);
    expect(no.ok ? '' : no.reason).toContain('Eisenbahn');
    s.players[0]!.techs.push('eisenbahn');
    expect(applyCommand(s, 0, cmd).ok).toBe(true);
    const w = addUnit(s, 'worker', 0, at(10));
    expect(possibleWorks(s, 0, at(10))).toContain('rail');
    expect(openWorks(s, w)).not.toContain('rail');
    expect(openWorks(s, w)).toContain('road');
  });

  test('eine Eisenbahn braucht eine Runde je Feld, eine Autobahn zwei', () => {
    for (const [way, tech, time] of [['rail', 'eisenbahn', 5], ['motorway', 'verbrennungsmotor', 10]] as const) {
      const s = land();
      lay(s, row(8, 14));
      s.players[0]!.techs.push(tech);
      const p = addUnit(s, 'pioneer', 0, at(8));
      const events: GameEvent[] = [];
      let n = must(s, { type: 'buildRoad', unitId: p.id, target: at(14), way });
      expect(parseSave(JSON.stringify(n))).toEqual(n);
      n = rounds(n, time - 1, events);
      expect(events.some((e) => e.type === 'roadDone')).toBe(false);
      n = rounds(n, 1, events);
      expect(events).toContainEqual({ type: 'roadDone', unitId: p.id, owner: 0, tile: at(14), way });
      expect(row(9, 13).every((i) => n.map.tiles[i]!.way === way)).toBe(true);
      expect(parseSave(JSON.stringify(n))).toEqual(n);
    }
  });

  test('neue Strecken werden gleich zur Eisenbahn, ein Ausbau folgt der alten Straße', () => {
    const s = land();
    s.players[0]!.techs.push('eisenbahn');
    const p = addUnit(s, 'pioneer', 0, at(8));
    const n = rounds(must(s, { type: 'automate', unitId: p.id }), 5);
    expect(row(9, 13).every((i) => n.map.tiles[i]!.way === 'rail')).toBe(true);
    const t = land();
    t.players[0]!.techs.push('eisenbahn');
    const old = [at(8), ...row(9, 14, 12), at(14)];
    lay(t, old);
    expect(roadPath(t, 0, { from: at(8), to: at(14), way: 'rail' })!.every((i) => t.map.tiles[i]!.road)).toBe(true);
  });

  test('automatisch erst Eisenbahn, dann Autobahn, dann ist Schluss', () => {
    let s = land();
    lay(s, row(8, 14));
    expect(nextRoad(s, 0)).toBeNull();
    s.players[0]!.techs.push('eisenbahn', 'verbrennungsmotor');
    expect(roadPlans(s, 0).map((p) => [p.kind, p.way])).toEqual([['upgrade', 'rail'], ['upgrade', 'motorway']]);
    const p = addUnit(s, 'pioneer', 0, at(8));
    s = must(s, { type: 'automate', unitId: p.id });
    for (let k = 0; k < 20 && unit(s, p.id).auto; k++) s = must(s, { type: 'endTurn' });
    expect(row(9, 13).every((i) => s.map.tiles[i]!.way === 'motorway')).toBe(true);
    expect(nextRoad(s, 0)).toBeNull();
    expect(unit(s, p.id).auto).toBe(false);
  });

  test('neue Technik weckt ruhende Pioniere, aber keine anderen Einheiten', () => {
    const s = land();
    const p = addUnit(s, 'pioneer', 0, at(8));
    const w = addUnit(s, 'warrior', 0, at(8));
    p.resting = w.resting = true;
    learnTech(s, 0, 'dampfkraft', []);
    expect(p.resting).toBe(true);
    learnTech(s, 0, 'eisenbahn', []);
    expect([p.resting, w.resting]).toEqual([false, true]);
  });
});
