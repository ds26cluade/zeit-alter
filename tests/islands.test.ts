// Eigene Dateien, damit die langen Partien gleichzeitig laufen.
import { test } from 'vitest';
import { playMatch } from './match';

test.each([1, 2])('Inselpartie %i zwischen Computervölkern bleibt regelgerecht und endet', (n) => playMatch(n, 'islands'), 60_000);
