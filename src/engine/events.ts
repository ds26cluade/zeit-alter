import type { BuildId } from '../data/buildings';
import type { WorkId } from '../data/improvements';
import type { TechId } from '../data/techs';

/** Was ein Befehl bewirkt hat. Dient der Anzeige, der Spielstand enthält alles Nötige bereits. */
export type GameEvent =
  /** Ein Schritt auf ein Nachbarfeld samt den dabei entdeckten Feldern. */
  | { type: 'step'; unitId: number; from: number; to: number; revealed: number[] }
  | { type: 'arrived'; unitId: number }
  | { type: 'orderBlocked'; unitId: number }
  | { type: 'turnStarted'; turn: number }
  | { type: 'cityFounded'; cityId: number }
  | { type: 'cityGrew'; cityId: number }
  | { type: 'cityStarved'; cityId: number }
  | { type: 'built'; cityId: number; item: BuildId }
  | { type: 'techDone'; tech: TechId }
  | { type: 'workDone'; unitId: number; kind: WorkId; tile: number }
  | { type: 'gameOver' };
