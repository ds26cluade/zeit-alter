import { expect, test } from 'vitest';
import { playTurn } from '../src/ai/ai';
import { applyCommand } from '../src/engine/commands';
import type { Command } from '../src/engine/commands';
import { newGame } from '../src/engine/newGame';
import type { GameSetup } from '../src/engine/newGame';
import { relation } from '../src/engine/state';
import type { GameState } from '../src/engine/state';
import { restore } from '../src/engine/validate';
import { hashState, parseCode } from '../src/online/protocol';
import type { ClientMessage, ServerMessage } from '../src/online/protocol';
import { PATIENCE, expiry, infoOf, joinRoom, openRoom, parseMessage, receive, reviveRoom, seatOf, viewOf } from '../src/online/room';
import type { Room } from '../src/online/room';

const SETUP: GameSetup = { civ: 'rome', rivals: 1, difficulty: 'easy', world: 'continent', length: 'short' };
const BOTH = [true, true];

function table(setup: Partial<GameSetup> = {}): Room {
  const room = openRoom('ABC234', { ...SETUP, ...setup }, 'eins', 0);
  expect(joinRoom(room, 'egypt', 'zwei', 0, 7)).toBeNull();
  return room;
}
const settler = (s: GameState, p: number) => s.units.find((u) => u.owner === p && u.type === 'settler')!.id;
const found = (room: Room, p: number, id = 1): ClientMessage => ({ t: 'do', id, cmd: { type: 'foundCity', unitId: settler(room.game!, p) } });
const say = (room: Room, me: number, msg: ClientMessage, now = 0, online = BOTH) => receive(room, me, msg, online, now);

/** Gerät eines Spielers: rechnet nach, was der Server meldet. */
class Device {
  seq = 0;
  game: GameState | null = null;
  take(messages: ServerMessage[]): void {
    for (const m of messages) {
      if (m.t === 'state') Object.assign(this, { seq: m.seq, game: restore(JSON.parse(JSON.stringify(m.game))) });
      if (m.t !== 'did') continue;
      for (const e of m.entries) {
        expect(e.seq).toBe(this.seq + 1);
        const r = applyCommand(this.game!, e.by, e.cmd);
        if (!r.ok) throw new Error(r.reason);
        this.seq = e.seq;
        this.game = r.state;
        expect(hashState(r.state)).toBe(e.hash);
      }
    }
  }
  hello = (token: string): ClientMessage => ({ t: 'hello', token, seq: this.seq, hash: this.game ? hashState(this.game) : 0 });
}

test('Raumcodes verzeihen Kleinschreibung und Lücken, aber keine fremden Zeichen', () => {
  expect(parseCode(' abc-234 ')).toBe('ABC234');
  for (const bad of ['ABC23', 'ABC2345', 'ABC10O', 'ÄBC234', '']) expect(parseCode(bad)).toBeNull();
});

test('Ein Raum nimmt genau einen zweiten Menschen mit einem freien Volk auf', () => {
  const room = openRoom('ABC234', SETUP, 'eins', 0);
  expect(infoOf(room)).toEqual({ code: 'ABC234', open: true, setup: SETUP });
  expect(joinRoom(room, 'rome', 'zwei', 0, 7)).toMatch('vergeben');
  expect(joinRoom(room, 'mars', 'zwei', 0, 7)).not.toBeNull();
  expect(joinRoom(room, 'egypt', 'zwei', 0, 7)).toBeNull();
  expect(room.game!.players).toHaveLength(3);
  expect(joinRoom(room, 'greece', 'drei', 0, 7)).toMatch('schon zwei');
  expect([seatOf(room, 'eins'), seatOf(room, 'zwei'), seatOf(room, 'drei'), seatOf(room, undefined)]).toEqual([0, 1, -1, -1]);
});

