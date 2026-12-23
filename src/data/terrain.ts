import type { TechId } from './techs';

export type TerrainId = 'grass' | 'plains' | 'tundra' | 'desert' | 'hill' | 'coast' | 'mountain';
export type ResourceId = 'wheat' | 'fish' | 'gold' | 'horses' | 'iron';

export interface Yields {
  food: number;
  production: number;
  gold: number;
}

export interface TerrainDef extends Yields {
  name: string;
  /** Bewegungskosten zu Fuß, `null` heißt nicht betretbar. Wasser befahren Schiffe und eingeschiffte Einheiten. */
  moveCost: number | null;
  blocksSight?: boolean;
}

export const TERRAIN: Record<TerrainId, TerrainDef> = {
  grass: { name: 'Grasland', food: 2, production: 0, gold: 0, moveCost: 1 },
  plains: { name: 'Ebene', food: 1, production: 1, gold: 0, moveCost: 1 },
  tundra: { name: 'Tundra', food: 1, production: 0, gold: 0, moveCost: 1 },
  desert: { name: 'Wüste', food: 0, production: 0, gold: 0, moveCost: 1 },
  hill: { name: 'Hügel', food: 0, production: 2, gold: 0, moveCost: 2 },
  coast: { name: 'Meer', food: 1, production: 0, gold: 1, moveCost: null },
  mountain: { name: 'Gebirge', food: 0, production: 0, gold: 0, moveCost: null, blocksSight: true },
};

export const FOREST = { name: 'Wald', production: 1, moveCost: 2 };

export interface ResourceDef extends Yields {
  name: string;
  /** Vorkommen ist erst mit dieser Technologie erkennbar. */
  revealedBy?: TechId;
}

export const RESOURCES: Record<ResourceId, ResourceDef> = {
  wheat: { name: 'Weizen', food: 1, production: 0, gold: 0 },
  fish: { name: 'Fisch', food: 1, production: 0, gold: 0 },
  gold: { name: 'Gold', food: 0, production: 0, gold: 2 },
  horses: { name: 'Pferde', food: 0, production: 1, gold: 0, revealedBy: 'tierzucht' },
  iron: { name: 'Eisen', food: 0, production: 1, gold: 0, revealedBy: 'eisen' },
};
