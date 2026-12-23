import type { ResourceId } from './terrain';
import type { TechId } from './techs';

export type UnitTypeId =
  | 'settler' | 'worker' | 'pioneer' | 'scout' | 'warrior' | 'archer' | 'spearman'
  | 'horseman' | 'swordsman' | 'catapult' | 'crossbow' | 'knight'
  | 'galley' | 'cog'
  | 'musketeer' | 'dragoon' | 'cannon' | 'frigate' | 'rifleman' | 'artillery' | 'ironclad';

export interface UnitDef {
  name: string;
  cost: number;
  moves: number;
  sight: number;
  /** Zivile Einheiten kämpfen nicht und teilen sich ein Feld mit einer Kampfeinheit. */
  civil?: true;
  /** Schiffe fahren nur auf Wasser und in eigene Küstenstädte. */
  ship?: true;
  strength: number;
  ranged?: number;
  tech?: TechId;
  resource?: ResourceId;
  /** Reiterei, gegen die Speerkämpfer einen Vorteil haben. */
  mounted?: true;
  /** Geschütz mit Vorteil gegen Städte. */
  siege?: true;
  /** Nächste Fassung beim Modernisieren. */
  next?: UnitTypeId;
}

export const UNITS: Record<UnitTypeId, UnitDef> = {
  settler: { name: 'Siedler', cost: 40, moves: 2, sight: 2, civil: true, strength: 0 },
  worker: { name: 'Arbeiter', cost: 30, moves: 2, sight: 2, civil: true, strength: 0 },
  pioneer: { name: 'Pionier', cost: 35, moves: 3, sight: 2, civil: true, strength: 0, tech: 'strassenbau' },
  scout: { name: 'Kundschafter', cost: 15, moves: 3, sight: 2, strength: 10 },
  warrior: { name: 'Krieger', cost: 20, moves: 2, sight: 2, strength: 20, next: 'swordsman' },
  archer: { name: 'Bogenschütze', cost: 28, moves: 2, sight: 2, strength: 15, ranged: 25, tech: 'bogenschiessen', next: 'crossbow' },
  spearman: { name: 'Speerkämpfer', cost: 30, moves: 2, sight: 2, strength: 25, tech: 'bronze', next: 'musketeer' },
  horseman: { name: 'Reiter', cost: 42, moves: 4, sight: 2, strength: 34, tech: 'reiten', resource: 'horses', mounted: true, next: 'knight' },
  swordsman: { name: 'Schwertkämpfer', cost: 42, moves: 2, sight: 2, strength: 36, tech: 'eisen', resource: 'iron', next: 'musketeer' },
  catapult: { name: 'Katapult', cost: 50, moves: 2, sight: 2, strength: 20, ranged: 32, tech: 'mathematik', siege: true, next: 'cannon' },
  crossbow: { name: 'Armbrustschütze', cost: 60, moves: 2, sight: 2, strength: 30, ranged: 42, tech: 'mechanik', next: 'musketeer' },
  knight: { name: 'Ritter', cost: 75, moves: 4, sight: 2, strength: 48, tech: 'rittertum', resource: 'horses', mounted: true, next: 'dragoon' },
  galley: { name: 'Galeere', cost: 36, moves: 4, sight: 2, ship: true, strength: 28, tech: 'seefahrt', next: 'cog' },
  cog: { name: 'Kogge', cost: 65, moves: 5, sight: 2, ship: true, strength: 34, ranged: 40, tech: 'navigation', next: 'frigate' },
  musketeer: { name: 'Musketier', cost: 90, moves: 2, sight: 2, strength: 56, tech: 'schiesspulver', next: 'rifleman' },
  dragoon: { name: 'Dragoner', cost: 120, moves: 4, sight: 2, strength: 60, tech: 'metallguss', resource: 'horses', mounted: true },
  cannon: { name: 'Kanone', cost: 110, moves: 2, sight: 2, strength: 38, ranged: 54, tech: 'metallguss', siege: true, next: 'artillery' },
  frigate: { name: 'Fregatte', cost: 110, moves: 6, sight: 2, ship: true, strength: 50, ranged: 56, tech: 'hochseefahrt', next: 'ironclad' },
  rifleman: { name: 'Schütze', cost: 140, moves: 2, sight: 2, strength: 74, tech: 'waffentechnik' },
  artillery: { name: 'Artillerie', cost: 160, moves: 2, sight: 2, strength: 50, ranged: 72, tech: 'stahl', siege: true },
  ironclad: { name: 'Panzerschiff', cost: 170, moves: 6, sight: 2, ship: true, strength: 72, ranged: 74, tech: 'stahl' },
};
