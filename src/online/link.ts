import { applyCommand } from '../engine/commands';
import type { Command, GameEvent } from '../engine/commands';
import type { GameState } from '../engine/state';
import { restore } from '../engine/validate';
import { hashState } from './protocol';
import type { ClientMessage, Entry, RoomView, ServerMessage, Ticket } from './protocol';

/** Ein nachgerechneter Befehl. */
export interface Step {
  before: GameState;
  game: GameState;
  events: GameEvent[];
  entry: Entry;
  /** So viele verpasste Befehle folgen noch. */
  rest: number;
  /** Gehört zu einem Schwung, der während der Abwesenheit entstanden ist. */
  late: boolean;
}

export interface LinkHooks {
  /** Vollständiger Stand vom Server: beim ersten Mal und wenn die eigene Rechnung nicht stimmt. */
  state(game: GameState): void;
  step(step: Step): Promise<void>;
  room(view: RoomView): void;
  connected(on: boolean): void;
  /** Den Raum gibt es nicht mehr. */
  gone(): void;
  /** Der Server spielt nach neueren Regeln als diese Fassung. */
  outdated(): void;
}

type Socket = Pick<WebSocket, 'send' | 'close' | 'readyState' | 'onopen' | 'onmessage' | 'onclose' | 'onerror'>;
const OPEN = 1;
const PING_MS = 25_000;
/** Bleibt eine Antwort so lange aus, gilt die Verbindung als tot. */
const SILENCE_MS = 10_000;
const RETRY_MS = [500, 1500, 4000, 8000, 15_000];
const LOST = 'Keine Verbindung zum Server. Versuche es gleich noch einmal.';

/** Verbindung zu einem Raum. Sie hält den vom Server bestätigten Stand und verbindet sich nach Abbrüchen neu. */
export class Link {
  seq: number;
  /** Zuletzt bestätigter Stand. */
  game: GameState | null;
  online = false;
  private socket: Socket | null = null;
  private closed = false;
  private tries = 0;
  private timer = 0;
  private pulse = 0;
  private silence = 0;
  private queue: Promise<void> = Promise.resolve();
  private waiting: { id: number; done: (reason: string | null) => void } | null = null;
  /** Wartet auf den vollständigen Stand, bis dahin zählen einzelne Befehle nicht. */
  private stale = false;
  private lastId = Math.floor(Math.random() * 1e9);

  constructor(readonly ticket: Ticket, known: { seq: number; game: GameState } | null, private hooks: LinkHooks, private connect: (code: string) => Socket) {
    this.seq = known?.seq ?? 0;
    this.game = known?.game ?? null;
    this.open();
  }

  /** Schickt einen Befehl. Antwortet mit `null`, sobald er ausgeführt und gezeigt ist, sonst mit dem Grund. */
  command(cmd: Command): Promise<string | null> {
    if (!this.online || this.waiting) return Promise.resolve(this.online ? 'Einen Moment, der letzte Zug ist noch unterwegs.' : LOST);
    return new Promise((done) => {
      const id = ++this.lastId;
      this.waiting = { id, done };
      this.send({ t: 'do', id, cmd });
      this.expect();
    });
  }

  tell(msg: Extract<ClientMessage, { t: 'ready' | 'force' | 'leave' }>): boolean {
    if (this.online) this.send(msg);
    return this.online;
  }

  /** Nach dem Aufwachen: sofort nachsehen, ob die Verbindung noch lebt. */
  wake(): void {
    if (this.closed) return;
    if (this.socket?.readyState === OPEN) this.ping();
    else {
      this.tries = 0;
      this.open();
    }
  }

  close(): void {
    this.closed = true;
    this.drop();
  }

