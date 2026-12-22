import type { GameState } from '../engine/state';

const KEY = 'zeitalter.autosave';

/**
 * Vorläufiger automatischer Spielstand, damit iOS die Partie beim App-Wechsel nicht verwirft.
 * Etappe 2 ersetzt ihn durch IndexedDB mit mehreren Ständen.
 */
export function saveGame(state: GameState): boolean {
  try {
    localStorage.setItem(KEY, JSON.stringify(state));
    return true;
  } catch {
    return false;
  }
}

export function loadGame(): GameState | null {
  try {
    const state = JSON.parse(localStorage.getItem(KEY) ?? 'null') as GameState | null;
    return state?.version === 1 ? state : null;
  } catch {
    return null;
  }
}
