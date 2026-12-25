import { CIVS } from '../data/civs';
import type { CivId } from '../data/civs';
import { applyCommand } from '../engine/commands';
import type { Command, GameEvent } from '../engine/commands';
import { isAlive } from '../engine/diplomacy';
import { newGame } from '../engine/newGame';
import type { GameSetup } from '../engine/newGame';
import { parseCommand } from '../engine/parse';
import type { GameState } from '../engine/state';
import { restore } from '../engine/validate';
import { hashState } from './protocol';
import type { ClientMessage, Entry, RoomInfo, RoomView, ServerMessage } from './protocol';

/** So lange wartet man auf den anderen, bevor man die Runde ohne ihn beenden darf. */
export const PATIENCE = 24 * 3600_000;
/** Räume ohne zweiten Mitspieler verfallen nach zwei Wochen, laufende nach drei Monaten ohne Zug. */
const WAITING_TTL = 14 * 24 * 3600_000;
const PLAYING_TTL = 90 * 24 * 3600_000;
/** So viele Befehle merkt sich der Raum, damit ein zurückkehrendes Gerät sieht, was geschehen ist. */
const LOG = 400;

interface Seat {
  token: string;
  civ: CivId;
  ready: boolean;
  /** Seit wann die Runde für diesen Platz beendet ist. */
  since: number;
  /** Zuletzt verbunden. */
  seen: number;
  left: boolean;
}

/** Alles, was der Server über eine Partie weiß. Enthält nur JSON-taugliche Werte. */
export interface Room {
  code: string;
  setup: GameSetup;
  seats: Seat[];
  game: GameState | null;
  seq: number;
  log: Entry[];
  touched: number;
}

export interface Outcome {
  /** Nachrichten an das Gerät, das gefragt hat. */
  reply: ServerMessage[];
  /** Nachrichten an alle Geräte im Raum. */
  all: ServerMessage[];
  /** Raum hat sich geändert: speichern und allen die Übersicht schicken. */
  changed: boolean;
  /** Niemand spielt mehr, der Raum wird gelöscht. */
  closed: boolean;
}

const seat = (token: string, civ: CivId, now: number): Seat => ({ token, civ, ready: false, since: 0, seen: now, left: false });

export function openRoom(code: string, setup: GameSetup, token: string, now: number): Room {
  return { code, setup, seats: [seat(token, setup.civ, now)], game: null, seq: 0, log: [], touched: now };
}

export const infoOf = (room: Room): RoomInfo => ({ code: room.code, open: room.seats.length < 2 && !room.game, setup: room.setup });

/** Setzt den zweiten Menschen an den Tisch und beginnt die Partie. Liefert den Grund, wenn das nicht geht. */
export function joinRoom(room: Room, civ: unknown, token: string, now: number, seed: number): string | null {
  if (!infoOf(room).open) return 'In diesem Raum spielen schon zwei.';
  if (typeof civ !== 'string' || !Object.hasOwn(CIVS, civ)) return 'Dieses Volk gibt es nicht.';
  if (civ === room.setup.civ) return `Die ${CIVS[room.setup.civ].people} sind schon vergeben.`;
  room.game = newGame(seed, { ...room.setup, guest: civ as CivId });
  room.seats.push(seat(token, civ as CivId, now));
  room.seq = 1;
  room.touched = now;
  return null;
}

export const seatOf = (room: Room, token: unknown): number => room.seats.findIndex((s) => !s.left && s.token === token);

/** Zeitpunkt, zu dem der Raum verfällt, wenn nichts mehr geschieht. */
export const expiry = (room: Room): number => room.touched + (room.game ? PLAYING_TTL : WAITING_TTL);

/** Plätze, auf deren Zustimmung das Rundenende wartet. */
const deciding = (room: Room): number[] =>
  (room.game && !room.game.outcome ? room.game.humans.filter((p) => isAlive(room.game!, p)) : []);

/** Millisekunden, bis `me` die Runde allein beenden darf. */
function patience(room: Room, me: number, online: boolean[], now: number): number | null {
  if (!room.seats[me]!.ready) return null;
  const late = deciding(room).filter((p) => !room.seats[p]!.ready);
  if (!late.length) return null;
  const from = Math.max(room.seats[me]!.since, ...late.map((p) => (online[p] ? now : room.seats[p]!.seen)));
  return Math.max(0, from + PATIENCE - now);
}

export function viewOf(room: Room, me: number, online: boolean[], now: number): RoomView {
  return {
    code: room.code, setup: room.setup, seat: me,
    seats: room.seats.map((s, k) => ({ civ: s.civ, ready: s.ready, online: !!online[k], left: s.left })),
    patience: patience(room, me, online, now),
  };
}

/** Der Stand für ein Gerät, das `seq` schon kennt: die verpassten Befehle, sonst alles. */
function catchUp(room: Room, seq: number, hash: number): ServerMessage[] {
  if (!room.game) return [];
  const known = room.log.findIndex((e) => e.seq === seq);
  // Zum ersten gemerkten Befehl gibt es keine Prüfsumme davor. Passt der Stand nicht, merkt es das Gerät beim Nachrechnen.
  const start = room.log[0]?.seq === seq + 1;
  if (!start && (known < 0 || room.log[known]!.hash !== hash)) return [{ t: 'state', seq: room.seq, game: room.game }];
  const missed = room.log.slice(known + 1);
  return missed.length ? [{ t: 'did', entries: missed }] : [];
}