  private open(): void {
    this.drop();
    let socket: Socket;
    try {
      socket = this.connect(this.ticket.code);
    } catch {
      this.retry();
      return;
    }
    this.socket = socket;
    this.expect();
    socket.onopen = () => {
      // Erst was schon unterwegs ist zu Ende rechnen, dann stimmt die Angabe des eigenen Stands.
      this.queue = this.queue.then(() => {
        if (this.socket !== socket || socket.readyState !== OPEN) return;
        this.stale = false;
        this.send({ t: 'hello', token: this.ticket.token, seq: this.seq, hash: this.game ? hashState(this.game) : 0 });
      });
    };
    socket.onmessage = (e: MessageEvent) => {
      if (this.socket !== socket) return;
      clearTimeout(this.silence);
      this.silence = 0;
      if (e.data === 'pong') return;
      const msg = JSON.parse(String(e.data)) as ServerMessage;
      this.queue = this.queue.then(() => (this.closed ? undefined : this.handle(msg))).catch((error: unknown) => {
        console.error(error);
        this.resync();
      });
    };
    socket.onclose = socket.onerror = () => {
      if (this.socket === socket) this.retry();
    };
  }

  private retry(): void {
    this.drop();
    if (this.closed) return;
    this.timer = setTimeout(() => this.open(), RETRY_MS[Math.min(this.tries++, RETRY_MS.length - 1)]) as unknown as number;
  }

  private drop(): void {
    clearTimeout(this.timer);
    clearTimeout(this.silence);
    clearInterval(this.pulse);
    this.silence = 0;
    const old = this.socket;
    this.socket = null;
    old?.close();
    this.answer(LOST);
    this.setOnline(false);
  }

  private setOnline(on: boolean): void {
    if (this.online === on) return;
    this.online = on;
    if (on) {
      this.tries = 0;
      clearInterval(this.pulse);
      this.pulse = setInterval(() => this.ping(), PING_MS) as unknown as number;
    }
    if (!this.closed) this.hooks.connected(on);
  }

  private send(msg: ClientMessage): void {
    this.socket?.send(JSON.stringify(msg));
  }

  private ping(): void {
    if (this.socket?.readyState !== OPEN) return;
    this.socket.send('ping');
    this.expect();
  }

  /** Meldet sich der Server nicht, wird neu verbunden. */
  private expect(): void {
    this.silence ||= setTimeout(() => this.retry(), SILENCE_MS) as unknown as number;
  }

  private answer(reason: string | null, id = this.waiting?.id): void {
    if (!this.waiting || this.waiting.id !== id) return;
    const { done } = this.waiting;
    this.waiting = null;
    done(reason);
  }

  private resync(): void {
    if (this.stale) return;
    this.stale = true;
    this.answer(null);
    this.send({ t: 'sync' } as ClientMessage);
  }

  private async handle(msg: ServerMessage): Promise<void> {
    switch (msg.t) {
      case 'room':
        this.setOnline(true);
        this.hooks.room(msg.room);
        return;
      case 'state': {
        const game = restore(msg.game);
        if (!game) {
          this.close();
          this.hooks.outdated();
          return;
        }
        this.stale = false;
        this.seq = msg.seq;
        this.game = game;
        this.hooks.state(game);
        return;
      }
      case 'did':
        for (const [k, entry] of msg.entries.entries()) {
          if (this.closed || this.stale || entry.seq <= this.seq) continue;
          await this.follow(entry, msg.entries.length - 1 - k, msg.entries.length > 1);
        }
        return;
      case 'no':
        this.answer(msg.reason, msg.id);
        return;
      case 'gone':
        this.close();
        this.hooks.gone();
    }
  }

  private async follow(entry: Entry, rest: number, late: boolean): Promise<void> {
    const before = this.game;
    const result = before && entry.seq === this.seq + 1 ? applyCommand(before, entry.by, entry.cmd) : null;
    if (!before || !result?.ok || hashState(result.state) !== entry.hash) {
      this.resync();
      return;
    }
    this.seq = entry.seq;
    this.game = result.state;
    try {
      await this.hooks.step({ before, game: result.state, events: result.events, entry, rest, late });
    } finally {
      this.answer(null, entry.id);
    }
  }
}
