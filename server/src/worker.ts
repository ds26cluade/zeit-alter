import { DurableObject } from 'cloudflare:workers';
import type { GameSetup } from '../../src/engine/newGame';
import { parseSetup } from '../../src/engine/parse';
import { CODE_LENGTH, CODE_LETTERS, parseCode } from '../../src/online/protocol';
import type { RoomInfo, ServerMessage, Ticket } from '../../src/online/protocol';
import { expiry, infoOf, joinRoom, openRoom, parseMessage, receive, reviveRoom, seatOf, viewOf } from '../../src/online/room';
import type { Room } from '../../src/online/room';

interface Env {
  ROOMS: DurableObjectNamespace<GameRoom>;
  LIMIT: RateLimit;
  ORIGINS: string;
}

/** Mehr braucht keine Anfrage und keine Nachricht. */
const MAX_TEXT = 2000;
/** Zwei Mitspieler mit je ein paar offenen Fenstern. */
const MAX_SOCKETS = 8;

/** Verbindet die Raumlogik aus `src/online/room.ts` mit Speicher und Verbindungen. */
export class GameRoom extends DurableObject<Env> {
  /** Im Speicher gehaltener Raum. Nach einem Ruhezustand wird er beim ersten Zugriff neu geladen. */
  private room: Room | null | undefined;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    // Lebenszeichen beantwortet Cloudflare, ohne den Raum zu wecken.
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong'));
  }

  private load(): Room | null {
    if (this.room === undefined) {
      const saved = this.ctx.storage.kv.get<Room>('room');
      this.room = saved ? reviveRoom(saved) : null;
    }
    return this.room;
  }

  private save(room: Room): void {
    this.ctx.storage.kv.put('room', room);
    this.room = room;
  }

  /** Liefert `false`, wenn der Code schon vergeben ist. */
  async create(code: string, setup: GameSetup, token: string): Promise<boolean> {
    if (this.load()) return false;
    const room = openRoom(code, setup, token, Date.now());
    this.save(room);
    await this.ctx.storage.setAlarm(expiry(room));
    return true;
  }

  info(): RoomInfo | null {
    const room = this.load();
    return room && infoOf(room);
  }

  /** Liefert den Grund, wenn das Beitreten nicht geht. */
  join(civ: unknown, token: string): string | null {
    const room = this.load();
    if (!room) return 'Diesen Raum gibt es nicht.';
    const reason = joinRoom(room, civ, token, Date.now(), crypto.getRandomValues(new Uint32Array(1))[0]!);
    if (reason !== null) return reason;
    this.save(room);
    for (const ws of this.sockets()) this.send(ws, { t: 'state', seq: room.seq, game: room.game! });
    this.announce(room);
    return null;
  }

  override async fetch(): Promise<Response> {
    if (this.ctx.getWebSockets().length >= MAX_SOCKETS) return new Response('Zu viele Verbindungen', { status: 429 });
    const { 0: client, 1: server } = new WebSocketPair();
    this.ctx.acceptWebSocket(server);
    return new Response(null, { status: 101, webSocket: client });
  }

  override webSocketMessage(ws: WebSocket, data: string | ArrayBuffer): void {
    const msg = typeof data === 'string' && data.length <= MAX_TEXT ? parseMessage(data) : null;
    if (!msg) return;
    try {
      const room = this.load();
      let seat = ws.deserializeAttachment() as number | null;
      if (msg.t === 'hello') {
        seat = room ? seatOf(room, msg.token) : -1;
        if (seat < 0) {
          this.send(ws, { t: 'gone' });
          ws.close(1000, 'gone');
          return;
        }
        ws.serializeAttachment(seat);
      }
      // Wer sich nicht ausgewiesen oder die Partie verlassen hat, wird nicht gehört.
      if (!room || seat === null || !room.seats[seat] || room.seats[seat].left) return;
      const now = Date.now();
      const out = receive(room, seat, msg, this.online(), now);
      if (out.closed) this.erase();
      else if (out.changed) this.save(room);
      for (const m of out.reply) this.send(ws, m);
      for (const m of out.all) for (const s of this.sockets()) this.send(s, m);
      if (out.changed && !out.closed) this.announce(room);
      if (msg.t === 'leave') for (const s of this.sockets()) if (s.deserializeAttachment() === seat) s.close(1000, 'left');
    } catch (error) {
      // Der gespeicherte Stand gilt weiter, beim nächsten Zugriff wird er neu geladen.
      console.error(error);
      this.room = undefined;
      if (msg.t === 'do') this.send(ws, { t: 'no', id: msg.id, reason: 'Auf dem Server ist etwas schiefgegangen.' });
    }
  }

  override webSocketClose(ws: WebSocket): void {
    this.gone(ws);
  }

  override webSocketError(ws: WebSocket): void {
    this.gone(ws);
  }

  /** Räumt auf, wenn lange niemand gespielt hat. */
  override async alarm(): Promise<void> {
    const room = this.load();
    if (!room) return;
    if (expiry(room) > Date.now()) await this.ctx.storage.setAlarm(expiry(room));
    else {
      this.erase();
      for (const ws of this.ctx.getWebSockets()) {
        this.send(ws, { t: 'gone' });
        ws.close(1000, 'gone');
      }
    }
  }

  private erase(): void {
    this.ctx.storage.kv.delete('room');
    this.room = null;
    this.ctx.waitUntil(this.ctx.storage.deleteAll());
  }

  private gone(ws: WebSocket): void {
    const seat = ws.deserializeAttachment() as number | null;
    const room = this.load();
    if (!room || seat === null || !room.seats[seat]) return;
    room.seats[seat].seen = Date.now();
    this.save(room);
    this.announce(room, ws);
  }

  /** Verbindungen, die sich ausgewiesen haben. */
  private sockets(except?: WebSocket): WebSocket[] {
    return this.ctx.getWebSockets().filter((ws) => ws !== except && ws.readyState === WebSocket.OPEN && ws.deserializeAttachment() !== null);
  }

  private online(except?: WebSocket): boolean[] {
    const seats = this.sockets(except).map((ws) => ws.deserializeAttachment() as number);
    return [seats.includes(0), seats.includes(1)];
  }

  /** Schickt jedem seine Sicht auf den Raum. */
  private announce(room: Room, except?: WebSocket): void {
    const online = this.online(except);
    for (const ws of this.sockets(except)) this.send(ws, { t: 'room', room: viewOf(room, ws.deserializeAttachment() as number, online, Date.now()) });
  }

  private send(ws: WebSocket, msg: ServerMessage): void {
    try {
      ws.send(JSON.stringify(msg));
    } catch {
      // Die Verbindung ist gerade abgerissen. Beim nächsten Mal holt das Gerät alles nach.
    }
  }
}

