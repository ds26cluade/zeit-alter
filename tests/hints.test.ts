import { beforeEach, expect, test } from 'vitest';
import type { GameEvent } from '../src/engine/events';
import { newGame } from '../src/engine/newGame';
import { HINTS, Hints } from '../src/ui/hints';
import type { HintContext } from '../src/ui/hints';
import { setSetting } from '../src/ui/settings';
import { soundFor } from '../src/ui/sound';

const start = (): HintContext => {
  const game = newGame(3, { civ: 'rome', rivals: 2 });
  return { game, player: 0, unit: game.units[0]!, city: null, pending: false, targets: 0, site: null, next: 'Nächste Einheit' };
};

beforeEach(() => {
  setSetting('hinweise', 'an');
  setSetting('hinweise-gelernt', '');
});

test('ein Hinweis verschwindet, sobald man ihn befolgt hat', () => {
  const hints = new Hints();
  const c = start();
  expect(hints.pick(c)?.id).toBe('gruenden');
  hints.learn('foundCity');
  expect(hints.pick(c)).toBeNull();
});

test('nicht befolgte Hinweise enden nach der nächsten Runde', () => {
  const hints = new Hints();
  const c = start();
  hints.pick(c);
  c.game.turn = 2;
  expect(hints.pick(c)?.id).toBe('gruenden');
  c.game.turn = 3;
  expect(hints.pick(c)).toBeNull();
});

test('abgeschaltet erscheint nichts, eingeschaltet beginnt es von vorn', () => {
  const hints = new Hints();
  const c = start();
  hints.learn('foundCity');
  hints.toggle(false);
  expect(hints.pick(c)).toBeNull();
  hints.toggle(true);
  expect(hints.pick(c)?.id).toBe('gruenden');
});

test('jeder Hinweis hat eine eigene Kennung und passt auf den kleinen Bildschirm', () => {
  expect(new Set(HINTS.map((h) => h.id)).size).toBe(HINTS.length);
  for (const h of HINTS) expect(h.text.length).toBeLessThan(160);
});

test('von mehreren Ereignissen klingt nur das wichtigste', () => {
  const events: GameEvent[] = [
    { type: 'built', cityId: 1, item: 'granary' },
    { type: 'techDone', player: 0, tech: 'schrift' },
    { type: 'warDeclared', by: 1, on: 0 },
    { type: 'turnStarted', turn: 9 },
  ];
  expect(soundFor(events, 0, () => true, false)).toBe('war');
  expect(soundFor(events.filter((e) => e.type !== 'warDeclared'), 0, () => true, false)).toBe('tech');
  // Fremde Fortschritte bleiben stumm.
  expect(soundFor([{ type: 'techDone', player: 1, tech: 'schrift' }, { type: 'built', cityId: 5, item: 'granary' }], 0, () => false, false)).toBeNull();
  expect(soundFor([...events, { type: 'gameOver' }], 0, () => true, true)).toBe('win');
});
