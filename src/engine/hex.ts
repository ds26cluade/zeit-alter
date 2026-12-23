/**
 * Sechseckgitter mit Spitze nach oben, ungerade Zeilen um ein halbes Feld nach rechts versetzt.
 * Ein Feld wird überall durch seinen Index `zeile * breite + spalte` bezeichnet.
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

/** Index des Feldes oder -1 außerhalb der Karte. */
export function indexAt(g: Grid, col: number, row: number): number {
  return col < 0 || row < 0 || col >= g.width || row >= g.height ? -1 : row * g.width + col;
}

/** Nachbar in Richtung 0–5 oder -1 am Kartenrand. */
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
  const [aq, ar] = axial(g, a);
  const [bq, br] = axial(g, b);
  return (Math.abs(aq - bq) + Math.abs(ar - br) + Math.abs(aq + ar - bq - br)) / 2;
}

/** Alle Felder im Umkreis, einschließlich des Mittelpunkts. */
export function withinRange(g: Grid, center: number, radius: number): number[] {
  const out: number[] = [];
  const col = colOf(g, center);
  const row = rowOf(g, center);
  for (let r = row - radius; r <= row + radius; r++) {
    for (let c = col - radius - 1; c <= col + radius + 1; c++) {
      const i = indexAt(g, c, r);
      if (i >= 0 && distance(g, center, i) <= radius) out.push(i);
    }
  }
  return out;
}

/** Felder auf der Geraden von a nach b. `nudge` entscheidet, auf welche Seite Grenzfälle fallen. */
export function line(g: Grid, a: number, b: number, nudge: 1 | -1): number[] {
  const n = distance(g, a, b);
  const [aq, ar] = axial(g, a);
  const [bq, br] = axial(g, b);
  const e = 1e-6 * nudge;
  const out: number[] = [];
  for (let k = 0; k <= n; k++) {
    const t = n === 0 ? 0 : k / n;
    out.push(roundAxial(g, aq + (bq - aq) * t + e, ar + (br - ar) * t + 2 * e));
  }
  return out;
}

const SQRT3 = Math.sqrt(3);

/** Mittelpunkt des Feldes in Kartenkoordinaten, `size` ist der Abstand Mitte–Ecke. */
export function toPixel(g: Grid, i: number, size: number): { x: number; y: number } {
  const row = rowOf(g, i);
  return { x: size * SQRT3 * (colOf(g, i) + 0.5 * (row & 1)), y: size * 1.5 * row };
}

/** Feld unter einem Punkt oder -1. */
export function fromPixel(g: Grid, x: number, y: number, size: number): number {
  return roundAxial(g, ((SQRT3 / 3) * x - y / 3) / size, ((2 / 3) * y) / size);
}
