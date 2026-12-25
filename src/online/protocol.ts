import type { CivId } from '../data/civs';
import type { Command } from '../engine/commands';
import type { GameSetup } from '../engine/newGame';
import type { GameState } from '../engine/state';

/** Ohne Zeichen, die man beim Vorlesen oder Abtippen verwechselt. */
export const CODE_LETTERS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
export const CODE_LENGTH = 6;
/** Mehr Computervölker passen neben zwei Menschen nicht auf die Karte. */
export const MAX_RIVALS = 2;

/** Großbuchstaben ohne Leerzeichen und Striche, sonst `null`. */
export function parseCode(text: string): string | null {
  const code = text.toUpperCase().replace(/[\s-]/g, '');
  return code.length === CODE_LENGTH && [...code].every((c) => CODE_LETTERS.includes(c)) ? code : null;
}

/** Ein ausgeführter Befehl. Alle Geräte rechnen ihn nach und vergleichen dann die Prüfsumme. */
export interface Entry {
  seq: number;
  by: number;
  cmd: Command;
  hash: number;
  /** Kennung des Geräts, das ihn geschickt hat. */
  id?: number;
}

/** Was man vor dem Beitreten über einen Raum erfährt. */
export interface RoomInfo {
  code: string;
  open: boolean;
  setup: GameSetup;
}

export interface SeatView {
  civ: CivId;
  /** Hat die Runde beendet. */
  ready: boolean;
  online: boolean;
  /** Hat die Partie verlassen, der Computer führt das Volk weiter. */
  left: boolean;
}

export interface RoomView {
  code: string;
  setup: GameSetup;
  /** Eigener Platz, zugleich die Nummer des eigenen Volkes. */
  seat: number;
  seats: SeatView[];
  /** Millisekunden, bis man die Runde ohne den anderen beenden darf. `null`, solange man nicht auf ihn wartet. */
  patience: number | null;
}

export type ClientMessage =
  /** Erste Nachricht jeder Verbindung. `seq` und `hash` nennen den Stand, den das Gerät schon hat. */
  | { t: 'hello'; token: string; seq: number; hash: number }
  | { t: 'do'; id: number; cmd: Command }
  | { t: 'ready'; on: boolean }
  /** Beendet die Runde ohne den anderen, wenn er lange genug weg ist. */
  | { t: 'force' }
  /** Bittet um den vollständigen Stand. */
  | { t: 'sync' }
  | { t: 'leave' };

export type ServerMessage =
  | { t: 'room'; room: RoomView }
  | { t: 'state'; seq: number; game: GameState }
  | { t: 'did'; entries: Entry[] }
  | { t: 'no'; id: number; reason: string }
  /** Den Raum gibt es nicht mehr, oder der Schlüssel passt nicht. */
  | { t: 'gone' };

/** Antwort auf Eröffnen und Beitreten. Der Schlüssel weist den Platz künftig aus. */
export interface Ticket {
  code: string;
  token: string;
}

/** Prüfsumme über den ganzen Spielstand (FNV-1a). Sie deckt Abweichungen auf, vor Betrug schützt der Server. */
export function hashState(state: GameState): number {
  const text = JSON.stringify(state);
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193);
  return h >>> 0;
}
