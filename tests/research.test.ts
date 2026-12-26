import { expect, test } from 'vitest';
import { TECHS } from '../src/data/techs';
import { applyCommand } from '../src/engine/commands';
import type { Command } from '../src/engine/commands';
import { playerIncome } from '../src/engine/city';
import { newGame } from '../src/engine/newGame';
import { parseCommand } from '../src/engine/parse';
import { researchPrice } from '../src/engine/research';
import type { GameState } from '../src/engine/state';

const buy: Command = { type: 'buyResearch' };

function run(state: GameState, cmd: Command): GameState {
  const r = applyCommand(state, 0, cmd);
  if (!r.ok) throw new Error(r.reason);
  return r.state;
}

/** Ein Volk mit Hauptstadt, das an der Schrift forscht. */
function start(gold: number, science = 0): GameState {
  let g = newGame(5, { civ: 'rome', rivals: 0 });
  g = run(g, { type: 'foundCity', unitId: g.units.find((u) => u.type === 'settler')!.id });
  Object.assign(g.players[0]!, { techs: ['ackerbau', 'toepferei'], research: 'schrift', gold, science });
  return g;
}

test('gekaufte Forschung ist nach der Runde fertig und kostet 4 Gold je fehlendem Punkt', () => {
  const before = start(200, 10);
  expect(researchPrice(before, 0)).toBe((TECHS.schrift.cost - 10) * 4);
  const paid = run(before, buy);
  expect(paid.players[0]).toMatchObject({ gold: 200 - 120, research: 'schrift' });
  expect(paid.players[0]!.techs).not.toContain('schrift');
  const { science } = playerIncome(paid, 0);
  const next = run(paid, { type: 'endTurn' });
  expect(next.players[0]!.techs).toContain('schrift');
  expect(next.players[0]!.science).toBe(science);
});

test('ohne genug Gold, ohne Auswahl und kurz vor dem Ziel lässt sich nichts kaufen', () => {
  const reason = (g: GameState) => { const r = applyCommand(g, 0, buy); return r.ok ? null : r.reason; };
  expect(reason(start(119, 10))).toBe('Dafür reicht das Gold nicht.');
  expect(reason(start(900, TECHS.schrift.cost - 1))).toMatch(/ohnehin fertig/);
  const idle = start(900);
  idle.players[0]!.research = null;
  expect(reason(idle)).toMatch(/Wähle zuerst/);
  // Bezahlt ist bezahlt, ein zweiter Kauf kostet nichts mehr.
  expect(reason(run(start(900), buy))).toMatch(/ohnehin fertig/);
});

test('je Runde wird höchstens eine Technologie fertig, auch wenn man nach dem Kauf wechselt', () => {
  let g = run(start(2000), buy);
  g = run(g, { type: 'setResearch', tech: 'bergbau' });
  expect(researchPrice(g, 0)).toBeNull();
  const known = g.players[0]!.techs.length;
  g = run(g, { type: 'endTurn' });
  expect(g.players[0]!.techs.length).toBe(known + 1);
  // Der Rest der bezahlten Forschung bleibt erhalten.
  expect(g.players[0]!.science).toBeGreaterThanOrEqual(TECHS.schrift.cost - TECHS.bergbau.cost);
});

test('der Kauf ist auch in einer Partie zu zweit erlaubt', () => {
  expect(parseCommand({ type: 'buyResearch', gold: 5 })).toEqual(buy);
});
