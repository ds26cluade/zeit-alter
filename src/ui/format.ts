export const rounds = (n: number): string => (n === 1 ? '1 Runde' : `${n} Runden`);
export const signed = (n: number): string => (n < 0 ? `−${-n}` : `+${n}`);
/** Halbe Bewegungspunkte mit Komma. */
export const decimal = (n: number): string => String(Math.round(n * 10) / 10).replace('.', ',');
export const people = (n: number): string => (n === 1 ? '1 Einwohner' : `${n} Einwohner`);
