import { isWonder } from '../data/buildings';
import type { GameEvent } from '../engine/events';
import { getSetting, setSetting } from './settings';

/** Alle Klänge entstehen beim Abspielen aus Tönen und Rauschen, es gibt keine Tondateien. */
type Synth = (at: number, out: Output) => void;

interface Output {
  /** Ton von `from` nach `to` Hertz, der nach `length` Sekunden verklungen ist. */
  tone: (at: number, from: number, length: number, volume: number, shape?: OscillatorType, to?: number) => void;
  /** Gefiltertes Rauschen für Schritte, Schläge und Pfeile. */
  noise: (at: number, frequency: number, length: number, volume: number) => void;
}

const chime = (notes: number[], gap: number, length: number, volume: number, shape: OscillatorType = 'triangle'): Synth =>
  (at, o) => notes.forEach((n, k) => o.tone(at + k * gap, n, length, volume, shape));

export const SOUNDS = {
  step: (at, o) => o.noise(at, 900, 0.08, 0.4),
  strike: (at, o) => {
    o.noise(at, 2600, 0.09, 0.3);
    o.tone(at, 170, 0.2, 0.4, 'triangle', 60);
  },
  shot: (at, o) => {
    o.noise(at, 1500, 0.16, 0.22);
    o.tone(at + 0.12, 220, 0.18, 0.35, 'triangle', 90);
  },
  lost: chime([330, 262, 196], 0.14, 0.4, 0.2),
  found: chime([262, 330, 392, 523], 0.09, 0.5, 0.2),
  built: (at, o) => {
    for (const t of [0, 0.15]) {
      o.noise(at + t, 3200, 0.05, 0.22);
      o.tone(at + t, 880, 0.14, 0.12, 'triangle');
    }
  },
  tech: chime([523, 659, 988], 0.11, 0.7, 0.16, 'sine'),
  turn: (at, o) => o.tone(at, 440, 0.6, 0.2, 'triangle'),
  coin: (at, o) => {
    for (const [t, n] of [[0, 1175], [0.08, 1568]] as const) o.tone(at + t, n, 0.35, 0.16, 'triangle');
  },
  promote: chime([392, 587], 0.1, 0.4, 0.18),
  war: (at, o) => {
    for (const t of [0, 0.2, 0.4, 0.5]) {
      o.noise(at + t, 700, 0.1, 0.35);
      o.tone(at + t, 240, 0.3, 0.45, 'triangle', 95);
    }
  },
  peace: (at, o) => {
    for (const n of [262, 392, 523]) o.tone(at, n, 1.1, 0.12, 'sine');
  },
  capture: chime([392, 392, 523, 659], 0.13, 0.5, 0.22),
  win: (at, o) => {
    chime([392, 523, 659, 784], 0.17, 0.8, 0.18)(at, o);
    for (const n of [523, 659, 784]) o.tone(at + 0.72, n, 1.6, 0.13, 'triangle');
  },
  lose: chime([294, 277, 220, 147], 0.3, 0.9, 0.22),
} satisfies Record<string, Synth>;

export type SoundId = keyof typeof SOUNDS;

/** Zeichnet einen Klang in einen Audiokontext. Auch für Prüfungen ohne Lautsprecher nutzbar. */
export function render(ctx: BaseAudioContext, id: SoundId, at: number): void {
  const fade = (length: number, start: number, volume: number): GainNode => {
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, start);
    g.gain.linearRampToValueAtTime(volume, start + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, start + length);
    g.connect(ctx.destination);
    return g;
  };
  SOUNDS[id](at, {
    tone: (start, from, length, volume, shape = 'sine', to) => {
      const osc = ctx.createOscillator();
      osc.type = shape;
      osc.frequency.setValueAtTime(from, start);
      if (to) osc.frequency.exponentialRampToValueAtTime(to, start + length);
      osc.connect(fade(length, start, volume));
      osc.start(start);
      osc.stop(start + length);
    },
    noise: (start, frequency, length, volume) => {
      const buffer = ctx.createBuffer(1, Math.ceil(ctx.sampleRate * length), ctx.sampleRate);
      const data = buffer.getChannelData(0);
      for (let k = 0; k < data.length; k++) data[k] = Math.random() * 2 - 1;
      const source = ctx.createBufferSource();
      source.buffer = buffer;
      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = frequency;
      source.connect(filter).connect(fade(length, start, volume));
      source.start(start);
    },
  });
}

let ctx: AudioContext | null = null;
let enabled = getSetting('toene') !== 'aus';

export const soundOn = (): boolean => enabled;

export function setSound(on: boolean): void {
  enabled = on;
  setSetting('toene', on ? 'an' : 'aus');
  if (on) unlock();
}

/** Safari erlaubt Töne erst nach einer Berührung und hält sie nach Anrufen oder im Hintergrund an. */
function unlock(): void {
  if (!enabled || typeof AudioContext === 'undefined') return;
  if (!ctx) {
    // „ambient“ achtet auf den Stummschalter und unterbricht laufende Musik nicht.
    const session = (navigator as { audioSession?: { type: string } }).audioSession;
    if (session) session.type = 'ambient';
    ctx = new AudioContext();
  }
  if (ctx.state !== 'running') void ctx.resume().catch(() => undefined);
}

export function setupSound(): void {
  for (const type of ['touchend', 'click', 'keydown']) document.addEventListener(type, unlock, { capture: true, passive: true });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) void ctx?.suspend().catch(() => undefined);
  });
}

export function play(id: SoundId): void {
  if (enabled && ctx?.state === 'running') render(ctx, id, ctx.currentTime + 0.01);
}

/** Der wichtigste Klang zu den Ereignissen eines Befehls, damit nie mehrere durcheinander gehen. */
export function soundFor(events: GameEvent[], player: number, owns: (cityId: number) => boolean, won: boolean): SoundId | null {
  const any = <T extends GameEvent['type']>(type: T, test: (e: Extract<GameEvent, { type: T }>) => boolean = () => true) =>
    events.some((e) => e.type === type && test(e as Extract<GameEvent, { type: T }>));
  if (any('gameOver')) return won ? 'win' : 'lose';
  if (any('cityCaptured', (e) => e.by === player)) return 'capture';
  if (any('warDeclared', (e) => e.by === player || e.on === player) || any('goalStarted', (e) => e.player !== player)) return 'war';
  if (any('unitLost', (e) => e.owner === player) || any('cityCaptured', (e) => e.from === player)) return 'lost';
  if (any('worldCircled', (e) => e.owner === player)) return 'capture';
  if (any('dealMade', (e) => e.by === player || e.to === player)) return 'peace';
  if (any('peaceMade', (e) => e.a === player || e.b === player)) return 'peace';
  if (any('cityFounded', (e) => owns(e.cityId))) return 'found';
  if (any('routeOpened', (e) => owns(e.cityId))) return 'coin';
  if (any('techDone', (e) => e.player === player)) return 'tech';
  if (any('built', (e) => isWonder(e.item) && owns(e.cityId))) return 'tech';
  if (any('built', (e) => owns(e.cityId))) return 'built';
  return any('turnStarted') ? 'turn' : null;
}
