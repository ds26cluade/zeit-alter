import { describe, expect, test } from 'vitest';
import type { TerrainId } from '../src/data/terrain';
import { applyCommand } from '../src/engine/commands';
import type { Command, GameEvent } from '../src/engine/commands';
import { distance } from '../src/engine/hex';
import { newGame } from '../src/engine/newGame';
import { findPath, reachableTiles, roundsUntil } from '../src/engine/path';
import { SAVE_VERSION, exploredShare, needsOrders } from '../src/engine/state';
import type { GameState } from '../src/engine/state';
import { reveal, visibleFrom } from '../src/engine/visibility';

/** Kleine Karte aus Zeichen: . Grasland, h Hügel, f Wald, M Gebirge, ~ Küste. Rechts schließt wieder die linke Seite an. */
function world(rows: string[], pos: number, known = false): GameState {
  const terrain: Record<string, TerrainId> = { '.': 'grass', h: 'hill', f: 'grass', M: 'mountain', '~': 'coast' };
  const tiles = rows.join('').split('').map((c) => (c === 'f' ? { terrain: terrain[c]!, forest: true as const } : { terrain: terrain[c]! }));
  const state: GameState = {
    version: SAVE_VERSION, difficulty: 'normal', world: 'continent', length: 'short', seed: 0, rng: 0, turn: 1, nextId: 2, cities: [], routes: [], spies: [], relations: [], offers: [], humans: [0], outcome: null,
    map: { width: rows[0]!.length, height: rows.length, tiles },
    players: [{ civ: 'rome', techs: [], research: null, science: 0, gold: 0, founded: 0, explored: tiles.map(() => (known ? 1 : 0)) }],
    units: [{ id: 1, type: 'scout', owner: 0, pos, hp: 100, moves: 3, goto: null, skipped: false, resting: false, work: null, auto: false, xp: 0, promotions: [], dug: 0, acted: false }],
  };
  reveal(state, 0, pos, 2);
  return state;
}

function run(state: GameState, cmd: Command): { state: GameState; events: GameEvent[] } {
  const r = applyCommand(state, 0, cmd);
  if (!r.ok) throw new Error(r.reason);
  return r;
}
const move = (target: number): Command => ({ type: 'moveUnit', unitId: 1, target });

describe('Bewegung', () => {
  test('kostet Punkte je Gelände', () => {
    const s = run(world(['.h...'], 0, true), move(1)).state;
    expect(s.units[0]).toMatchObject({ pos: 1, moves: 1, goto: null });
  });

  test('mit einem Restpunkt ist auch schwieriges Gelände betretbar', () => {
    const s = world(['...h.M'], 0, true);
    expect([...reachableTiles(s, s.units[0]!)].sort()).toEqual([1, 2, 3]);
    expect(run(s, move(3)).state.units[0]).toMatchObject({ pos: 3, moves: 0 });
  });

  test('ferne Ziele werden über mehrere Runden verfolgt', () => {
    let s = world(['........M'], 0, true);
    expect(findPath(s, s.units[0]!, 7)!.map((p) => p.turn)).toEqual([0, 0, 0, 1, 1, 1, 2]);
    s = run(s, move(7)).state;
    expect(s.units[0]).toMatchObject({ pos: 3, goto: 7 });
    expect(needsOrders(s.units[0]!)).toBe(false);
    // Punkte verbraucht: Die laufende Runde zählt nicht mehr mit.
    expect(roundsUntil(s.units[0]!, findPath(s, s.units[0]!, 7)!.at(-1)!)).toBe(2);
    s = run(s, { type: 'endTurn' }).state;
    const last = run(s, { type: 'endTurn' });
    expect(last.state.units[0]).toMatchObject({ pos: 7, goto: null, moves: 2 });
    expect(last.events.at(-1)).toMatchObject({ type: 'arrived' });
  });

  test('Wege umgehen Gebirge und Wasser', () => {
    const s = world(['..M..', '..~..', '.....'], 0, true);
    const path = findPath(s, s.units[0]!, 4)!.map((p) => p.tile);
    expect(path).not.toContain(2);
    expect(path).not.toContain(7);
    expect(findPath(s, s.units[0]!, 2)).toBeNull();
  });

  test('verdecktes Hindernis bricht den Marsch ab', () => {
    let s = world(['.....M~~'], 0);
    const first = run(s, move(5));
    s = first.state;
    expect(first.events.at(-1)).toMatchObject({ type: 'orderBlocked' });
    expect(s.units[0]).toMatchObject({ pos: 3, goto: null });
  });

  test('ungültige Befehle ändern nichts', () => {
    const s = world(['..~'], 0, true);
    const before = structuredClone(s);
    expect(applyCommand(s, 0, move(2)).ok).toBe(false);
    expect(applyCommand(s, 0, move(99)).ok).toBe(false);
    expect(applyCommand(s, 0, move(0)).ok).toBe(false);
    expect(applyCommand(s, 1, move(1)).ok).toBe(false);
    run(s, move(1));
    expect(s).toEqual(before);
  });

  test('drei eigene Kampfeinheiten versperren ein Feld', () => {
    const s = world(['....'], 0, true);
    for (const id of [2, 3]) s.units.push({ ...s.units[0]!, id, pos: 1 });
    expect(findPath(s, s.units[0]!, 1)).not.toBeNull();
    s.units.push({ ...s.units[0]!, id: 4, pos: 1 });
    expect(findPath(s, s.units[0]!, 1)).toBeNull();
  });

  test('Kampf- und zivile Einheit dürfen zusammen stehen', () => {
    const s = world(['....'], 0, true);
    s.units.push({ ...s.units[0]!, id: 2, type: 'worker', pos: 1 });
    expect(run(s, move(1)).state.units[0]).toMatchObject({ pos: 1 });
  });

  test('Straßen halbieren die Kosten', () => {
    const s = world(['.h.....M'], 0, true);
    s.map.tiles.forEach((t) => (t.road = true));
    expect(run(s, move(1)).state.units[0]).toMatchObject({ pos: 1, moves: 2 });
    expect(run(s, move(5)).state.units[0]).toMatchObject({ pos: 5, moves: 0 });
    expect(reachableTiles(s, s.units[0]!).size).toBe(5);
  });
});

