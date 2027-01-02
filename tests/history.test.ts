import { expect, test } from 'vitest';
import { applyCommand, playAutomatically } from '../src/engine/commands';
import type { GameEvent } from '../src/engine/commands';
import { highlights, leads, recordDeeds } from '../src/engine/history';
import type { Deed } from '../src/engine/history';
import { newGame } from '../src/engine/newGame';
import { score } from '../src/engine/state';
import { parseSave } from '../src/engine/validate';
import { deedText } from '../src/ui/review';

const turn = (s: ReturnType<typeof newGame>) => {
  const r = applyCommand(s, 0, { type: 'endTurn' });
  if (!r.ok) throw new Error(r.reason);
  return r.state;
};

test('eine ganze Partie wird lückenlos aufgezeichnet', () => {
  let s = newGame(5, { civ: 'celts', rivals: 3 });
  while (!s.outcome) s = playAutomatically(s, 0).state;
  const { from, points, deeds } = s.history!;
  expect(from).toBe(1);
  expect(points.every((l) => l.length === s.turn)).toBe(true);
  expect(points[s.outcome.player]!.at(-1)).toBe(score(s, s.outcome.player).total);
  expect(deeds.every((d, k) => d.turn <= s.turn && (!k || d.turn >= deeds[k - 1]!.turn))).toBe(true);
  // Jedes Zeitalter erreicht nur einer als Erster.
  const eras = deeds.flatMap((d) => (d.kind === 'era' ? [d.era] : []));
  expect(new Set(eras).size).toBe(eras.length);
  expect(eras.length).toBeGreaterThan(1);
  expect(parseSave(JSON.stringify(s))).toEqual(s);
  for (const d of deeds) expect(deedText(s, 0, d)).not.toMatch(/undefined/);
});

test('ein älterer Spielstand zeichnet ab dem Weiterspielen auf', () => {
  let s = newGame(5, { civ: 'rome', rivals: 1 });
  s.turn = 40;
  expect(s.history).toBeUndefined();
  expect(parseSave(JSON.stringify(s))).toEqual(s);
  s = turn(turn(s));
  expect(s.history!.from).toBe(40);
  expect(s.history!.points.map((l) => l.length)).toEqual([2, 2]);
});

test('ein beschädigter Verlauf wird abgelehnt', () => {
  const s = turn(newGame(5, { civ: 'rome', rivals: 1 }));
  const broken = (change: (h: NonNullable<typeof s.history>) => void) => {
    const n = structuredClone(s);
    change(n.history!);
    return () => parseSave(JSON.stringify(n));
  };
  const fails = (f: () => unknown) => {
    try {
      return f() === null;
    } catch {
      return true;
    }
  };
  expect(fails(broken((h) => h.points[0]!.push(3)))).toBe(true);
  expect(fails(broken((h) => h.deeds.push({ turn: 1, by: 0, kind: 'war' } as Deed)))).toBe(true);
  expect(fails(broken((h) => h.points.pop()))).toBe(true);
  expect(fails(broken(() => {}))).toBe(false);
});

test('wer vorn lag, kurze Wechsel zählen nicht', () => {
  const a = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 10, 10, 10, 10, 10, 10];
  const b = [0, 0, 9, 0, 0, 0, 0, 8, 9, 9, 11, 12, 13, 14, 15, 16];
  expect(leads({ from: 10, points: [a, b], deeds: [] })).toEqual([{ player: 0, from: 10, to: 19 }, { player: 1, from: 20, to: 25 }]);
  expect(leads({ from: 1, points: [[3, 1, 1, 1, 1, 1, 1], [1, 2, 3, 4, 5, 6, 7]], deeds: [] })).toEqual([{ player: 1, from: 1, to: 7 }]);
});

test('zwei Völker erreichen dasselbe Zeitalter in einer Runde, es zählt das erste', () => {
  const s = newGame(5, { civ: 'rome', rivals: 1 });
  for (const p of s.players) p.techs.push('mauerwerk');
  const events: GameEvent[] = [{ type: 'techDone', player: 1, tech: 'mauerwerk' }, { type: 'techDone', player: 0, tech: 'mauerwerk' }];
  recordDeeds(s, events, 30);
  expect(s.history!.deeds).toEqual([{ turn: 30, by: 1, kind: 'era', era: 1 }]);
});

test('die wichtigsten Ereignisse bleiben in ihrer Reihenfolge', () => {
  const war = (turn: number, by: number): Deed => ({ turn, by, kind: 'war', on: by === 2 ? 1 : 2 });
  const deeds: Deed[] = [war(5, 1), { turn: 9, by: 1, kind: 'circled' }, war(12, 2), war(20, 0), { turn: 30, by: 2, kind: 'eliminated', on: 1 }];
  expect(highlights({ from: 1, points: [], deeds }, 0, 3).map((d) => d.turn)).toEqual([9, 20, 30]);
});
