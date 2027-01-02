export type DifficultyId = 'easy' | 'normal' | 'hard';

export interface DifficultyDef {
  name: string;
  /** Produktion, Gold und Forschung der Computervölker in Prozent. */
  percent: number;
  effect: string;
  /** Befestigen Computervölker ihre Grenzen und stimmen sie ihre Angriffe aufeinander ab? */
  tactics: boolean;
  /** Zuschlag auf die Kriegslust, sie bestimmt auch die Größe des Heeres. */
  zeal: number;
}

export const DIFFICULTIES: Record<DifficultyId, DifficultyDef> = {
  easy: { name: 'Leicht', percent: 80, effect: 'Gegner erhalten 20 % weniger Produktion, Gold und Forschung und kämpfen unbedacht', tactics: false, zeal: 0 },
  normal: { name: 'Normal', percent: 100, effect: 'Alle spielen unter gleichen Bedingungen', tactics: true, zeal: 0 },
  hard: { name: 'Schwer', percent: 115, effect: 'Gegner erhalten 15 % mehr Produktion, Gold und Forschung und unterhalten größere Heere', tactics: true, zeal: 0.25 },
};