describe('Sicht', () => {
  test('Gebirge ist sichtbar und verdeckt dahinter', () => {
    const s = world(['.M...M'], 0);
    expect(visibleFrom(s.map, 0, 2)).toEqual([5, 0, 1]);
  });

  test('Schritte melden neu entdeckte Felder', () => {
    const { events } = run(world(['......'], 0), move(1));
    expect(events[0]).toEqual({ type: 'step', unitId: 1, owner: 0, from: 0, to: 1, revealed: [3] });
  });

  test('Wegsuche verrät verdecktes Gelände nicht', () => {
    const open = world(['......'], 0);
    const blocked = world(['....M.'], 0);
    expect(findPath(open, open.units[0]!, 5)).toEqual(findPath(blocked, blocked.units[0]!, 5));
  });
});

test('ein Kundschafter kann jede Karte vollständig aufdecken', () => {
  for (const seed of [1, 2, 3, 4, 5, 6]) {
    let s = newGame(seed);
    const { id } = s.units.find((u) => u.type === 'scout')!;
    const scout = () => s.units.find((u) => u.id === id)!;
    // Allein unterwegs, damit niemand im Weg steht.
    s.units = [scout()];
    while (exploredShare(s, 0) < 1 && s.turn < 400) {
      if (needsOrders(scout())) {
        // Zum nächstgelegenen unbekannten Land. Die Auswahl darf hier die ganze Karte kennen.
        const goals = s.map.tiles
          .map((t, i) => ({ t, i }))
          .filter(({ t, i }) => !s.players[0]!.explored[i] && t.terrain !== 'coast' && t.terrain !== 'mountain')
          .sort((a, b) => distance(s.map, scout().pos, a.i) - distance(s.map, scout().pos, b.i));
        s = run(s, { type: 'moveUnit', unitId: id, target: goals[0]!.i }).state;
      } else {
        s = run(s, { type: 'endTurn' }).state;
      }
    }
    expect(exploredShare(s, 0), `Karte ${seed}, Runde ${s.turn}`).toBe(1);
    expect(s.turn).toBeLessThan(150);
  }
}, 60_000);

test('Spielstand übersteht das Speichern als JSON', () => {
  const s = run(newGame(9), { type: 'endTurn' }).state;
  expect(JSON.parse(JSON.stringify(s))).toEqual(s);
});

test('revealMap deckt die Karte nur für den eigenen Spieler auf', () => {
  const s = newGame(5, { civ: 'rome', rivals: 1 });
  const r = applyCommand(s, 0, { type: 'revealMap' });
  if (!r.ok) throw new Error(r.reason);
  expect(r.state.players[0]!.explored.every((x) => x === 1)).toBe(true);
  expect(r.state.players[1]!.explored).toEqual(s.players[1]!.explored);
  expect(exploredShare(s, 0)).toBeLessThan(1);
});
