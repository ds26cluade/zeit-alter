import type { TechId } from './techs';

export type ImprovementId = 'farm' | 'mine' | 'pasture';
export type WorkId = ImprovementId | 'road' | 'clear';

export interface WorkDef {
  name: string;
  effect: string;
  turns: number;
  tech: TechId;
}

export const WORKS: Record<WorkId, WorkDef> = {
  farm: { name: 'Bauernhof', effect: '+1 Nahrung', turns: 4, tech: 'ackerbau' },
  mine: { name: 'Mine', effect: '+1 Produktion', turns: 5, tech: 'bergbau' },
  pasture: { name: 'Weide', effect: '+1 Produktion', turns: 4, tech: 'tierzucht' },
  clear: { name: 'Wald roden', effect: 'einmalig 20 Produktion', turns: 3, tech: 'bergbau' },
  road: { name: 'Straße', effect: 'halbe Bewegungskosten', turns: 2, tech: 'strassenbau' },
};

export const WORK_IDS = Object.keys(WORKS) as WorkId[];
export const CLEAR_PRODUCTION = 20;