test('Beide ziehen gleichzeitig, die Runde endet erst mit beiden', () => {
  const room = table();
  expect(say(room, 1, found(room, 1)).all).toHaveLength(1);
  expect(say(room, 0, found(room, 0)).all).toHaveLength(1);
  // Fremde Einheiten gehorchen nicht.
  const own = room.game!.units.find((u) => u.owner === 1)!.id;
  expect(say(room, 0, { t: 'do', id: 5, cmd: { type: 'skipUnit', unitId: own } })).toMatchObject({ all: [], changed: false, reply: [{ t: 'no', id: 5 }] });
  say(room, 0, { t: 'ready', on: true });
  expect(room.game!.turn).toBe(1);
  expect(say(room, 0, { t: 'do', id: 2, cmd: { type: 'upgradeAll' } }).reply).toMatchObject([{ t: 'no', reason: 'Du hast die Runde schon beendet.' }]);
  say(room, 0, { t: 'ready', on: false });
  say(room, 1, { t: 'ready', on: true });
  expect(room.game!.turn).toBe(1);
  const end = say(room, 0, { t: 'ready', on: true });
  expect(end.all).toMatchObject([{ t: 'did', entries: [{ cmd: { type: 'endTurn' } }] }]);
  expect(room.game!.turn).toBe(2);
  expect(room.seats.map((s) => s.ready)).toEqual([false, false]);
});

test('Wer nach seinem Rundenende angegriffen wird, darf noch antworten', () => {
  const room = table();
  relation(room.game!, 0, 1)!.met = true;
  say(room, 1, { t: 'ready', on: true });
  say(room, 0, { t: 'do', id: 1, cmd: { type: 'declareWar', on: 1 } });
  expect(room.seats[1]!.ready).toBe(false);
});

test('Ohne den anderen geht es erst nach einem Tag weiter', () => {
  const room = table();
  const away = [true, false];
  say(room, 1, { t: 'hello', token: 'zwei', seq: 0, hash: 0 }, 1000);
  expect(viewOf(room, 0, away, 2000).patience).toBeNull();
  say(room, 0, { t: 'ready', on: true }, 5000, away);
  expect(viewOf(room, 0, away, 5000).patience).toBe(PATIENCE);
  say(room, 0, { t: 'force' }, 5000 + PATIENCE - 1, away);
  expect(room.game!.turn).toBe(1);
  expect(viewOf(room, 0, BOTH, 5000 + PATIENCE).patience).toBe(PATIENCE);
  say(room, 0, { t: 'force' }, 5000 + PATIENCE, away);
  expect(room.game!.turn).toBe(2);
});

test('Ein Aussteiger hält niemanden auf, und mit dem Letzten schließt der Raum', () => {
  const room = table();
  say(room, 0, { t: 'ready', on: true });
  const out = say(room, 1, { t: 'leave' });
  expect(out.closed).toBe(false);
  expect(room.game).toMatchObject({ turn: 2, humans: [0] });
  expect(seatOf(room, 'zwei')).toBe(-1);
  say(room, 0, { t: 'ready', on: true });
  expect(room.game!.turn).toBe(3);
  expect(say(room, 0, { t: 'leave' })).toMatchObject({ closed: true, all: [{ t: 'gone' }] });
  const waiting = openRoom('ABC234', SETUP, 'eins', 0);
  expect(say(waiting, 0, { t: 'leave' }).closed).toBe(true);
});

test('Ein zurückkehrendes Gerät bekommt nur, was ihm fehlt', () => {
  const room = table();
  const [a, b] = [new Device(), new Device()];
  a.take(say(room, 0, a.hello('eins')).reply);
  b.take(say(room, 1, b.hello('zwei')).reply);
  for (const p of [0, 1]) {
    const { all } = say(room, p, found(room, p));
    a.take(all);
    if (p === 0) b.take(all);
  }
  for (const p of [0, 1]) a.take(say(room, p, { t: 'ready', on: true }).all);
  const missed = say(room, 1, b.hello('zwei')).reply;
  expect(missed).toMatchObject([{ t: 'did', entries: [{ by: 1 }, { cmd: { type: 'endTurn' } }] }]);
  b.take(missed);
  expect(b.game).toEqual(a.game);
  expect(say(room, 1, b.hello('zwei')).reply).toEqual([]);
  // Wer sich verrechnet hat, bekommt den ganzen Stand.
  b.game!.players[1]!.gold += 5;
  expect(say(room, 1, b.hello('zwei')).reply).toMatchObject([{ t: 'state' }]);
});

