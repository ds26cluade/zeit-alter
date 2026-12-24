import { describe, expect, test } from 'vitest';
import { cityStrength } from '../src/engine/combat';
import { applyCommand } from '../src/engine/commands';
import { mood } from '../src/engine/mood';
import { newGame } from '../src/engine/newGame';
import { guards } from '../src/engine/orders';
import { needsOrders } from '../src/engine/state';
import type { GameState, Unit } from '../src/engine/state';
import { addUnit } from '../src/engine/units';
import { parseSave } from '../src/engine/validate';
import { must } from './autoplay';

const W = 40;
const at = (x: number, y = 13) => y * W + x;
/** Grasland mit zwei eigenen Städten und einem fernen Volk. */
function land(): GameState {
  let s = newGame(1, { civ: 'rome', rivals: 1 });
  s.units = [];
  s.map.tiles = s.map.tiles.map(() => ({ terrain: 'grass' as const }));
  s.players[0]!.explored.fill(1);
  for (const pos of [at(8), at(16)]) {
    const { id } = addUnit(s, 'settler', 0, pos);
    s = must(s, { type: 'foundCity', unitId: id });
  }
  const { id } = addUnit(s, 'settler', 1, at(34));
  const r = applyCommand(s, 1, { type: 'foundCity', unitId: id });
  if (!r.ok) throw new Error(r.reason);
  for (const c of r.state.cities) c.build = 'walls';
  return r.state;
}
const unit = (s: GameState, id: number): Unit => s.units.find((u) => u.id === id)!;

describe('Stationieren', () => {
  test('die Einheit zieht über mehrere Runden hin, verschanzt sich und stärkt die Stadt', () => {
    const s = land();
    const u = addUnit(s, 'warrior', 0, at(12));
    const [strength, spirit] = [cityStrength(s, s.cities[0]!), mood(s, s.cities[0]!)];
    let n = must(s, { type: 'station', unitId: u.id, target: at(8) });
    expect(unit(n, u.id)).toMatchObject({ goto: at(8), task: { kind: 'station' } });
    expect(needsOrders(unit(n, u.id))).toBe(false);
    expect(parseSave(JSON.stringify(n))).toEqual(n);
    n = must(n, { type: 'endTurn' });
    expect(unit(n, u.id)).toMatchObject({ pos: at(8), goto: null, resting: true });
    expect(unit(n, u.id)).not.toHaveProperty('task');
    expect(needsOrders(unit(n, u.id))).toBe(false);
    expect(cityStrength(n, n.cities[0]!)).toBe(strength + 4);
    expect(mood(n, n.cities[0]!)).toBe(spirit + 1);
  });

  test('wer schon da ist, bleibt als Besatzung', () => {
    const s = land();
    const u = addUnit(s, 'warrior', 0, at(8));
    expect(unit(must(s, { type: 'station', unitId: u.id, target: at(8) }), u.id).resting).toBe(true);
  });

  test('nur Kampfeinheiten, nur eigene Städte, höchstens drei je Stadt', () => {
    const s = land();
    const [a, b, worker] = [addUnit(s, 'warrior', 0, at(8)), addUnit(s, 'warrior', 0, at(10)), addUnit(s, 'worker', 0, at(11))];
    const send = (id: number, target: number) => applyCommand(s, 0, { type: 'station', unitId: id, target });
    expect(send(b.id, at(16)).ok).toBe(true);
    expect(send(worker.id, at(16)).ok).toBe(false);
    // Kundschafter zählen nicht als Besatzung.
    expect(send(addUnit(s, 'scout', 0, at(12, 16)).id, at(16)).ok).toBe(false);
    expect(send(a.id, at(34)).ok).toBe(false);
    expect(send(a.id, at(12)).ok).toBe(false);
    expect(send(b.id, at(8)).ok).toBe(true);
    for (let k = 0; k < 2; k++) addUnit(s, 'warrior', 0, at(8));
    const full = send(b.id, at(8));
    expect(!full.ok && full.reason).toMatch(/kein Platz mehr/);
  });

  test('ein Feind unterwegs hält sie an, dann entscheidet der Spieler', () => {
    const s = land();
    Object.assign(s.relations[0]!, { met: true, war: true });
    const u = addUnit(s, 'horseman', 0, at(14));
    addUnit(s, 'warrior', 1, at(9, 14));
    const n = must(s, { type: 'station', unitId: u.id, target: at(8) });
    expect(unit(n, u.id)).toMatchObject({ goto: null, resting: false });
    expect(unit(n, u.id)).not.toHaveProperty('task');
  });

  test('ein Angriff beendet den Auftrag, ohne dass sich die Einheit verschanzt', () => {
    const s = land();
    Object.assign(s.relations[0]!, { met: true, war: true });
    const u = addUnit(s, 'horseman', 0, at(14));
    addUnit(s, 'horseman', 1, at(16, 15));
    Object.assign(u, { task: { kind: 'station' }, goto: at(8) });
    const n = must(s, { type: 'attack', unitId: u.id, target: at(16, 15) });
    expect(unit(n, u.id)).toMatchObject({ resting: false, goto: null });
    expect(unit(n, u.id)).not.toHaveProperty('task');
  });

  test('zur Wahl stehen freie Truppen, die nächste zuerst, keine Besatzung anderer Städte', () => {
    const s = land();
    addUnit(s, 'warrior', 0, at(16));
    const [far, near] = [addUnit(s, 'warrior', 0, at(14)), addUnit(s, 'archer', 0, at(9, 14))];
    addUnit(s, 'scout', 0, at(10, 16));
    addUnit(s, 'worker', 0, at(11, 16));
    expect(guards(s, s.cities[0]!).map((g) => [g.unit.id, g.rounds])).toEqual([[near.id, 1], [far.id, 3]]);
  });
});
