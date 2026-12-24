import type { ProjectId } from './buildings';

export type LengthId = 'short' | 'long' | 'epic';

export interface LengthDef {
  name: string;
  effect: string;
  /** Anzahl der Zeitalter ab der Antike. */
  eras: number;
  /** Nach dieser Runde entscheiden die Punkte. */
  turns: number;
  /** Vorhaben, das die Partie durch Wissenschaft gewinnt. */
  goal: ProjectId;
}

export const LENGTHS: Record<LengthId, LengthDef> = {
  short: { name: 'Kurz', effect: 'Antike bis Mittelalter, 150 Runden. Ziel ist die Große Sternwarte', eras: 3, turns: 150, goal: 'observatory' },
  long: { name: 'Lang', effect: 'Antike bis Industriezeitalter, 220 Runden. Ziel ist die Weltausstellung', eras: 5, turns: 220, goal: 'exhibition' },
  epic: { name: 'Episch', effect: 'Antike bis Raumfahrtzeitalter, 300 Runden. Ziel ist die Mondlandung', eras: 7, turns: 300, goal: 'moonlanding' },
};
