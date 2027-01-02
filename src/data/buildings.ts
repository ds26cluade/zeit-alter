import type { LengthId } from './lengths';
import type { TechId } from './techs';
import { UNITS } from './units';
import type { UnitTypeId } from './units';

export type BuildingId =
  | 'palace' | 'granary' | 'harbor' | 'barracks' | 'library' | 'walls' | 'market' | 'temple' | 'theater' | 'workshop' | 'university' | 'agency'
  | 'academy' | 'press' | 'bank' | 'factory' | 'hospital' | 'park' | 'station'
  | 'powerplant' | 'assembly' | 'laboratory' | 'radio' | 'clinic' | 'airport' | 'television' | 'datacenter' | 'reactor' | 'groundstation' | WonderId;
/** Weltwunder, jedes gibt es auf der Welt nur einmal. */
export type WonderId = 'lighthouse' | 'greatlibrary' | 'pyramids' | 'oracle' | 'gardens' | 'greatwall' | 'cathedral' | 'bazaar' | 'infirmary' | 'irontower' | 'dam' | 'telescope';
/** Vorhaben ohne bleibendes Gebäude. */
export type ProjectId = 'trade' | 'spy' | 'observatory' | 'exhibition' | 'moonlanding';
export type BuildId = UnitTypeId | BuildingId | ProjectId;

export interface BuildingDef {
  name: string;
  cost: number;
  effect: string;
  tech?: TechId;
  /** Zuschläge der Stadt, `percent` wirkt nach allen festen Zuschlägen. */
  flat?: { food?: number; production?: number; gold?: number; science?: number };
  percent?: { production?: number; gold?: number; science?: number };
  /** Laufende Kosten in Gold je Runde. */
  upkeep?: number;
  /** Jedes weitere im Reich kostet so viel mehr. */
  rising?: number;
  /** Zuschlag auf die Zufriedenheit der Stadt. */
  mood?: number;
  /** Wirkt erst, sobald es Kämpfe gibt. */
  military?: true;
  /** Gibt es nur in Partien dieser Längen. */
  only?: readonly LengthId[];
  wonder?: true;
  /** Zuschläge eines Weltwunders in jeder Stadt seines Volkes. */
  empire?: { production?: number; gold?: number; science?: number; mood?: number; strength?: number };
}

