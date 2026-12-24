import { describe, expect, test } from 'vitest';
import { applyCommand } from '../src/engine/commands';
import { distance } from '../src/engine/hex';
import { newGame } from '../src/engine/newGame';
import { findPath, movesLeftAt } from '../src/engine/path';
import { frontRoads, nextLink, nextRoad, roadPath, roadPlans, shortcuts } from '../src/engine/roads';
import { Rng } from '../src/engine/rng';
import { fullMoves } from '../src/engine/sea';
import { tileOwner } from '../src/engine/state';
import type { GameState, Unit } from '../src/engine/state';
import { addUnit } from '../src/engine/units';
import { parseSave } from '../src/engine/validate';
import { must } from './autoplay';

const W = 40;
const at = (x: number, y = 13) => y * W + x;
/** Grasland mit eigenen Städten und einer fremden Stadt. */
function land(cities: number[], foreign: number): GameState {
  let s = newGame(1, { civ: 'rome', rivals: 1 });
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
const pave = (s: GameState, tiles: number[]) => tiles.forEach((i) => (s.map.tiles[i]!.road = true));

describe('Der schnellste Weg', () => {
  test('ein weiterer Weg über die Straße gewinnt, wenn er früher ankommt', () => {
    const s = land([at(4)], at(34));
    // Gerade aus liegt Wald, die Straße führt eine Reihe tiefer außen herum.
    for (let x = 11; x < 19; x++) s.map.tiles[at(x)]!.forest = true;
    pave(s, Array.from({ length: 11 }, (_, k) => at(10 + k, 15)));
    const u = addUnit(s, 'warrior', 0, at(10));
    const path = findPath(s, u, at(20))!;
    expect(path.filter((p) => s.map.tiles[p.tile]!.road).length).toBeGreaterThan(6);
    expect(path.at(-1)!.turn).toBeLessThan(4);
  });

  test('kein anderer Weg kommt früher an', () => {
    const rng = new Rng(7);
    for (let n = 0; n < 4; n++) {
      const s = land([at(4)], at(34));
      s.map.tiles = s.map.tiles.map((t) => {
        const r = rng.next();
        if (t.city !== undefined) return t;
        return { terrain: r < 0.1 ? ('mountain' as const) : r < 0.35 ? ('hill' as const) : ('grass' as const), ...(rng.next() < 0.3 ? { road: true as const } : {}) };
      });
      const u = addUnit(s, n % 2 ? 'warrior' : 'horseman', 0, at(12));
      // Vergleich: alle Felder, die sich Runde für Runde erreichen lassen.
      const first = new Map([[u.pos, 0]]);
      let front: Unit[] = [u];
      for (let turn = 0; turn < 5; turn++) {
        const next: Unit[] = [];
        for (const from of front) for (const tile of movesLeftAt(s, from).keys()) {
          if (!first.has(tile)) first.set(tile, turn);
          next.push({ ...u, pos: tile });
        }
        front = [...new Map(next.map((x) => [x.pos, x])).values()].map((x) => ({ ...x, moves: fullMoves(s, x, x.pos) }));
      }
      for (const [tile, turn] of first) if (tile !== u.pos && turn < 5) expect(findPath(s, u, tile)!.at(-1)!.turn).toBe(turn);
    }
  });
});

describe('Straßenplanung', () => {
  test('führt an die Grenze vor einer nahen fremden Stadt, aber nicht hinein', () => {
    const s = land([at(8)], at(18));
    const [plan] = frontRoads(s, 0);
    expect(plan).toMatchObject({ kind: 'front', from: at(8), city: { owner: 1 } });
    expect(tileOwner(s, plan!.to)).not.toBe(1);
    expect(distance(s.map, plan!.to, at(18))).toBeLessThanOrEqual(3);
    // Ist sie fertig, fehlt nichts mehr.
    pave(s, roadPath(s, 0, plan!)!);
    expect(frontRoads(s, 0)).toEqual([]);
    expect(frontRoads(land([at(8)], at(30)), 0)).toEqual([]);
  });

  test('unbekannte Städte und Felder mit Feinden in der Nähe bleiben außen vor', () => {
    const s = land([at(8)], at(18));
    s.players[0]!.explored[at(18)] = 0;
    expect(frontRoads(s, 0)).toEqual([]);
    s.players[0]!.explored[at(18)] = 1;
    Object.assign(s.relations[0]!, { met: true, war: true });
    addUnit(s, 'scout', 0, at(12));
    expect(frontRoads(s, 0)).toHaveLength(1);
    addUnit(s, 'warrior', 1, at(13));
    expect(frontRoads(s, 0)).toEqual([]);
  });

  test('erst die Städte, im Krieg erst die Grenze', () => {
    const s = land([at(8), at(8, 19)], at(18));
    expect(roadPlans(s, 0).map((p) => p.kind)).toEqual(['link', 'front']);
    expect(nextRoad(s, 0)!.kind).toBe('link');
    Object.assign(s.relations[0]!, { met: true, war: true });
    expect(roadPlans(s, 0).map((p) => p.kind)).toEqual(['front', 'link']);
    expect(nextRoad(s, 0)!.kind).toBe('front');
  });

  test('Abkürzungen ersparen weite Umwege und werden nur einmal gebaut', () => {
    const s = land([at(8, 13), at(4, 19), at(12, 19)], at(36));
    pave(s, roadPath(s, 0, { from: at(8, 13), to: at(4, 19) })!);
    pave(s, roadPath(s, 0, { from: at(8, 13), to: at(12, 19) })!);
    expect(nextLink(s, 0)).toBeNull();
    const [plan] = shortcuts(s, 0);
    expect(plan).toMatchObject({ kind: 'shortcut', from: at(4, 19), to: at(12, 19), direct: true });
    const p = addUnit(s, 'pioneer', 0, at(4, 19));
    let n = must(s, { type: 'buildRoad', unitId: p.id, from: plan!.from, target: plan!.to, direct: true });
    expect(parseSave(JSON.stringify(n))).toEqual(n);
    for (let k = 0; k < 9; k++) n = must(n, { type: 'endTurn' });
    expect(shortcuts(n, 0)).toEqual([]);
    expect(n.units.find((u) => u.id === p.id)).not.toHaveProperty('task');
  });

  test('ein automatischer Pionier baut alles nacheinander und meldet sich dann', () => {
    let s = land([at(8)], at(18));
    const p = addUnit(s, 'pioneer', 0, at(8));
    s = must(s, { type: 'automate', unitId: p.id });
    for (let k = 0; k < 12; k++) s = must(s, { type: 'endTurn' });
    expect(nextRoad(s, 0)).toBeNull();
    expect(s.units.find((u) => u.id === p.id)!.auto).toBe(false);
    expect(applyCommand(s, 0, { type: 'automate', unitId: p.id }).ok).toBe(false);
  });
});
