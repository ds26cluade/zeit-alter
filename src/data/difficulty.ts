export type DifficultyId = 'easy' | 'normal' | 'hard';

export interface DifficultyDef {
  name: string;
  /** Produktion, Gold und Forschung der Computervölker in Prozent. */
  percent: number;
  effect: string;
}

export const DIFFICULTIES: Record<DifficultyId, DifficultyDef> = {
  easy: { name: 'Leicht', percent: 80, effect: 'Gegner erhalten 20 % weniger Produktion, Gold und Forschung' },
  normal: { name: 'Normal', percent: 100, effect: 'Alle spielen unter gleichen Bedingungen' },
  hard: { name: 'Schwer', percent: 115, effect: 'Gegner erhalten 15 % mehr Produktion, Gold und Forschung' },
};
