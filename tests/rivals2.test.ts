import { test } from 'vitest';
import { playMatch } from './match';

// Eigene Datei, damit Vitest die langen Partien gleichzeitig ausführt.
test.each([4, 5, 6])('Partie %i zwischen Computervölkern bleibt regelgerecht und endet', (n) => playMatch(n), 60_000);
