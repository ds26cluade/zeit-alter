import { test } from 'vitest';
import { playMatch } from './match';

test('eine lange Partie auf Inseln hält alle Regeln ein', () => playMatch(4, 'islands', 'long'), 60_000);
