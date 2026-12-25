import type { CivId } from '../data/civs';
import type { GameSetup } from '../engine/newGame';
import type { RoomInfo, Ticket } from './protocol';

/**
 * Adresse des Servers für gemeinsame Partien, zum Beispiel `https://zeitalter.<konto>.workers.dev`.
 * Solange sie leer ist, bietet das Spiel nur Partien für sich allein an. Einrichten: docs/ONLINE.md.
 */
const ADDRESS = '';

export const SERVER: string = (import.meta.env.VITE_SERVER ?? ADDRESS).replace(/\/$/, '');
/** Gibt es in dieser Fassung gemeinsame Partien? */
export const HAS_SERVER = SERVER !== '';

export const socketUrl = (code: string): string => `${SERVER.replace(/^http/, 'ws')}/rooms/${code}/socket`;

/** Fehler, dessen Text man so anzeigen kann. */
export class ServerError extends Error {
  constructor(message: string, readonly status = 0) {
    super(message);
  }
}

async function call<T>(path: string, body?: object): Promise<T> {
  let response: Response;
  try {
    response = await fetch(SERVER + path, {
      signal: AbortSignal.timeout(12_000),
      ...(body && { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }),
    });
  } catch {
    throw new ServerError('Der Server ist nicht erreichbar. Prüfe deine Internetverbindung.');
  }
  const answer = (await response.json().catch(() => null)) as (T & { error?: string }) | null;
  if (!response.ok || !answer) throw new ServerError(answer?.error ?? 'Der Server antwortet nicht richtig. Versuche es später noch einmal.', response.status);
  return answer;
}

export const createRoom = (setup: GameSetup): Promise<Ticket> => call('/rooms', setup);
export const lookUp = (code: string): Promise<RoomInfo> => call(`/rooms/${code}`);
export const joinRoom = (code: string, civ: CivId): Promise<Ticket> => call(`/rooms/${code}/join`, { civ });
