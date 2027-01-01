import type { TechId } from './techs';

export type ImprovementId = 'farm' | 'mine' | 'pasture';
/** Verkehrswege, jeder schneller als der vorige. */
export type WayId = 'road' | 'rail' | 'motorway';
export type WorkId = ImprovementId | WayId | 'clear' | 'tunnel' | 'shaft' | 'fort' | 'plant' | 'raze';

export interface WorkDef {
  name: string;
  effect: string;
  turns: number;
  tech: TechId;
  /** Das können nur Pioniere. */
  pioneer?: true;
  /** Wo das geht, für die Auswahl der Bauwerke. */
  where?: string;
}

export const WORKS: Record<WorkId, WorkDef> = {
  farm: { name: 'Bauernhof', effect: '+1 Nahrung', turns: 4, tech: 'ackerbau' },
  mine: { name: 'Mine', effect: '+1 Produktion', turns: 5, tech: 'bergbau' },
  pasture: { name: 'Weide', effect: '+1 Produktion', turns: 4, tech: 'tierzucht' },
  clear: { name: 'Wald roden', effect: 'einmalig 20 Produktion', turns: 3, tech: 'bergbau' },
  road: { name: 'Straße', effect: 'doppelt so schnell', turns: 2, tech: 'strassenbau' },
  rail: { name: 'Eisenbahn', effect: 'dreimal so schnell', turns: 1, tech: 'eisenbahn', pioneer: true },
  motorway: { name: 'Autobahn', effect: 'viermal so schnell', turns: 2, tech: 'verbrennungsmotor', pioneer: true },
  tunnel: { name: 'Tunnel', effect: 'Weg durchs Gebirge', turns: 5, tech: 'ingenieurwesen', pioneer: true },
  shaft: { name: 'Bergmine', effect: '+2 Gold je Runde für jede nahe Stadt', turns: 8, tech: 'ingenieurwesen', pioneer: true, where: 'im Gebirge in deinem Gebiet' },
  fort: { name: 'Festung', effect: '+6 Verteidigung, heilt wie eine Stadt', turns: 4, tech: 'mauerwerk', pioneer: true, where: 'auf freiem Land, nicht neben einer Festung' },
  plant: { name: 'Aufforsten', effect: 'Wald, +1 Produktion', turns: 8, tech: 'bildung', pioneer: true, where: 'auf freiem Grasland, Ebene oder Tundra im eigenen Gebiet' },
  raze: { name: 'Abriss', effect: 'entfernt Weg und Festung', turns: 1, tech: 'strassenbau', pioneer: true, where: 'auf Straßen und Festungen, im Krieg auch beim Gegner' },
};

/** So oft schneller geht es zwischen zwei Feldern mit diesem Weg. */
export const SPEED: Record<WayId, number> = { road: 2, rail: 3, motorway: 4 };
export const isImprovement = (work: WorkId): work is ImprovementId => work === 'farm' || work === 'mine' || work === 'pasture';
export const isWay = (work: WorkId): work is WayId => work in SPEED;

export const WORK_IDS = Object.keys(WORKS) as WorkId[];
export const CLEAR_PRODUCTION = 20;
