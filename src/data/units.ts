export type UnitTypeId = 'scout' | 'warrior';

export interface UnitDef {
  name: string;
  strength: number;
  moves: number;
  sight: number;
}

export const UNITS: Record<UnitTypeId, UnitDef> = {
  scout: { name: 'Kundschafter', strength: 10, moves: 3, sight: 2 },
  warrior: { name: 'Krieger', strength: 20, moves: 2, sight: 2 },
};
