import type { TerrainId } from '../data/terrain';
import { colOf, distance, neighbors, rowOf, withinRange } from './hex';
import { Rng, hash2 } from './rng';
import { moveCost, tileYields } from './state';
import type { GameMap, Tile } from './state';

export const MAP_WIDTH = 40;
export const MAP_HEIGHT = 26;

const LAND_SHARE = 0.56;
const MOUNTAIN_SHARE = 0.09;
const HILL_SHARE = 0.18;
const FOREST_SHARE = 0.32;

function valueNoise(x: number, y: number, seed: number): number {
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const fade = (t: number) => t * t * (3 - 2 * t);
  const u = fade(x - x0);
  const v = fade(y - y0);
  const top = hash2(x0, y0, seed) * (1 - u) + hash2(x0 + 1, y0, seed) * u;
  const bottom = hash2(x0, y0 + 1, seed) * (1 - u) + hash2(x0 + 1, y0 + 1, seed) * u;
  return top * (1 - v) + bottom * v;
}

/** Überlagertes Rauschen, ungefähr in [0, 1]. */
function fbm(x: number, y: number, seed: number, scale: number): number {
  let sum = 0;
  let amp = 0.5;
  let freq = 1 / scale;
  for (let o = 0; o < 4; o++) {
    sum += amp * valueNoise(x * freq, y * freq, seed + o * 101);
    amp *= 0.5;
    freq *= 2;
  }
  return sum / 0.9375;
}

/** Zusammenhängende Gebiete der Felder, für die `inside` gilt, größtes zuerst. */
export function regions(map: GameMap, inside: (t: Tile) => boolean): number[][] {
  const seen = new Set<number>();
  const out: number[][] = [];
  map.tiles.forEach((t, start) => {
    if (seen.has(start) || !inside(t)) return;
    const region = [start];
    seen.add(start);
    for (const i of region) {
      for (const n of neighbors(map, i)) {
        if (!seen.has(n) && inside(map.tiles[n]!)) {
          seen.add(n);
          region.push(n);
        }
      }
    }
    out.push(region);
  });
  return out.sort((a, b) => b.length - a.length);
}

/** Die `share` höchstbewerteten Felder aus `pool`. */
function topShare(pool: number[], share: number, score: (i: number) => number): Set<number> {
  const ranked = pool.map((i) => [score(i), i] as const).sort((a, b) => b[0] - a[0]);
  return new Set(ranked.slice(0, Math.round(pool.length * share)).map(([, i]) => i));
}

const isWater = (t: Tile) => t.terrain === 'coast';
const isPassable = (t: Tile) => moveCost(t) !== null;

function tryGenerate(rng: Rng): GameMap | null {
  const width = MAP_WIDTH;
  const height = MAP_HEIGHT;
  const seed = rng.int(1e9);
  const all = Array.from({ length: width * height }, (_, i) => i);
  const map: GameMap = { width, height, tiles: all.map(() => ({ terrain: 'coast' as TerrainId })) };
  const px = (i: number) => colOf(map, i) + 0.5 * (rowOf(map, i) & 1);
  const py = (i: number) => rowOf(map, i) * 0.866;

  // Landmasse: Rauschen, das zum Rand hin absinkt.
  const inner = all.filter((i) => {
    const c = colOf(map, i);
    const r = rowOf(map, i);
    return c > 0 && r > 0 && c < width - 1 && r < height - 1;
  });
  const land = topShare(inner, (LAND_SHARE * all.length) / inner.length, (i) => {
    const dx = Math.abs(colOf(map, i) / (width - 1) - 0.5) * 2;
    const dy = Math.abs(rowOf(map, i) / (height - 1) - 0.5) * 2;
    return fbm(px(i), py(i), seed, 9) - 0.42 * Math.max(dx, dy) ** 3 - 0.12 * (dx * dx + dy * dy);
  });
  for (const i of land) map.tiles[i] = { terrain: 'grass' };

  // Nur die größte Landmasse bleibt, Nebeninseln wären ohne Schiffe unerreichbar.
  const [main = [], ...islands] = regions(map, (t) => !isWater(t));
  for (const i of islands.flat()) map.tiles[i] = { terrain: 'coast' };
  if (main.length < 0.45 * all.length) return null;

  // Gebirgsketten folgen den Kämmen eines Rauschfelds, Hügel legen sich darum.
  const ridge = (i: number) => {
    const n = fbm(px(i), py(i), seed + 7000, 11);
    return 1 - Math.abs(2 * n - 1) * 2.2 + 0.45 * fbm(px(i), py(i), seed + 8000, 4);
  };
  const mountains = topShare(main, MOUNTAIN_SHARE, ridge);
  const rest = main.filter((i) => !mountains.has(i));
  const hills = topShare(rest, HILL_SHARE, (i) => 0.5 * ridge(i) + 0.9 * hash2(i, 3, seed));

  // Klima: Kälte nimmt zu den Kartenrändern oben und unten zu, Trockenheit kommt aus eigenem Rauschen.
  const moisture = (i: number) => fbm(px(i), py(i), seed + 9000, 8);
  const cold = (i: number) => Math.abs((rowOf(map, i) / (height - 1)) * 2 - 1) + 0.35 * (fbm(px(i), py(i), seed + 9500, 6) - 0.5);
  const flat = rest.filter((i) => !hills.has(i));
  const frozen = topShare(flat, 0.13, cold);
  const dry = topShare(flat.filter((i) => cold(i) < 0.55), 0.18, (i) => -moisture(i));
  for (const i of main) {
    let terrain: TerrainId;
    if (mountains.has(i)) terrain = 'mountain';
    else if (hills.has(i)) terrain = 'hill';
    else if (frozen.has(i)) terrain = 'tundra';
    else if (dry.has(i)) terrain = 'desert';
    else terrain = moisture(i) + 0.12 * (hash2(i, 5, seed) - 0.5) > 0.5 ? 'grass' : 'plains';
    map.tiles[i] = { terrain };
  }

  const wooded = rest.filter((i) => ['grass', 'plains', 'tundra'].includes(map.tiles[i]!.terrain));
  for (const i of topShare(wooded, FOREST_SHARE, (i) => fbm(px(i), py(i), seed + 11000, 4) + 0.25 * hash2(i, 9, seed))) {
    map.tiles[i]!.forest = true;
  }

  // Von Bergen eingeschlossene Taschen werden selbst zu Gebirge, damit alles Begehbare verbunden ist.
  const [walkable = [], ...pockets] = regions(map, isPassable);
  const lost = pockets.flat();
  if (lost.length > 0.05 * walkable.length) return null;
  for (const i of lost) map.tiles[i] = { terrain: 'mountain' };

  placeResources(map, rng);
  return map;
}