const random = (bytes: number): Uint8Array => crypto.getRandomValues(new Uint8Array(bytes));
const newToken = (): string => [...random(16)].map((b) => b.toString(16).padStart(2, '0')).join('');

function newCode(): string {
  let code = '';
  // 248 ist das größte Vielfache von 31 in einem Byte, darüber wären manche Zeichen häufiger.
  while (code.length < CODE_LENGTH) for (const b of random(CODE_LENGTH)) if (b < 248 && code.length < CODE_LENGTH) code += CODE_LETTERS[b % CODE_LETTERS.length];
  return code;
}

async function readBody(request: Request): Promise<Record<string, unknown> | null> {
  const text = await request.text();
  if (text.length > MAX_TEXT) return null;
  try {
    const body: unknown = JSON.parse(text);
    return typeof body === 'object' ? (body as Record<string, unknown> | null) : null;
  } catch {
    return null;
  }
}

export default {
  async fetch(request, env): Promise<Response> {
    const origin = request.headers.get('Origin') ?? '';
    if (!env.ORIGINS.split(' ').includes(origin)) return new Response('Hier läuft der Server des Spiels Zeitalter.', { status: 403 });
    const headers = {
      'Access-Control-Allow-Origin': origin, 'Access-Control-Allow-Methods': 'GET, POST', 'Access-Control-Allow-Headers': 'Content-Type',
      'Access-Control-Max-Age': '86400', Vary: 'Origin', 'Cache-Control': 'no-store',
    };
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers });
    const answer = (body: unknown, status = 200) => Response.json(body, { status, headers });
    const refuse = (error: string, status: number) => answer({ error }, status);

    const { success } = await env.LIMIT.limit({ key: request.headers.get('CF-Connecting-IP') ?? 'unbekannt' });
    if (!success) return refuse('Zu viele Versuche. Warte bitte eine Minute.', 429);

    const [, first, given, action, rest] = new URL(request.url).pathname.split('/');
    if (first !== 'rooms' || rest !== undefined) return refuse('Unbekannte Adresse.', 404);

    if (given === undefined && request.method === 'POST') {
      const setup = parseSetup(await readBody(request));
      if (!setup) return refuse('Diese Partie lässt sich nicht eröffnen.', 400);
      for (let k = 0; k < 5; k++) {
        const ticket: Ticket = { code: newCode(), token: newToken() };
        if (await env.ROOMS.getByName(ticket.code).create(ticket.code, setup, ticket.token)) return answer(ticket, 201);
      }
      return refuse('Gerade ist kein Raum frei. Versuche es gleich noch einmal.', 503);
    }

    const code = parseCode(given ?? '');
    if (!code) return refuse('Diesen Raum gibt es nicht.', 404);
    const room = env.ROOMS.getByName(code);
    if (action === undefined && request.method === 'GET') {
      const info = await room.info();
      return info ? answer(info) : refuse('Diesen Raum gibt es nicht. Prüfe den Code.', 404);
    }
    if (action === 'join' && request.method === 'POST') {
      const ticket: Ticket = { code, token: newToken() };
      const reason = await room.join((await readBody(request))?.civ, ticket.token);
      return reason === null ? answer(ticket) : refuse(reason, 409);
    }
    if (action === 'socket' && request.headers.get('Upgrade') === 'websocket') return room.fetch(request);
    return refuse('Unbekannte Adresse.', 404);
  },
} satisfies ExportedHandler<Env>;
