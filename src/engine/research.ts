import { TECHS, TECH_IDS } from '../data/techs';
import type { TechId } from '../data/techs';
import type { Player } from './state';

export function canResearch(player: Player, tech: TechId): boolean {
  return !player.techs.includes(tech) && TECHS[tech].needs.every((t) => player.techs.includes(t));
}

export const researchOptions = (player: Player): TechId[] => TECH_IDS.filter((t) => canResearch(player, t));

/** Runden bis zum Abschluss, `null` ohne Forschung. */
export function turnsToResearch(player: Player, tech: TechId, science: number): number | null {
  const missing = TECHS[tech].cost - player.science;
  if (missing <= 0) return 1;
  return science > 0 ? Math.ceil(missing / science) : null;
}
