import { yearOf } from '../data/calendar';

/** Jahreszahl einer Runde. Ab dem Jahr 1000 ist sie auch ohne Zusatz eindeutig. */
export function yearName(turn: number): string {
  const year = yearOf(turn);
  return year < 0 ? `${-year} v. Chr.` : year < 1000 ? `${year} n. Chr.` : String(year);
}
export const rounds = (n: number): string => (n === 1 ? '1 Runde' : `${n} Runden`);
export const signed = (n: number): string => (n < 0 ? `−${-n}` : `+${n}`);
/** Halbe Bewegungspunkte mit Komma. */
export const decimal = (n: number): string => String(Math.round(n * 10) / 10).replace('.', ',');
export const people = (n: number): string => (n === 1 ? '1 Einwohner' : `${n} Einwohner`);