/** Führt einen Befehl aus und merkt ihn sich. Liefert den Grund, wenn er nicht möglich ist. */
function run(room: Room, by: number, cmd: Command, out: Outcome, id?: number): string | null {
  const result = attempt(room.game!, by, cmd);
  if (!result.ok) return result.reason;
  room.game = result.state;
  const entry: Entry = { seq: ++room.seq, by, cmd, hash: hashState(result.state), ...(id === undefined ? {} : { id }) };
  room.log.push(entry);
  if (room.log.length > LOG) room.log.splice(0, room.log.length - LOG);
  out.all.push({ t: 'did', entries: [entry] });
  out.changed = true;
  // Wer angegriffen wird, nachdem er seine Runde beendet hat, darf noch einmal antworten.
  for (const p of victims(result.events, by)) if (room.seats[p]) room.seats[p]!.ready = false;
  return null;
}

/** Ein Fehler im Regelwerk darf nur diesen Zug kosten, nicht den Raum. Der alte Stand bleibt unberührt. */
function attempt(game: GameState, by: number, cmd: Command): ReturnType<typeof applyCommand> {
  try {
    return applyCommand(game, by, cmd);
  } catch (error) {
    console.error(cmd.type, error);
    return { ok: false, reason: 'Der Server konnte diesen Zug nicht ausführen.' };
  }
}

function victims(events: GameEvent[], by: number): Set<number> {
  const hit = new Set<number>();
  for (const e of events) {
    if (e.type === 'warDeclared' && e.by === by) hit.add(e.on);
    else if (e.type === 'combat' && e.attacker.owner === by) hit.add(e.defender.owner);
    else if ((e.type === 'unitCaptured' || e.type === 'cityCaptured') && e.by === by) hit.add(e.from);
  }
  return hit;
}

function endRound(room: Room, out: Outcome): void {
  const reason = run(room, room.game!.humans[0]!, { type: 'endTurn' }, out);
  if (reason !== null) throw new Error(reason);
  for (const s of room.seats) s.ready = false;
}

/** Verarbeitet eine Nachricht von Platz `me`. `online` sagt, wer gerade verbunden ist. */
export function receive(room: Room, me: number, msg: ClientMessage, online: boolean[], now: number): Outcome {
  const out: Outcome = { reply: [], all: [], changed: false, closed: false };
  const mine = room.seats[me]!;
  mine.seen = now;
  switch (msg.t) {
    case 'hello':
      out.reply.push(...catchUp(room, msg.seq, msg.hash));
      out.changed = true;
      return out;
    case 'sync':
      if (room.game) out.reply.push({ t: 'state', seq: room.seq, game: room.game });
      return out;
    case 'leave':
      return leave(room, me, out, now);
  }
  if (!room.game) return out;
  room.touched = now;
  if (msg.t === 'do') {
    const reason = mine.ready ? 'Du hast die Runde schon beendet.' : run(room, me, msg.cmd, out, msg.id);
    if (reason !== null) out.reply.push({ t: 'no', id: msg.id, reason });
    return out;
  }
  if (!deciding(room).includes(me)) return out;
  if (msg.t === 'ready') {
    if (mine.ready === msg.on) return out;
    mine.ready = msg.on;
    mine.since = now;
    out.changed = true;
  } else if (patience(room, me, online, now) !== 0) return out;
  if (msg.t === 'force' || deciding(room).every((p) => room.seats[p]!.ready)) endRound(room, out);
  return out;
}

/** Der Computer übernimmt das Volk, damit der andere weiterspielen kann. */
function leave(room: Room, me: number, out: Outcome, now: number): Outcome {
  room.seats[me]!.left = true;
  room.seats[me]!.ready = false;
  room.touched = now;
  out.changed = true;
  if (room.game && !room.game.outcome && room.game.humans.length > 1) run(room, me, { type: 'retire' }, out);
  const stay = room.seats.some((s) => !s.left);
  out.closed = !stay || !room.game || (!room.game.outcome && !deciding(room).length);
  if (out.closed) out.all.push({ t: 'gone' });
  // Wer nur noch auf den Aussteiger gewartet hat, kommt sofort weiter.
  else if (deciding(room).length && deciding(room).every((p) => room.seats[p]!.ready)) endRound(room, out);
  return out;
}

const whole = (v: unknown): v is number => Number.isSafeInteger(v) && (v as number) >= 0;

/** Prüft eine Nachricht aus dem Netz. */
export function parseMessage(text: string): ClientMessage | null {
  let raw: Record<string, unknown>;
  try {
    raw = JSON.parse(text);
  } catch {
    return null;
  }
  switch (raw?.t) {
    case 'hello': return typeof raw.token === 'string' && whole(raw.seq) && whole(raw.hash) ? { t: 'hello', token: raw.token, seq: raw.seq, hash: raw.hash } : null;
    case 'ready': return typeof raw.on === 'boolean' ? { t: 'ready', on: raw.on } : null;
    case 'force': case 'sync': case 'leave': return { t: raw.t };
    case 'do': {
      const cmd = parseCommand(raw.cmd);
      return cmd && whole(raw.id) ? { t: 'do', id: raw.id, cmd } : null;
    }
    default: return null;
  }
}

/** Hebt einen gespeicherten Raum auf die heutigen Regeln. Ändert sich dabei der Stand, laden alle Geräte ihn neu. */
export function reviveRoom(room: Room): Room {
  if (!room.game) return room;
  const before = room.game.version;
  const game = restore(room.game);
  if (!game) throw new Error('Der gespeicherte Raum ist nicht lesbar.');
  return { ...room, game, log: (before as number) === game.version ? room.log : [] };
}
