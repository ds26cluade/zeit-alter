import type { TechId } from './techs';

export type ImprovementId = 'farm' | 'mine' | 'pasture';
/** Verkehrswege, jeder schneller als der vorige. */
export type WayId = 'road' | 'rail' | 'motorway';
export type WorkId = ImprovementId | WayId | 'clear';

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
  road: { name: 'Straße', effect: 'doppelt so schnell', turns: 2, tech: 'strassenbau' },
  rail: { name: 'Eisenbahn', effect: 'dreimal so schnell', turns: 1, tech: 'eisenbahn' },
  motorway: { name: 'Autobahn', effect: 'viermal so schnell', turns: 2, tech: 'verbrennungsmotor' },
};

/** So oft schneller geht es zwischen zwei Feldern mit diesem Weg. */
export const SPEED: Record<WayId, number> = { road: 2, rail: 3, motorway: 4 };
export const isWay = (work: WorkId): work is WayId => work in SPEED;

export const WORK_IDS = Object.keys(WORKS) as WorkId[];
export const CLEAR_PRODUCTION = 20;
