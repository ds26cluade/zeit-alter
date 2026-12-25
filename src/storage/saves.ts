import type { GameState } from '../engine/state';
import { restore } from '../engine/validate';

/** Gemeinsame Partien liegen je Raum auf einem eigenen Platz. */
export type Slot = 'auto' | '1' | '2' | '3' | `raum-${string}`;
export const MANUAL_SLOTS: Slot[] = ['1', '2', '3'];

export interface SaveRecord {
  slot: Slot;
  savedAt: number;
  state: GameState;
  /** Nummer des letzten bestätigten Befehls einer gemeinsamen Partie. */
  seq?: number;
}

const STORE = 'saves';
let opened: Promise<IDBDatabase> | null = null;

function database(): Promise<IDBDatabase> {
  opened ??= new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open('zeitalter', 1);
    request.onupgradeneeded = () => request.result.createObjectStore(STORE, { keyPath: 'slot' });
    request.onsuccess = () => {
      // iOS schließt die Verbindung im Hintergrund manchmal, dann wird beim nächsten Zugriff neu geöffnet.
      request.result.onclose = () => (opened = null);
      resolve(request.result);
    };
    request.onerror = () => reject(request.error);
  }).catch((e: unknown) => {
    opened = null;
    throw e;
  });
  return opened;
}

async function run<T>(mode: IDBTransactionMode, action: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const attempt = async () => {
    const tx = (await database()).transaction(STORE, mode);
    const request = action(tx.objectStore(STORE));
    return new Promise<T>((resolve, reject) => {
      tx.oncomplete = () => resolve(request.result);
      tx.onerror = tx.onabort = () => reject(tx.error ?? request.error);
    });
  };
  try {
    return await attempt();
  } catch {
    opened = null;
    return attempt();
  }
}

export async function saveSlot(slot: Slot, state: GameState, seq?: number): Promise<void> {
  const record: SaveRecord = { slot, savedAt: Date.now(), state, ...(seq === undefined ? {} : { seq }) };
  await run('readwrite', (s) => s.put(record));
}

/** Lesbare Spielstände, ältere werden dabei auf die heutigen Regeln gehoben. */
export async function listSaves(): Promise<SaveRecord[]> {
  const all = await run<SaveRecord[]>('readonly', (s) => s.getAll());
  return all.flatMap((r) => {
    const state = restore(r.state);
    return state ? [{ ...r, state }] : [];
  });
}

export async function loadSave(slot: Slot): Promise<SaveRecord | null> {
  const record = await run<SaveRecord | undefined>('readonly', (s) => s.get(slot));
  const state = record && restore(record.state);
  return state ? { ...record, state } : null;
}

export const loadSlot = async (slot: Slot): Promise<GameState | null> => (await loadSave(slot))?.state ?? null;

export async function dropSave(slot: Slot): Promise<void> {
  await run('readwrite', (s) => s.delete(slot));
}

/** Übergibt den Spielstand als Datei, auf dem iPhone über das Teilen-Menü. */
export async function exportSave(state: GameState): Promise<void> {
  const file = new File([JSON.stringify(state)], `zeitalter-runde-${state.turn}.json`, { type: 'application/json' });
  if (matchMedia('(pointer: coarse)').matches && navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file] });
    } catch (e) {
      // Abbrechen im Teilen-Menü ist kein Fehler.
      if (!(e instanceof DOMException && e.name === 'AbortError')) throw e;
    }
    return;
  }
  const link = document.createElement('a');
  link.href = URL.createObjectURL(file);
  link.download = file.name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 10_000);
}