test('Ungültige Nachrichten werden verworfen', () => {
  for (const bad of ['', 'x', 'null', '1', '{}', '{"t":"do"}', '{"t":"do","id":1,"cmd":{"type":"endTurn"}}', '{"t":"do","id":-1,"cmd":{"type":"upgradeAll"}}', '{"t":"hello","token":5,"seq":0,"hash":0}', '{"t":"ready"}']) expect(parseMessage(bad)).toBeNull();
  expect(parseMessage('{"t":"leave","x":1}')).toEqual({ t: 'leave' });
  expect(parseMessage('{"t":"do","id":1,"cmd":{"type":"upgradeAll"}}')).toEqual({ t: 'do', id: 1, cmd: { type: 'upgradeAll' } });
});

test('Räume verfallen, und gespeicherte lassen sich wieder öffnen', () => {
  const room = table();
  expect(expiry(openRoom('ABC234', SETUP, 'eins', 0))).toBeLessThan(expiry(room));
  expect(reviveRoom(JSON.parse(JSON.stringify(room)))).toEqual(room);
  const { humans: _h, ...old } = newGame(3, SETUP);
  expect(reviveRoom({ ...room, game: { ...old, version: 10 } as unknown as GameState, log: [{ seq: 1, by: 0, cmd: { type: 'upgradeAll' }, hash: 0 }] })).toMatchObject({ log: [], game: { humans: [0] } });
});

/** Überträgt den neuen Stand in die vorhandenen Objekte, weil der Computerspieler sie im Lauf seines Zugs festhält. */
function mirror(target: object, source: object): void {
  const [t, s] = [target as Record<string, unknown>, source as Record<string, unknown>];
  for (const k of Object.keys(t)) if (!(k in s)) delete t[k];
  for (const [k, v] of Object.entries(s)) {
    const old = t[k];
    if (Array.isArray(v) && Array.isArray(old) && (k === 'units' || k === 'cities')) {
      t[k] = v.map((x: { id: number }) => {
        const same = old.find((o: { id: number }) => o.id === x.id);
        if (same) mirror(same, x);
        return same ?? structuredClone(x);
      });
    } else t[k] = structuredClone(v);
  }
}

test('Eine ganze Partie über den Raum: Beide Geräte bleiben auf demselben Stand', () => {
  const room = table({ world: 'islands' });
  const devices = [new Device(), new Device()];
  devices.forEach((d, p) => d.take(say(room, p, d.hello(p ? 'zwei' : 'eins')).reply));
  const tell = (messages: ServerMessage[]) => devices.forEach((d) => d.take(messages));
  let commands = 0;
  while (!room.game!.outcome && room.game!.turn < 45) {
    for (const p of [0, 1]) {
      const view = structuredClone(room.game!);
      const act = (cmd: Command): boolean => {
        const msg = parseMessage(JSON.stringify({ t: 'do', id: ++commands, cmd }));
        if (!msg) throw new Error(JSON.stringify(cmd));
        const out = say(room, p, msg);
        tell(out.all);
        mirror(view, room.game!);
        return out.all.length > 0;
      };
      playTurn(view, p, [], act);
      tell(say(room, p, { t: 'ready', on: true }).all);
    }
  }
  expect(commands).toBeGreaterThan(150);
  expect(room.game!.cities.filter((c) => c.owner < 2).length).toBeGreaterThan(3);
  for (const d of devices) expect(d.game).toEqual(JSON.parse(JSON.stringify(room.game)));
});
