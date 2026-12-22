import type { ResourceId } from './terrain';
import type { TechId } from './techs';

export type UnitTypeId =
  | 'settler' | 'worker' | 'scout' | 'warrior' | 'archer' | 'spearman'
  | 'horseman' | 'swordsman' | 'catapult' | 'crossbow' | 'knight';

export interface UnitDef {
  name: string;
  cost: number;
  moves: number;
  sight: number;
  /** Zivile Einheiten kämpfen nicht und teilen sich ein Feld mit einer Kampfeinheit. */
  civil?: true;
  strength: number;
  ranged?: number;
  tech?: TechId;
  resource?: ResourceId;
}

export const UNITS: Record<UnitTypeId, UnitDef> = {
  settler: { name: 'Siedler', cost: 40, moves: 2, sight: 2, civil: true, strength: 0 },
  worker: { name: 'Arbeiter', cost: 30, moves: 2, sight: 2, civil: true, strength: 0 },
  scout: { name: 'Kundschafter', cost: 15, moves: 3, sight: 2, strength: 10 },
  warrior: { name: 'Krieger', cost: 20, moves: 2, sight: 2, strength: 20 },
  archer: { name: 'Bogenschütze', cost: 28, moves: 2, sight: 2, strength: 15, ranged: 25, tech: 'bogenschiessen' },
  spearman: { name: 'Speerkämpfer', cost: 30, moves: 2, sight: 2, strength: 25, tech: 'bronze' },
  horseman: { name: 'Reiter', cost: 42, moves: 4, sight: 2, strength: 34, tech: 'reiten', resource: 'horses' },
  swordsman: { name: 'Schwertkämpfer', cost: 42, moves: 2, sight: 2, strength: 36, tech: 'eisen', resource: 'iron' },
  catapult: { name: 'Katapult', cost: 50, moves: 2, sight: 2, strength: 20, ranged: 32, tech: 'mathematik' },
  crossbow: { name: 'Armbrustschütze', cost: 60, moves: 2, sight: 2, strength: 30, ranged: 42, tech: 'mechanik' },
  knight: { name: 'Ritter', cost: 75, moves: 4, sight: 2, strength: 48, tech: 'rittertum', resource: 'horses' },
};
