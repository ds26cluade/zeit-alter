export type TechId =
  | 'ackerbau' | 'toepferei' | 'tierzucht' | 'bogenschiessen' | 'bergbau' | 'schrift' | 'bronze' | 'seefahrt' | 'strassenbau'
  | 'mauerwerk' | 'reiten' | 'eisen' | 'waehrung' | 'philosophie' | 'mathematik'
  | 'ingenieurwesen' | 'rittertum' | 'mechanik' | 'navigation' | 'bildung' | 'astronomie'
  | 'buchdruck' | 'schiesspulver' | 'bankwesen' | 'metallguss' | 'hochseefahrt'
  | 'dampfkraft' | 'medizin' | 'eisenbahn' | 'waffentechnik' | 'stahl' | 'elektrizitaet'
  | 'massenproduktion' | 'chemie' | 'rundfunk' | 'antibiotika' | 'verbrennungsmotor' | 'luftfahrt'
  | 'elektronik' | 'computer' | 'kernkraft' | 'raketentechnik' | 'verbundstoffe' | 'satelliten' | 'raumfahrt';

export const ERAS = ['Antike', 'Klassik', 'Mittelalter', 'Renaissance', 'Industriezeitalter', 'Moderne', 'Raumfahrtzeitalter'] as const;

export interface TechDef {
  name: string;
  era: 0 | 1 | 2 | 3 | 4 | 5 | 6;
  cost: number;
  needs: TechId[];
}

export const TECHS: Record<TechId, TechDef> = {
  ackerbau: { name: 'Ackerbau', era: 0, cost: 0, needs: [] },
  toepferei: { name: 'Töpferei', era: 0, cost: 20, needs: ['ackerbau'] },
  tierzucht: { name: 'Tierzucht', era: 0, cost: 25, needs: ['ackerbau'] },
  bogenschiessen: { name: 'Bogenschießen', era: 0, cost: 25, needs: ['ackerbau'] },
  bergbau: { name: 'Bergbau', era: 0, cost: 25, needs: ['ackerbau'] },
  schrift: { name: 'Schrift', era: 0, cost: 40, needs: ['toepferei'] },
  bronze: { name: 'Bronze', era: 0, cost: 40, needs: ['bergbau'] },
  seefahrt: { name: 'Seefahrt', era: 0, cost: 45, needs: ['toepferei'] },
  strassenbau: { name: 'Straßenbau', era: 0, cost: 45, needs: ['bergbau'] },
  mauerwerk: { name: 'Mauerwerk', era: 1, cost: 110, needs: ['bergbau'] },
  reiten: { name: 'Reiten', era: 1, cost: 130, needs: ['tierzucht'] },
  eisen: { name: 'Eisen', era: 1, cost: 150, needs: ['bronze'] },
  waehrung: { name: 'Währung', era: 1, cost: 140, needs: ['schrift'] },
  philosophie: { name: 'Philosophie', era: 1, cost: 160, needs: ['schrift'] },
  mathematik: { name: 'Mathematik', era: 1, cost: 180, needs: ['schrift', 'mauerwerk'] },
  ingenieurwesen: { name: 'Ingenieurwesen', era: 2, cost: 650, needs: ['mathematik'] },
  rittertum: { name: 'Rittertum', era: 2, cost: 560, needs: ['reiten', 'eisen'] },
  mechanik: { name: 'Mechanik', era: 2, cost: 560, needs: ['mathematik', 'eisen'] },
  navigation: { name: 'Navigation', era: 2, cost: 560, needs: ['mathematik', 'seefahrt'] },
  bildung: { name: 'Bildung', era: 2, cost: 780, needs: ['philosophie', 'waehrung'] },
  astronomie: { name: 'Astronomie', era: 2, cost: 1400, needs: ['bildung', 'ingenieurwesen'] },
  buchdruck: { name: 'Buchdruck', era: 3, cost: 1500, needs: ['bildung'] },
  schiesspulver: { name: 'Schießpulver', era: 3, cost: 1500, needs: ['mechanik', 'ingenieurwesen'] },
  bankwesen: { name: 'Bankwesen', era: 3, cost: 1500, needs: ['bildung'] },
  metallguss: { name: 'Metallguss', era: 3, cost: 1700, needs: ['schiesspulver'] },
  hochseefahrt: { name: 'Hochseefahrt', era: 3, cost: 1500, needs: ['navigation', 'astronomie'] },
  dampfkraft: { name: 'Dampfkraft', era: 4, cost: 2400, needs: ['metallguss', 'buchdruck'] },
  medizin: { name: 'Medizin', era: 4, cost: 2400, needs: ['buchdruck', 'astronomie'] },
  eisenbahn: { name: 'Eisenbahn', era: 4, cost: 2600, needs: ['dampfkraft', 'bankwesen'] },
  waffentechnik: { name: 'Waffentechnik', era: 4, cost: 2400, needs: ['dampfkraft'] },
  stahl: { name: 'Stahl', era: 4, cost: 2600, needs: ['waffentechnik'] },
  elektrizitaet: { name: 'Elektrizität', era: 4, cost: 3200, needs: ['medizin', 'eisenbahn'] },
  massenproduktion: { name: 'Massenproduktion', era: 5, cost: 3600, needs: ['elektrizitaet', 'stahl'] },
  chemie: { name: 'Chemie', era: 5, cost: 3600, needs: ['elektrizitaet'] },
  rundfunk: { name: 'Rundfunk', era: 5, cost: 3600, needs: ['elektrizitaet'] },
  antibiotika: { name: 'Antibiotika', era: 5, cost: 3800, needs: ['chemie'] },
  verbrennungsmotor: { name: 'Verbrennungsmotor', era: 5, cost: 3800, needs: ['stahl', 'elektrizitaet'] },
  luftfahrt: { name: 'Luftfahrt', era: 5, cost: 4400, needs: ['verbrennungsmotor', 'rundfunk'] },
  elektronik: { name: 'Elektronik', era: 6, cost: 5000, needs: ['rundfunk', 'massenproduktion'] },
  computer: { name: 'Computer', era: 6, cost: 5400, needs: ['elektronik'] },
  kernkraft: { name: 'Kernkraft', era: 6, cost: 5400, needs: ['massenproduktion', 'chemie'] },
  raketentechnik: { name: 'Raketentechnik', era: 6, cost: 5400, needs: ['luftfahrt', 'chemie'] },
  verbundstoffe: { name: 'Verbundstoffe', era: 6, cost: 5400, needs: ['elektronik', 'verbrennungsmotor'] },
  satelliten: { name: 'Satelliten', era: 6, cost: 6000, needs: ['raketentechnik', 'computer'] },
  raumfahrt: { name: 'Raumfahrt', era: 6, cost: 6800, needs: ['satelliten', 'kernkraft'] },
};

export const TECH_IDS = Object.keys(TECHS) as TechId[];
