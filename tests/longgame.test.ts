import { test } from 'vitest';
import { playMatch } from './match';

test('eine lange Partie auf dem Festland hält alle Regeln ein', () => playMatch(5, 'continent', 'long'), 60_000);
