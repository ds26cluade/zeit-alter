import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { Link } from '../src/online/link';
import type { LinkHooks, Step } from '../src/online/link';
import { joinRoom, openRoom, parseMessage, receive, seatOf, viewOf } from '../src/online/room';
import type { Room } from '../src/online/room';
import type { ServerMessage } from '../src/online/protocol';
import type { GameState } from '../src/engine/state';

/** Server im Speicher mit nachgemachten Verbindungen. */
class Table {
  room: Room;
  open: Fake[] = [];
  reachable = true;
  constructor() {
    this.room = openRoom('ABC234', { civ: 'rome', rivals: 0, difficulty: 'easy', world: 'continent', length: 'short' }, 'eins', 0);
    joinRoom(this.room, 'egypt', 'zwei', 0, 7);
  }
  connect = () => {
    if (!this.reachable) throw new Error('kein Netz');
    return new Fake(this) as unknown as WebSocket;
  };
  hear(from: Fake, text: string): void {
    if (text === 'ping') {
      from.deliver('pong');
      return;
    }
    const msg = parseMessage(text)!;
    if (msg.t === 'hello') from.seat = seatOf(this.room, msg.token);
    if (from.seat < 0) {
      from.deliver({ t: 'gone' });
      return;
    }
    const online = [0, 1].map((p) => this.open.some((f) => f.seat === p));
    const out = receive(this.room, from.seat, msg, online, Date.now());
    for (const m of out.reply) from.deliver(m);
    const seated = this.open.filter((f) => f.seat >= 0);
    for (const m of out.all) for (const f of seated) f.deliver(m);
    if (out.changed) for (const f of seated) f.deliver({ t: 'room', room: viewOf(this.room, f.seat, online, Date.now()) });
  }
}

class Fake {
  seat = -1;
  readyState = 0;
  mute = false;
  onopen?: () => void;
  onmessage?: (e: { data: string }) => void;
  onclose?: () => void;
  constructor(private table: Table) {
    setTimeout(() => {
      this.readyState = 1;
      this.table.open.push(this);
      this.onopen?.();
    });
  }
  send(text: string): void {
    if (!this.mute) setTimeout(() => this.table.hear(this, text));
  }
  deliver(msg: ServerMessage | 'pong'): void {
    const data = msg === 'pong' ? msg : JSON.stringify(msg);
    setTimeout(() => this.onmessage?.({ data }));
  }
  close(): void {
    if (this.readyState === 3) return;
    this.readyState = 3;
    this.table.open = this.table.open.filter((f) => f !== this);
    setTimeout(() => this.onclose?.());
  }
}

function player(table: Table, token: string, known: { seq: number; game: GameState } | null = null) {
  const seen = { steps: [] as Step[], states: 0, gone: 0, online: [] as boolean[] };
  const hooks: LinkHooks = {
    state: () => void seen.states++, step: async (s) => void seen.steps.push(s), room: () => undefined,
    connected: (on) => void seen.online.push(on), gone: () => void seen.gone++, outdated: () => { throw new Error('veraltet'); },
  };
  return { link: new Link({ code: 'ABC234', token }, known, hooks, table.connect), seen };
}
const settle = (g: GameState, p: number) => ({ type: 'foundCity' as const, unitId: g.units.find((u) => u.owner === p && u.type === 'settler')!.id });
const pass = (ms = 50) => vi.advanceTimersByTimeAsync(ms);

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

test('Befehle gelten erst, wenn der Server sie bestätigt, und erscheinen bei beiden', async () => {
  const table = new Table();
  const [a, b] = [player(table, 'eins'), player(table, 'zwei')];
  expect(await a.link.command({ type: 'upgradeAll' })).toMatch('Keine Verbindung');
  await pass();
  expect(a.link.online && b.link.online).toBe(true);
  const sent = a.link.command(settle(a.link.game!, 0));
  expect(a.link.game!.cities).toHaveLength(0);
  expect(await a.link.command({ type: 'upgradeAll' })).toMatch('unterwegs');
  await pass();
  expect(await sent).toBeNull();
  expect(b.link.game).toEqual(a.link.game);
  expect(b.seen.steps).toMatchObject([{ late: false, entry: { by: 0 } }]);
  const wrong = a.link.command({ type: 'declareWar', on: 1 });
  await pass();
  expect(await wrong).toBe('Ihr kennt euch noch nicht.');
});

test('Nach einem Abbruch holt das Gerät die verpassten Züge nach', async () => {
  const table = new Table();
  const [a, b] = [player(table, 'eins'), player(table, 'zwei')];
  await pass();
  table.reachable = false;
  table.open.find((f) => f.seat === 1)!.close();
  await pass();
  expect(b.link.online).toBe(false);
  a.link.command(settle(a.link.game!, 0));
  await pass();
  a.link.command({ type: 'upgradeAll' });
  await pass();
  table.reachable = true;
  await pass(20_000);
  expect(b.link.online).toBe(true);
  expect(b.link.game).toEqual(a.link.game);
  expect(b.seen.states).toBe(1);
  // Ein neu gestartetes Gerät macht mit seinem gespeicherten Stand genauso weiter.
  const again = player(table, 'zwei', { seq: b.link.seq, game: b.link.game! });
  await pass();
  expect(again.seen).toMatchObject({ states: 0, steps: [], online: [true] });
});

test('Schweigt der Server, wird neu verbunden und niemand wartet ewig', async () => {
  const table = new Table();
  const a = player(table, 'eins');
  await pass();
  table.open[0]!.mute = true;
  const sent = a.link.command({ type: 'upgradeAll' });
  await pass(10_100);
  expect(await sent).toMatch('Keine Verbindung');
  await pass(1000);
  expect(a.link.online).toBe(true);
});

test('Wer sich verrechnet, lädt den ganzen Stand', async () => {
  const table = new Table();
  const [a, b] = [player(table, 'eins'), player(table, 'zwei')];
  await pass();
  b.link.game!.players[0]!.gold += 7;
  a.link.command(settle(a.link.game!, 0));
  await pass();
  expect(b.seen).toMatchObject({ states: 2, steps: [] });
  expect(b.link.game).toEqual(a.link.game);
});

test('Ein ungültiger Schlüssel beendet die Verbindung', async () => {
  const c = player(new Table(), 'falsch');
  await pass(60_000);
  expect(c.seen).toMatchObject({ gone: 1, states: 0 });
});
