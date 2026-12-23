/** Kleine Einstellungen neben den Spielständen. Ohne Speicher gelten sie bis zum Schließen. */
const memory = new Map<string, string>();
const PREFIX = 'zeitalter.';

export function getSetting(key: string): string | null {
  try {
    return localStorage.getItem(PREFIX + key);
  } catch {
    return memory.get(key) ?? null;
  }
}

export function setSetting(key: string, value: string): void {
  memory.set(key, value);
  try {
    localStorage.setItem(PREFIX + key, value);
  } catch {
    // Im privaten Modus nicht möglich, siehe oben.
  }
}
