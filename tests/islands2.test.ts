// Siehe islands.test.ts.
import { test } from 'vitest';
import { playMatch } from './match';

test.each([6, 5])('Inselpartie %i zwischen Computervölkern bleibt regelgerecht und endet', (n) => playMatch(n, 'islands'), 60_000);
