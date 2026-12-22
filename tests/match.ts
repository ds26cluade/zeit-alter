import { expect } from 'vitest';
import { CIV_IDS } from '../src/data/civs';
import { playAutomatically } from '../src/engine/commands';
import { newGame } from '../src/engine/newGame';
import { LAST_TURN, moveCost, sharesSlot } from '../src/engine/state';
import type { GameState } from '../src/engine/state';
import { parseSave } from '../src/engine/validate';

function check(s: GameState): void {
  s.units.forEach((u, k) => {
    expect(moveCost(s.map.tiles[u.pos]!)).not.toBeNull();
    expect(u.hp).toBeGreaterThan(0);
    expect(u.hp).toBeLessThanOrEqual(100);
    for (const o of s.units.slice(k + 1)) {
      if (o.pos === u.pos) expect(o.owner === u.owner && !sharesSlot(o.type, u.type)).toBe(true);
    }
    const here = s.cities.find((c) => c.pos === u.pos);
    if (here) expect(here.owner).toBe(u.owner);
  });
  s.players.forEach((_, p) => {
    const own = s.cities.filter((c) => c.owner === p);
    if (own.length) expect(own.filter((c) => c.buildings.includes('palace'))).toHaveLength(1);
  });
  expect(parseSave(JSON.stringify(s))).toEqual(s);
}

/** Lässt Computervölker eine ganze Partie austragen und prüft dabei die Regeln. */
export function playMatch(n: number): void {
  let s = newGame(n * 977, { civ: CIV_IDS[n % 4]!, rivals: 1 + (n % 3) });
  let fights = 0;
  while (!s.outcome) {
    const r = playAutomatically(s, 0);
    s = r.state;
    fights += r.events.filter((e) => e.type === 'combat').length;
    if (s.turn % 10 === 0) check(s);
  }
  check(s);
  expect(s.turn).toBeGreaterThan(40);
  expect(s.turn).toBeLessThanOrEqual(LAST_TURN);
  expect(fights).toBeGreaterThan(0);
}
