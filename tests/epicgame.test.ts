import { test } from 'vitest';
import { playMatch } from './match';

// Eigene Datei, damit sie neben den anderen Partien laufen kann.
test('eine epische Partie läuft bis zum Ende fehlerfrei durch', () => playMatch(5, 'islands', 'epic'), 120_000);