export const BUILDINGS: Record<BuildingId, BuildingDef> = {
  palace: { name: 'Palast', cost: 0, effect: '+3 Produktion, +3 Gold, +2 Forschung', flat: { production: 3, gold: 3, science: 2 } },
  granary: { name: 'Kornspeicher', cost: 35, effect: '+2 Nahrung', tech: 'toepferei', flat: { food: 2 } },
  harbor: { name: 'Hafen', cost: 50, effect: '+1 Nahrung auf jedem Meeresfeld, ein Handelsweg', tech: 'seefahrt' },
  barracks: { name: 'Kaserne', cost: 40, effect: 'Platz für 20 Kampfeinheiten, neue starten mit Beförderung', tech: 'bronze', military: true },
  library: { name: 'Bibliothek', cost: 45, effect: '+1 Forschung je 2 Einwohner', tech: 'schrift' },
  walls: { name: 'Stadtmauer', cost: 45, effect: '+100 Lebenspunkte, +8 Stadtstärke', tech: 'mauerwerk', military: true },
  market: { name: 'Markt', cost: 60, effect: '+3 Gold, dann +25 %, ein Handelsweg', tech: 'waehrung', flat: { gold: 3 }, percent: { gold: 25 } },
  temple: { name: 'Tempel', cost: 60, effect: '+2 Zufriedenheit, +2 Forschung, Grenze wächst doppelt so schnell', tech: 'philosophie', flat: { science: 2 }, mood: 2 },
  theater: { name: 'Theater', cost: 75, effect: '+3 Zufriedenheit', tech: 'mauerwerk', mood: 3 },
  workshop: { name: 'Werkstatt', cost: 90, effect: '+2 Produktion, dann +15 %', tech: 'ingenieurwesen', flat: { production: 2 }, percent: { production: 15 } },
  university: { name: 'Universität', cost: 110, effect: '+50 % Forschung', tech: 'bildung', percent: { science: 50 } },
  agency: { name: 'Geheimdienst', cost: 160, effect: 'Fremde Spione scheitern meist und fliegen auf, kostet 4 Gold je Runde', tech: 'bildung', upkeep: 4, rising: 40 },
  academy: { name: 'Akademie', cost: 130, effect: '+2 Forschung, dann +25 %', tech: 'astronomie', flat: { science: 2 }, percent: { science: 25 }, only: ['long', 'epic'] },
  press: { name: 'Druckerei', cost: 140, effect: '+3 Forschung, dann +25 %', tech: 'buchdruck', flat: { science: 3 }, percent: { science: 25 } },
  bank: { name: 'Bank', cost: 140, effect: '+3 Gold, dann +25 %', tech: 'bankwesen', flat: { gold: 3 }, percent: { gold: 25 } },
  factory: { name: 'Fabrik', cost: 200, effect: '+4 Produktion, dann +25 %', tech: 'dampfkraft', flat: { production: 4 }, percent: { production: 25 } },
  hospital: { name: 'Krankenhaus', cost: 160, effect: '+4 Nahrung', tech: 'medizin', flat: { food: 4 } },
  park: { name: 'Stadtpark', cost: 160, effect: '+4 Zufriedenheit', tech: 'medizin', mood: 4 },
  station: { name: 'Bahnhof', cost: 180, effect: '+3 Produktion, +3 Gold, dann +15 %', tech: 'eisenbahn', flat: { production: 3, gold: 3 }, percent: { production: 15, gold: 15 } },
  powerplant: { name: 'Kraftwerk', cost: 220, effect: '+4 Produktion, dann +20 %', tech: 'elektrizitaet', flat: { production: 4 }, percent: { production: 20 }, only: ['epic'] },
  assembly: { name: 'Montagewerk', cost: 260, effect: '+5 Produktion, dann +20 %', tech: 'massenproduktion', flat: { production: 5 }, percent: { production: 20 } },
  laboratory: { name: 'Forschungslabor', cost: 260, effect: '+5 Forschung, dann +25 %', tech: 'chemie', flat: { science: 5 }, percent: { science: 25 } },
  radio: { name: 'Rundfunkhaus', cost: 220, effect: '+4 Zufriedenheit, +4 Gold', tech: 'rundfunk', flat: { gold: 4 }, mood: 4 },
  clinic: { name: 'Klinik', cost: 240, effect: '+6 Nahrung', tech: 'antibiotika', flat: { food: 6 } },
  airport: { name: 'Flughafen', cost: 280, effect: 'Platz für 2 Flugzeuge, +6 Gold, dann +25 %', tech: 'luftfahrt', flat: { gold: 6 }, percent: { gold: 25 } },
  television: { name: 'Fernsehstudio', cost: 300, effect: '+5 Zufriedenheit, +5 Gold', tech: 'elektronik', flat: { gold: 5 }, mood: 5 },
  datacenter: { name: 'Rechenzentrum', cost: 340, effect: '+8 Forschung, dann +30 %', tech: 'computer', flat: { science: 8 }, percent: { science: 30 } },
  reactor: { name: 'Kernkraftwerk', cost: 340, effect: '+8 Produktion, dann +25 %', tech: 'kernkraft', flat: { production: 8 }, percent: { production: 25 } },
  groundstation: { name: 'Bodenstation', cost: 300, effect: '+5 Forschung, +5 Gold', tech: 'satelliten', flat: { science: 5, gold: 5 } },
  lighthouse: { name: 'Leuchtturm', cost: 90, effect: 'Alle deine Schiffe ziehen 1 Feld weiter', tech: 'seefahrt', wonder: true },
  greatlibrary: { name: 'Große Bibliothek', cost: 110, effect: '+1 Forschung in jeder Stadt, hier 2 mehr', tech: 'schrift', flat: { science: 2 }, wonder: true, empire: { science: 1 } },
  pyramids: { name: 'Pyramiden', cost: 140, effect: '+1 Produktion in jeder Stadt', tech: 'mauerwerk', wonder: true, empire: { production: 1 } },
  oracle: { name: 'Orakel', cost: 150, effect: 'Die laufende Forschung ist sofort abgeschlossen', tech: 'philosophie', wonder: true },
  gardens: { name: 'Hängende Gärten', cost: 180, effect: 'Jede Stadt wächst sofort um 1 Einwohner, hier +3 Nahrung', tech: 'mathematik', flat: { food: 3 }, wonder: true },
  greatwall: { name: 'Große Mauer', cost: 280, effect: '+6 Stadtstärke in jeder Stadt', tech: 'ingenieurwesen', wonder: true, empire: { strength: 6 } },
  cathedral: { name: 'Große Kathedrale', cost: 320, effect: '+2 Zufriedenheit in jeder Stadt', tech: 'bildung', wonder: true, empire: { mood: 2 } },
  bazaar: { name: 'Großer Basar', cost: 480, effect: '+2 Gold für jeden deiner Handelswege, hier +5 Gold', tech: 'bankwesen', flat: { gold: 5 }, wonder: true },
  infirmary: { name: 'Großes Lazarett', cost: 650, effect: 'Alle deine Einheiten heilen 10 Leben mehr je Runde', tech: 'medizin', wonder: true },
  irontower: { name: 'Eiserner Turm', cost: 800, effect: '+4 Gold in jeder Stadt', tech: 'elektrizitaet', wonder: true, empire: { gold: 4 } },
  dam: { name: 'Großer Staudamm', cost: 1000, effect: '+5 Produktion in jeder Stadt', tech: 'massenproduktion', wonder: true, empire: { production: 5 } },
  telescope: { name: 'Weltraumteleskop', cost: 1300, effect: '+6 Forschung in jeder Stadt', tech: 'satelliten', wonder: true, empire: { science: 6 } },
};
export const WONDER_IDS = (Object.keys(BUILDINGS) as BuildingId[]).filter((b): b is WonderId => !!BUILDINGS[b].wonder);

