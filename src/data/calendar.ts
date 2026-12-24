/**
 * Jahre je Runde, jeweils ab der genannten Runde. Die Abschnitte folgen dem üblichen Beginn der Zeitalter, der in
 * allen Partielängen fast gleich liegt. Je weiter die Geschichte, desto langsamer vergeht die Zeit.
 */
const PACE = [
  { from: 1, years: 80 },
  { from: 41, years: 40 },
  { from: 71, years: 25 },
  { from: 111, years: 10 },
  { from: 141, years: 5 },
  { from: 181, years: 1 },
];

/** Jahr einer Runde, vor Christus negativ. Runde 1 ist 4000 v. Chr., ein Jahr null gibt es nicht. */
export function yearOf(turn: number): number {
  let year = -4000;
  PACE.forEach(({ from, years }, k) => {
    year += Math.max(0, Math.min(turn, PACE[k + 1]?.from ?? Infinity) - from) * years;
  });
  return year || 1;
}
