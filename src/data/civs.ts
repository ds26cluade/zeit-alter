export type CivId = 'rome' | 'egypt' | 'greece' | 'celts';

export interface CivDef {
  name: string;
  /** Mehrzahl für Sätze wie „Die Kelten erklären dir den Krieg“. */
  people: string;
  trait: string;
  color: string;
  /** Form der Spielfiguren, damit Völker nicht nur an der Farbe erkennbar sind. */
  token: 'circle' | 'diamond' | 'square' | 'hexagon';
  /** Neigung des Computers zum Krieg, 0 bis 1. */
  aggression: number;
  cities: string[];
}

export const CIVS: Record<CivId, CivDef> = {
  rome: {
    name: 'Rom', people: 'Römer', color: '#1f4e79', token: 'circle', aggression: 0.55,
    trait: 'Gebäude kosten ein Drittel weniger, wenn sie in der Hauptstadt schon stehen',
    cities: ['Rom', 'Ostia', 'Capua', 'Ravenna', 'Neapolis', 'Tarent', 'Brundisium', 'Ancona', 'Pisae', 'Verona', 'Mediolanum', 'Aquileia', 'Syrakus', 'Cumae', 'Arretium', 'Florentia'],
  },
  egypt: {
    name: 'Ägypten', people: 'Ägypter', color: '#8a5a00', token: 'diamond', aggression: 0.3,
    trait: 'Bauernhöfe auf Grasland geben zusätzlich 1 Gold',
    cities: ['Memphis', 'Theben', 'Heliopolis', 'Gizeh', 'Abydos', 'Assuan', 'Edfu', 'Luxor', 'Sais', 'Tanis', 'Bubastis', 'Esna', 'Dendera', 'Amarna', 'Faiyum', 'Buto'],
  },
  greece: {
    name: 'Griechenland', people: 'Griechen', color: '#00695c', token: 'square', aggression: 0.4,
    trait: 'Die erste Technologie jedes neuen Zeitalters kostet ein Drittel weniger',
    cities: ['Athen', 'Sparta', 'Korinth', 'Theben am Ismenos', 'Argos', 'Delphi', 'Milet', 'Ephesos', 'Rhodos', 'Knossos', 'Megara', 'Olympia', 'Pella', 'Chalkis', 'Eretria', 'Naxos'],
  },
  celts: {
    name: 'Kelten', people: 'Kelten', color: '#6d2a7e', token: 'hexagon', aggression: 0.6,
    trait: 'Wald bremst ihre Einheiten nicht und gibt zusätzlich 1 Gold',
    cities: ['Bibracte', 'Gergovia', 'Alesia', 'Manching', 'Lutetia', 'Avaricum', 'Cenabum', 'Vesontio', 'Durocortorum', 'Condate', 'Burdigala', 'Tolosa', 'Heuneburg', 'Hochdorf', 'Entremont', 'Camulodunum'],
  },
};

export const CIV_IDS = Object.keys(CIVS) as CivId[];