export const PROJECTS: Record<ProjectId, { name: string; cost: number; effect: string; tech?: TechId; only?: readonly LengthId[] }> = {
  observatory: { name: 'Große Sternwarte', cost: 600, effect: 'Gewinnt die Partie durch Wissenschaft', tech: 'astronomie', only: ['short'] },
  exhibition: { name: 'Weltausstellung', cost: 1100, effect: 'Gewinnt die Partie durch Wissenschaft', tech: 'elektrizitaet', only: ['long'] },
  moonlanding: { name: 'Mondlandung', cost: 2400, effect: 'Gewinnt die Partie durch Wissenschaft', tech: 'raumfahrt', only: ['epic'] },
  spy: { name: 'Spion', cost: 50, effect: 'Stiehlt oder sabotiert in fremden Städten, schützt zu Hause vor fremden Spionen', tech: 'mathematik' },
  trade: { name: 'Waren verkaufen', cost: Infinity, effect: '1 Gold je 2 Produktion, bis zur nächsten Technologie' },
};

export const isUnit = (id: BuildId): id is UnitTypeId => id in UNITS;
export const isBuilding = (id: BuildId): id is BuildingId => id in BUILDINGS;

export const isWonder = (id: BuildId | null): id is WonderId => id !== null && isBuilding(id) && !!BUILDINGS[id].wonder;

/** Vorhaben, mit dem man durch Wissenschaft gewinnt. */
export const isGoal = (id: BuildId | null): boolean => id === 'observatory' || id === 'exhibition' || id === 'moonlanding';

export function buildDef(id: BuildId): { name: string; cost: number; tech?: TechId; only?: readonly LengthId[] } {
  return isUnit(id) ? UNITS[id] : isBuilding(id) ? BUILDINGS[id] : PROJECTS[id];
}

/** Alles Baubare in der Reihenfolge, in der es angezeigt wird. */
export const BUILD_IDS: BuildId[] = [
  'observatory', 'exhibition', 'moonlanding', 'spy',
  ...(Object.keys(UNITS) as UnitTypeId[]).filter((u) => UNITS[u].civil),
  ...(Object.keys(BUILDINGS) as BuildingId[]).filter((b) => b !== 'palace'),
  ...(Object.keys(UNITS) as UnitTypeId[]).filter((u) => !UNITS[u].civil),
  'trade',
];
