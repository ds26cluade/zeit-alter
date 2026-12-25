import { expect } from 'vitest';
import { CIV_IDS } from '../src/data/civs';
import type { LengthId } from '../src/data/lengths';
import type { WorldId } from '../src/data/worlds';
import { HANGAR, isAir, planesAt } from '../src/engine/air';
import { playAutomatically } from '../src/engine/commands';
import { newGame } from '../src/engine/newGame';
import { canSail, isShip, isWater } from '../src/engine/sea';
import { lastTurn, moveCost, roomFor, slotOf } from '../src/engine/state';
import type { GameState } from '../src/engine/state';
import { parseSave } from '../src/engine/validate';

/** Jede Einheit steht dort, wo sie stehen darf. */
export function checkPlaces(s: GameState): void {
  for (const u of s.units) {
    const slot = slotOf(u.type);
    const together = s.units.filter((o) => o.pos === u.pos);
    expect(together.every((o) => o.owner === u.owner)).toBe(true);
    if (slot) expect(together.filter((o) => slotOf(o.type) === slot).length).toBeLessThanOrEqual(roomFor(s, u.pos, slot));
    if (isAir(u.type)) {
      const base = s.cities.find((c) => c.pos === u.pos);
      expect(base?.owner === u.owner && base.buildings.includes('airport')).toBe(true);
      expect(planesAt(s, u.pos).length).toBeLessThanOrEqual(HANGAR);
      continue;
    }
    const water = isWater(s.map.tiles[u.pos]!);
    if (isShip(u.type)) expect(water || s.cities.some((c) => c.pos === u.pos)).toBe(true);
    else if (water) expect(canSail(s, u.owner)).toBe(true);
    else expect(moveCost(s.map.tiles[u.pos]!)).not.toBeNull();
  }
}

function check(s: GameState): void {
  checkPlaces(s);
  s.units.forEach((u) => {
    expect(u.hp).toBeGreaterThan(0);
    expect(u.hp).toBeLessThanOrEqual(100);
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
export function playMatch(n: number, world: WorldId = 'continent', length: LengthId = 'short'): void {
  let s = newGame(n * 977, { civ: CIV_IDS[n % 4]!, rivals: 1 + (n % 3), world, length });
  let fights = 0;
  while (!s.outcome) {
    const r = playAutomatically(s, 0);
    s = r.state;
    fights += r.events.filter((e) => e.type === 'combat').length;
    if (s.turn % 10 === 0) check(s);
  }
  check(s);
  expect(s.turn).toBeGreaterThan(40);
  expect(s.turn).toBeLessThanOrEqual(lastTurn(s));
  expect(fights).toBeGreaterThan(0);
}
