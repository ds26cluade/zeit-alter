import { describe, expect, test } from 'vitest';
import { applyCommand } from '../src/engine/commands';
import type { Command, GameEvent } from '../src/engine/commands';
import { newGame } from '../src/engine/newGame';
import { allyOf, dealTerms, teachable } from '../src/engine/pacts';
import { parseCommand } from '../src/engine/parse';
import { findPath } from '../src/engine/path';
import { allied, atWar, mayPass, relation } from '../src/engine/state';
import type { GameState, Tile } from '../src/engine/state';
import { addUnit } from '../src/engine/units';
import { parseSave } from '../src/engine/validate';
import { must } from './autoplay';

const at = (x: number, y = 13) => y * 40 + x;
/** Drei Völker, die sich kennen und in Frieden leben. Volk 1 wohnt nebenan, Volk 2 dahinter. */
function land(guest = false): GameState {
  let s = newGame(1, { civ: 'rome', rivals: guest ? 1 : 2, ...(guest ? { guest: 'egypt' as const } : {}) });
  s.units = [];
  s.map.tiles = s.map.tiles.map((): Tile => ({ terrain: 'grass' }));
  for (const [owner, pos] of [[0, at(8)], [1, at(13)], [2, at(25)]] as const) {
    const { id } = addUnit(s, 'settler', owner, pos);
    const r = applyCommand(s, owner, { type: 'foundCity', unitId: id });
    if (!r.ok) throw new Error(r.reason);
    s = r.state;
  }
  for (const c of s.cities) c.build = 'walls';
  for (const p of s.players) Object.assign(p, { gold: 200, research: 'tierzucht' });
  for (const p of s.players) p.explored.fill(1);
  for (const r of s.relations) r.met = true;
  for (let p = 0; p < 3; p++) for (let k = 0; k < 2; k++) addUnit(s, 'warrior', p, s.cities[p]!.pos);
  s.turn = 40;
  return s;
}
const why = (s: GameState, cmd: Command, player = 0) => {
  const r = applyCommand(s, player, cmd);
  return r.ok ? null : r.reason;
};
const army = (s: GameState, p: number, n: number) => { for (let k = 0; k < n; k++) addUnit(s, 'swordsman', p, at(8 + k, 16)); };

