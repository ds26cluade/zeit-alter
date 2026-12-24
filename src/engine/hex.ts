/**
 * Sechseckgitter mit Spitze nach oben, ungerade Zeilen um ein halbes Feld nach rechts versetzt.
 * Ein Feld wird überall durch seinen Index `zeile * breite + spalte` bezeichnet. Die Karte ist ein Ring: Rechts neben der
 * letzten Spalte liegt wieder die erste. Oben und unten ist an den Polen Schluss.
 */
export interface Grid {
  readonly width: number;
  readonly height: number;
}

/** Reihenfolge: O, SO, SW, W, NW, NO. Die Kante i liegt in der Zeichnung zwischen Ecke i und i + 1. */
const EVEN_ROW: readonly (readonly [number, number])[] = [[1, 0], [0, 1], [-1, 1], [-1, 0], [-1, -1], [0, -1]];
const ODD_ROW: readonly (readonly [number, number])[] = [[1, 0], [1, 1], [0, 1], [-1, 0], [0, -1], [1, -1]];

export const colOf = (g: Grid, i: number): number => i % g.width;
export const rowOf = (g: Grid, i: number): number => Math.floor(i / g.width);

/** Index des Feldes oder -1 jenseits der Pole. */
export function indexAt(g: Grid, col: number, row: number): number {
  return row < 0 || row >= g.height ? -1 : row * g.width + (((col % g.width) + g.width) % g.width);
}

/** Nachbar in Richtung 0–5 oder -1 jenseits der Pole. */
export function neighbor(g: Grid, i: number, dir: number): number {
  const row = rowOf(g, i);
  const d = (row & 1 ? ODD_ROW : EVEN_ROW)[dir]!;
  return indexAt(g, colOf(g, i) + d[0], row + d[1]);
}

export function neighbors(g: Grid, i: number): readonly number[] {
  const key = g.width * 1000 + g.height;
  let known = neighborCache.get(key);
  if (!known) neighborCache.set(key, (known = []));
  return (known[i] ??= [0, 1, 2, 3, 4, 5].map((d) => neighbor(g, i, d)).filter((n) => n >= 0));
}

/** Je Kartengröße einmal berechnet, die Wegsuche fragt sehr oft danach. */
const neighborCache = new Map<number, number[][]>();

function axial(g: Grid, i: number): [number, number] {
  const row = rowOf(g, i);
  return [colOf(g, i) - (row - (row & 1)) / 2, row];
}

function roundAxial(g: Grid, q: number, r: number): number {
  const s = -q - r;
  let rq = Math.round(q);
  let rr = Math.round(r);
  const rs = Math.round(s);
  const dq = Math.abs(rq - q);
  const dr = Math.abs(rr - r);
  const ds = Math.abs(rs - s);
  if (dq > dr && dq > ds) rq = -rr - rs;
  else if (dr > ds) rr = -rq - rs;
  // `+ 0` macht aus -0 eine gewöhnliche Null.
  return indexAt(g, rq + (rr - (rr & 1)) / 2, rr) + 0;
}

export function distance(g: Grid, a: number, b: number): number {
  return length(...offset(g, a, b));
}

/** Entfernung, ohne den Ring an der Nahtstelle zu überqueren. */
export function flatDistance(g: Grid, a: number, b: number): number {
  const [aq, ar] = axial(g, a);
  const [bq, br] = axial(g, b);
  return length(bq - aq, br - ar);
}

const length = (dq: number, dr: number): number => (Math.abs(dq) + Math.abs(dr) + Math.abs(dq + dr)) / 2;

/** Versatz von a nach b auf dem kürzeren Weg um den Ring. */
function offset(g: Grid, a: number, b: number): [number, number] {
  const [aq, ar] = axial(g, a);
  const [bq, br] = axial(g, b);
  const dr = br - ar;
  const dq = bq - aq;
  const east = dq + dr / 2;
  return [east > g.width / 2 ? dq - g.width : east < -g.width / 2 ? dq + g.width : dq, dr];
}

/** Alle Felder im Umkreis, einschließlich des Mittelpunkts. */
export function withinRange(g: Grid, center: number, radius: number): number[] {
  const out: number[] = [];
  const col = colOf(g, center);
  const row = rowOf(g, center);
  for (let r = row - radius; r <= row + radius; r++) {
    for (let k = 0; k < Math.min(g.width, 2 * radius + 3); k++) {
      const i = indexAt(g, col - radius - 1 + k, r);
      if (i >= 0 && distance(g, center, i) <= radius) out.push(i);
    }
  }
  return out;
}

/** Felder auf der Geraden von a nach b. `nudge` entscheidet, auf welche Seite Grenzfälle fallen. */
export function line(g: Grid, a: number, b: number, nudge: 1 | -1): number[] {
  const [dq, dr] = offset(g, a, b);
  const n = length(dq, dr);
  const [aq, ar] = axial(g, a);
  const e = 1e-6 * nudge;
  const out: number[] = [];
  for (let k = 0; k <= n; k++) {
    const t = n === 0 ? 0 : k / n;
    out.push(roundAxial(g, aq + dq * t + e, ar + dr * t + 2 * e));
  }
  return out;
}

const SQRT3 = Math.sqrt(3);

/** Mittelpunkt des Feldes in Kartenkoordinaten, `size` ist der Abstand Mitte–Ecke. */
export function toPixel(g: Grid, i: number, size: number): { x: number; y: number } {
  const row = rowOf(g, i);
  return { x: size * SQRT3 * (colOf(g, i) + 0.5 * (row & 1)), y: size * 1.5 * row };
}

/** Länge einer Weltumrundung in Kartenkoordinaten. */
export const ringWidth = (g: Grid, size: number): number => size * SQRT3 * g.width;

/** `x` oder derselbe Ort eine oder mehrere Umrundungen weiter, je nachdem, was näher an `to` liegt. */
export const nearX = (g: Grid, size: number, x: number, to: number): number => x + ringWidth(g, size) * Math.round((to - x) / ringWidth(g, size));

/** Feld unter einem Punkt oder -1. */
export function fromPixel(g: Grid, x: number, y: number, size: number): number {
  return roundAxial(g, ((SQRT3 / 3) * x - y / 3) / size, ((2 / 3) * y) / size);
}
