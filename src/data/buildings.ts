import type { TechId } from './techs';
import { UNITS } from './units';
import type { UnitTypeId } from './units';

export type BuildingId =
  | 'palace' | 'granary' | 'harbor' | 'barracks' | 'library' | 'walls' | 'market' | 'temple' | 'workshop' | 'university';
/** Vorhaben ohne bleibendes Gebäude. */
export type ProjectId = 'trade' | 'observatory';
export type BuildId = UnitTypeId | BuildingId | ProjectId;

export interface BuildingDef {
  name: string;
  cost: number;
  effect: string;
  tech?: TechId;
  /** Zuschläge der Stadt, `percent` wirkt nach allen festen Zuschlägen. */
  flat?: { food?: number; production?: number; gold?: number; science?: number };
  percent?: { production?: number; gold?: number; science?: number };
  /** Wirkt erst, sobald es Kämpfe gibt. */
  military?: true;
}

export const BUILDINGS: Record<BuildingId, BuildingDef> = {
  palace: { name: 'Palast', cost: 0, effect: '+3 Produktion, +3 Gold, +2 Forschung', flat: { production: 3, gold: 3, science: 2 } },
  granary: { name: 'Kornspeicher', cost: 35, effect: '+2 Nahrung', tech: 'toepferei', flat: { food: 2 } },
  harbor: { name: 'Hafen', cost: 50, effect: '+1 Nahrung auf jedem Meeresfeld, ein Handelsweg', tech: 'seefahrt' },
  barracks: { name: 'Kaserne', cost: 40, effect: 'Neue Kampfeinheiten starten mit Beförderung', tech: 'bronze', military: true },
  library: { name: 'Bibliothek', cost: 45, effect: '+1 Forschung je 2 Einwohner', tech: 'schrift' },
  walls: { name: 'Stadtmauer', cost: 45, effect: '+100 Lebenspunkte, +8 Stadtstärke', tech: 'mauerwerk', military: true },
  market: { name: 'Markt', cost: 60, effect: '+3 Gold, dann +25 %, ein Handelsweg', tech: 'waehrung', flat: { gold: 3 }, percent: { gold: 25 } },
  temple: { name: 'Tempel', cost: 60, effect: '+2 Forschung, Grenze wächst doppelt so schnell', tech: 'philosophie', flat: { science: 2 } },
  workshop: { name: 'Werkstatt', cost: 90, effect: '+2 Produktion, dann +15 %', tech: 'ingenieurwesen', flat: { production: 2 }, percent: { production: 15 } },
  university: { name: 'Universität', cost: 110, effect: '+50 % Forschung', tech: 'bildung', percent: { science: 50 } },
};

export const PROJECTS: Record<ProjectId, { name: string; cost: number; effect: string; tech?: TechId }> = {
  observatory: { name: 'Große Sternwarte', cost: 600, effect: 'Gewinnt die Partie durch Wissenschaft', tech: 'astronomie' },
  trade: { name: 'Waren verkaufen', cost: Infinity, effect: '1 Gold je 2 Produktion, bis zur nächsten Technologie' },
};

export const isUnit = (id: BuildId): id is UnitTypeId => id in UNITS;
export const isBuilding = (id: BuildId): id is BuildingId => id in BUILDINGS;

export function buildDef(id: BuildId): { name: string; cost: number; tech?: TechId } {
  return isUnit(id) ? UNITS[id] : isBuilding(id) ? BUILDINGS[id] : PROJECTS[id];
}

/** Alles Baubare in der Reihenfolge, in der es angezeigt wird. */
export const BUILD_IDS: BuildId[] = [
  'observatory',
  ...(Object.keys(UNITS) as UnitTypeId[]).filter((u) => UNITS[u].civil),
  ...(Object.keys(BUILDINGS) as BuildingId[]).filter((b) => b !== 'palace'),
  ...(Object.keys(UNITS) as UnitTypeId[]).filter((u) => !UNITS[u].civil),
  'trade',
];