describe('Verträge', () => {
  test('Durchzug kostet Gold, öffnet die Grenzen und läuft ab', () => {
    const s = land();
    const scout = addUnit(s, 'scout', 0, at(11));
    expect(findPath(s, scout, at(13, 12))).toBeNull();
    let n = must(s, { type: 'propose', with: 1, deal: { kind: 'pass' } });
    expect([n.players[0]!.gold, n.players[1]!.gold]).toEqual([175, 225]);
    expect(mayPass(n, 0, 1)).toBe(true);
    expect(findPath(n, scout, at(13, 12))).not.toBeNull();
    expect(parseSave(JSON.stringify(n))).toEqual(n);
    expect(why(n, { type: 'declareWar', on: 1 })).toBe('Beende zuerst das Durchzugsrecht.');
    const events: GameEvent[] = [];
    n.turn = 59;
    n = must(n, { type: 'endTurn' }, events);
    expect(mayPass(n, 0, 1)).toBe(false);
    expect(events).toContainEqual({ type: 'pactEnded', a: 0, b: 1, by: null, kind: 'pass' });
  });

  test('wer kündigt, kann erst fünf Runden später angreifen', () => {
    const s = must(land(), { type: 'propose', with: 1, deal: { kind: 'pass' } });
    const n = must(s, { type: 'endPact', with: 1 });
    expect(mayPass(n, 0, 1)).toBe(false);
    expect(why(n, { type: 'declareWar', on: 1 })).toBe('Der Friedensvertrag gilt bis Runde 45.');
    expect(why(n, { type: 'endPact', with: 1 })).toBe('Mit diesem Volk gibt es keinen Vertrag.');
  });

  test('ein Bündnis braucht Vertrauen, und jedes Volk hat nur eines', () => {
    const s = land();
    const ally = { type: 'propose', with: 1, deal: { kind: 'ally' } } as const;
    expect(why(s, ally)).toMatch(/schafft Vertrauen/);
    relation(s, 0, 1)!.pass = 60;
    const n = must(s, ally);
    expect(allied(n, 0, 1)).toBe(true);
    expect(allyOf(n, 1)).toBe(0);
    expect(why(n, { type: 'propose', with: 2, deal: { kind: 'ally' } })).toBe('Du hast schon einen Verbündeten.');
    expect(why(n, { type: 'declareWar', on: 1 })).toMatch(/verbündet/);
    const duo = newGame(1, { civ: 'rome', rivals: 1 });
    duo.relations[0]!.met = true;
    expect(dealTerms(duo, 0, 1, { kind: 'ally' }).obstacle).toMatch(/drittes Volk/);
  });

  test('wer ein Volk angreift, hat auch dessen Verbündeten gegen sich', () => {
    const s = land();
    relation(s, 1, 2)!.ally = 70;
    const events: GameEvent[] = [];
    const n = must(s, { type: 'declareWar', on: 1 }, events);
    expect([atWar(n, 0, 1), atWar(n, 0, 2), atWar(n, 1, 2)]).toEqual([true, true, false]);
    expect(events).toContainEqual({ type: 'warDeclared', by: 2, on: 0, ally: 1 });
    relation(s, 0, 2)!.truce = 50;
    expect(atWar(must(s, { type: 'declareWar', on: 1 }), 0, 2)).toBe(false);
  });

  test('Technologien wechseln gegen Gold oder im Tausch den Besitzer', () => {
    const s = land();
    s.players[1]!.techs.push('toepferei', 'bergbau', 'schrift');
    s.players[0]!.techs.push('tierzucht');
    s.players[0]!.research = 'bogenschiessen';
    expect(teachable(s, 1, 0)).toEqual(['toepferei', 'bergbau']);
    const buy = { type: 'propose', with: 1, deal: { kind: 'tech', want: 'bergbau' } } as const;
    const n = must(s, buy);
    expect(n.players[0]!.techs).toContain('bergbau');
    expect(n.players[0]!.gold).toBe(150);
    expect(why(n, { ...buy, deal: { kind: 'tech', want: 'toepferei' } })).toBe('Das nächste Geschäft ist ab Runde 50 möglich.');
    const swap = must(s, { ...buy, deal: { kind: 'tech', want: 'bergbau', give: 'tierzucht' } });
    expect(swap.players[0]!.gold).toBe(175);
    expect(swap.players[1]!.techs).toContain('tierzucht');
    expect(must(s, { ...buy, deal: { kind: 'tech', give: 'tierzucht' } }).players[0]!.gold).toBe(225);
    expect(why(s, { ...buy, deal: { kind: 'tech', want: 'schrift' } })).toMatch(/noch nicht lernen/);
    s.players[0]!.gold = 10;
    expect(why(s, buy)).toBe('Dafür reicht dein Gold nicht.');
  });

  test('Tribut zahlt nur, wer das Heer fürchtet, und er bindet an den Frieden', () => {
    const s = land();
    const tax = { type: 'propose', with: 1, deal: { kind: 'tribute' } } as const;
    expect(why(s, tax)).toBe('Sie fürchten dein Heer nicht.');
    army(s, 0, 6);
    const n = must(s, tax);
    expect(n.players[0]!.gold).toBe(228);
    expect(why(n, tax)).toBe('Sie haben erst vor Kurzem gezahlt.');
    expect(why(n, { type: 'propose', with: 1, deal: { kind: 'pass' } })).toMatch(/nach/);
    expect(why(n, { type: 'declareWar', on: 1 })).toMatch(/Friedensvertrag/);
  });

  test('Frieden lässt sich erkaufen, aber nicht sofort', () => {
    const s = land();
    Object.assign(relation(s, 0, 1)!, { war: true, since: 39 });
    const pay = { type: 'propose', with: 1, deal: { kind: 'ransom' } } as const;
    expect(why(s, pay)).toMatch(/gerade erst/);
    relation(s, 0, 1)!.since = 36;
    const { price } = dealTerms(s, 0, 1, { kind: 'ransom' });
    expect(price).toBe(40);
    const n = must(s, pay);
    expect(atWar(n, 0, 1)).toBe(false);
    expect(n.players[0]!.gold).toBe(160);
  });

  test('ein Mensch antwortet selbst, auch auf die Drohung eines Computervolks', () => {
    const s = land();
    s.offers = [{ by: 1, to: 0, turn: 40, deal: { kind: 'tribute' }, price: -28 }];
    expect(parseSave(JSON.stringify(s))).toEqual(s);
    const paid = must(s, { type: 'answer', with: 1, accept: true });
    expect(paid.players[0]!.gold).toBe(172);
    expect(paid.offers).toEqual([]);
    expect(relation(paid, 0, 1)!.truce).toBe(50);
    expect(must(s, { type: 'answer', with: 1, accept: false }).players[0]!.gold).toBe(200);
    expect(why(paid, { type: 'answer', with: 1, accept: true })).toMatch(/gilt nicht mehr/);
  });

  test('wer nicht zahlt, hat in der nächsten Runde Krieg', () => {
    const s = land();
    army(s, 1, 8);
    for (const u of s.units) if (u.type === 'swordsman') u.pos = at(13 + (u.id % 3), 16);
    addUnit(s, 'settler', 1, at(13, 9));
    const r = applyCommand(s, 1, { type: 'foundCity', unitId: s.units.at(-1)!.id });
    if (!r.ok) throw new Error(r.reason);
    let n = r.state;
    relation(n, 0, 1)!.demand = 40;
    n.turn = 41;
    n = must(n, { type: 'endTurn' });
    expect(atWar(n, 0, 1)).toBe(true);
  });

  test('zwei Menschen schließen Verträge über Angebote', () => {
    const s = land(true);
    let n = must(s, { type: 'propose', with: 1, deal: { kind: 'ally' } });
    expect(allied(n, 0, 1)).toBe(false);
    const r = applyCommand(n, 1, { type: 'answer', with: 0, accept: true });
    if (!r.ok) throw new Error(r.reason);
    n = r.state;
    expect(allied(n, 0, 1)).toBe(true);
    expect(why(s, { type: 'propose', with: 1, deal: { kind: 'tribute' } })).toBe('Das geht nur bei Computervölkern.');
  });

  test('aus dem Netz kommen nur vollständige Vorschläge', () => {
    const ok = { type: 'propose', with: 1, deal: { kind: 'tech', want: 'bergbau' } };
    expect(parseCommand(ok)).toEqual(ok);
    for (const deal of [null, 'ally', { kind: 'x' }, { kind: 'ally', want: 'bergbau' }, { kind: 'tech', want: 'quatsch' }, { kind: 'tech', gold: 5 }]) expect(parseCommand({ ...ok, deal })).toBeNull();
  });
});