function placeResources(map: GameMap, rng: Rng): void {
  const nearLand = (i: number) => neighbors(map, i).some((n) => !isWater(map.tiles[n]!));
  const open = (t: Tile) => !t.forest && (t.terrain === 'grass' || t.terrain === 'plains');
  const rules = [
    ['wheat', 14, open],
    ['horses', 9, open],
    ['iron', 9, (t: Tile) => t.terrain === 'hill'],
    ['gold', 8, (t: Tile) => t.terrain === 'hill' || t.terrain === 'desert'],
    ['fish', 14, (t: Tile, i: number) => isWater(t) && nearLand(i)],
  ] as const;
  const placed: number[] = [];
  for (const [resource, count, fits] of rules) {
    const same: number[] = [];
    const candidates = rng.shuffle(map.tiles.map((_, i) => i).filter((i) => fits(map.tiles[i]!, i)));
    for (const i of candidates) {
      if (same.length >= count) break;
      if (same.some((o) => distance(map, o, i) < 4) || placed.some((o) => distance(map, o, i) < 2)) continue;
      map.tiles[i]!.resource = resource;
      same.push(i);
      placed.push(i);
    }
  }
}

/** Erzeugt eine Karte. Gleicher Zufallszustand ergibt dieselbe Karte. */
export function generateMap(rng: Rng): GameMap {
  for (let attempt = 0; attempt < 200; attempt++) {
    const map = tryGenerate(rng);
    if (map) return map;
  }
  throw new Error('Kartenerzeugung fehlgeschlagen');
}

/** Startfelder auf offenem Land mit gutem Umland, möglichst weit voneinander entfernt. */
export function pickStarts(map: GameMap, rng: Rng, count: number): number[] {
  const ranked = map.tiles
    .map((t, i) => ({ t, i }))
    .filter(({ t, i }) => !t.forest && (t.terrain === 'grass' || t.terrain === 'plains')
      && neighbors(map, i).filter((n) => isPassable(map.tiles[n]!)).length >= 4)
    .map(({ i }) => {
      const area = withinRange(map, i, 2).map((n) => tileYields(map.tiles[n]!, map.tiles[n]!.resource));
      return { i, score: area.reduce((s, y) => s + y.food + 1.1 * y.production + 0.5 * y.gold, 0) + 5 * rng.next() };
    })
    .sort((a, b) => b.score - a.score);
  // Nur die bessere Hälfte kommt infrage, damit kein Volk in der Wüste beginnt.
  const good = ranked.slice(0, Math.max(count, Math.ceil(ranked.length / 2)));
  for (let gap = count > 1 ? 20 : 0; gap >= 0; gap--) {
    // Mehrere Anfänge versuchen, sonst verbaut ein zentraler erster Platz den anderen den Raum.
    for (const first of good.slice(0, 40)) {
      const picked = [first.i];
      for (const { i } of good) {
        if (picked.length < count && picked.every((p) => distance(map, p, i) >= gap)) picked.push(i);
      }
      if (picked.length === count) return rng.shuffle(picked);
    }
  }
  throw new Error('Kein Startfeld gefunden');
}
