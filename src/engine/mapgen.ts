import type { TerrainId } from '../data/terrain';
import type { WorldId } from '../data/worlds';
import { colOf, distance, flatDistance, neighbors, rowOf, withinRange } from './hex';
import { Rng, hash2 } from './rng';
import { isWater } from './sea';
import { moveCost, tileYields } from './state';
import type { GameMap, Tile } from './state';

export const MAP_WIDTH = 40;
export const MAP_HEIGHT = 26;

const LAND_SHARE: Record<WorldId, number> = { continent: 0.56, islands: 0.48 };
/** Angestrebte Zahl größerer Inseln und kleinste Fläche einer Heimatinsel. */
const ISLANDS = 8;
const HOME_SIZE = 38;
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

const isPassable = (t: Tile) => moveCost(t) !== null;

/** Mittelpunkte der Inseln, möglichst weit voneinander entfernt, jede mit eigener Größe. */
function islandCenters(rng: Rng, width: number, height: number): { x: number; y: number; weight: number }[] {
  const out: { x: number; y: number; weight: number }[] = [];
  while (out.length < ISLANDS) {
    let best = { x: 0, y: 0, weight: 1 };
    let bestGap = -1;
    for (let k = 0; k < 12; k++) {
      const p = { x: 3 + rng.next() * (width - 6), y: (2.5 + rng.next() * (height - 5)) * 0.866, weight: 0.85 + 0.4 * rng.next() };
      const gap = Math.min(99, ...out.map((o) => Math.hypot(o.x - p.x, o.y - p.y)));
      if (gap > bestGap) {
        best = p;
        bestGap = gap;
      }
    }
    out.push(best);
  }
  return out;
}

function tryGenerate(rng: Rng, world: WorldId): GameMap | null {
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
  const centers = world === 'islands' ? islandCenters(rng, width, height) : [];
  // Zwischen zwei Inseln bleibt immer eine Meerenge frei.
  const strait = (i: number) => {
    const wobble = 2.4 * (fbm(px(i), py(i), seed + 500, 5) - 0.5);
    const [a = 0, b = 99] = centers.map((o) => Math.hypot(px(i) - o.x, py(i) - o.y) / o.weight).sort((p, q) => p - q);
    return { near: a, open: b - a + wobble < 1.9 };
  };
  const dry = inner.filter((i) => !strait(i).open);
  const land = topShare(world === 'islands' ? dry : inner, (LAND_SHARE[world] * all.length) / (world === 'islands' ? dry : inner).length, (i) => {
    if (world === 'islands') return fbm(px(i), py(i), seed, 6) - 0.07 * strait(i).near;
    const dx = Math.abs(colOf(map, i) / (width - 1) - 0.5) * 2;
    const dy = Math.abs(rowOf(map, i) / (height - 1) - 0.5) * 2;
    return fbm(px(i), py(i), seed, 9) - 0.42 * Math.max(dx, dy) ** 3 - 0.12 * (dx * dx + dy * dy);
  });
  for (const i of land) map.tiles[i] = { terrain: 'grass' };

  // Kleinste Splitter verschwinden, größere Nebeninseln sind mit der Seefahrt erreichbar.
  const masses = regions(map, (t) => !isWater(t));
  for (const i of masses.filter((m) => m.length < 4).flat()) map.tiles[i] = { terrain: 'coast' };
  const main = masses.filter((m) => m.length >= 4).flat();
  if (world === 'continent' && (masses[0]?.length ?? 0) < 0.45 * all.length) return null;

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
  const arid = topShare(flat.filter((i) => cold(i) < 0.55), 0.18, (i) => -moisture(i));
  for (const i of main) {
    let terrain: TerrainId;
    if (mountains.has(i)) terrain = 'mountain';
    else if (hills.has(i)) terrain = 'hill';
    else if (frozen.has(i)) terrain = 'tundra';
    else if (arid.has(i)) terrain = 'desert';
    else terrain = moisture(i) + 0.12 * (hash2(i, 5, seed) - 0.5) > 0.5 ? 'grass' : 'plains';
    map.tiles[i] = { terrain };
  }

  const wooded = rest.filter((i) => ['grass', 'plains', 'tundra'].includes(map.tiles[i]!.terrain));
  for (const i of topShare(wooded, FOREST_SHARE, (i) => fbm(px(i), py(i), seed + 11000, 4) + 0.25 * hash2(i, 9, seed))) {
    map.tiles[i]!.forest = true;
  }

  // Von Bergen eingeschlossene Taschen werden selbst zu Gebirge, damit jede Insel zu Fuß erreichbar bleibt.
  const walkable = regions(map, isPassable);
  const pockets = masses.flatMap((m) => {
    const land = new Set(m);
    return walkable.filter((r) => land.has(r[0]!)).slice(1).flat();
  });
  if (pockets.length > 0.05 * walkable.flat().length) return null;
  for (const i of pockets) map.tiles[i] = { terrain: 'mountain' };
  if (world === 'islands' && homes(map).length < 4) return null;

  placeResources(map, rng);
  return map;
}

/** Inseln, die groß genug für den Beginn eines Volkes sind, größte zuerst. */
const homes = (map: GameMap): number[][] => regions(map, isPassable).filter((r) => r.length >= HOME_SIZE);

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
export function generateMap(rng: Rng, world: WorldId = 'continent'): GameMap {
  for (let attempt = 0; attempt < 200; attempt++) {
    const map = tryGenerate(rng, world);
    if (map) return map;
  }
  throw new Error('Kartenerzeugung fehlgeschlagen');
}

/**
 * Startfelder auf offenem Land mit gutem Umland, möglichst weit voneinander entfernt. Auf dem Festland
 * liegen alle auf der größten Landmasse, in der Inselwelt jedes auf einer eigenen.
 */
export function pickStarts(map: GameMap, rng: Rng, count: number, world: WorldId = 'continent'): number[] {
  const places = world === 'islands' ? homes(map).slice(0, count + 1) : regions(map, isPassable).slice(0, 1);
  const home = new Map(places.flatMap((r, k) => r.map((i) => [i, k] as const)));
  const ranked = map.tiles
    .map((t, i) => ({ t, i }))
    .filter(({ t, i }) => home.has(i) && !t.forest && (t.terrain === 'grass' || t.terrain === 'plains')
      && neighbors(map, i).filter((n) => isPassable(map.tiles[n]!)).length >= 4)
    .map(({ i }) => {
      const area = withinRange(map, i, 2).map((n) => tileYields(map.tiles[n]!, map.tiles[n]!.resource));
      return { i, score: area.reduce((s, y) => s + y.food + 1.1 * y.production + 0.5 * y.gold, 0) + 5 * rng.next() };
    })
    .sort((a, b) => b.score - a.score);
  // Nur die bessere Hälfte kommt infrage, damit kein Volk in der Wüste beginnt.
  const good = places.flatMap((_, k) => {
    const here = ranked.filter(({ i }) => home.get(i) === k);
    return here.slice(0, Math.max(count, Math.ceil(here.length / 2)));
  }).sort((a, b) => b.score - a.score);
  // Auf dem Festland zählt der Weg über Land. Nur ganz nah dürfen sich zwei Völker auch über die Nahtstelle nicht kommen.
  const apart = (a: number, b: number, gap: number) => (world === 'continent' ? flatDistance(map, a, b) >= gap && distance(map, a, b) >= Math.min(gap, 8) : distance(map, a, b) >= gap) && (world === 'continent' || home.get(a) !== home.get(b));
  for (let gap = count > 1 ? 20 : 0; gap >= 0; gap--) {
    // Mehrere Anfänge versuchen, sonst verbaut ein zentraler erster Platz den anderen den Raum.
    for (const first of good.slice(0, 40)) {
      const picked = [first.i];
      for (const { i } of good) {
        if (picked.length < count && picked.every((p) => apart(p, i, gap))) picked.push(i);
      }
      if (picked.length === count) return rng.shuffle(picked);
    }
  }
  throw new Error('Kein Startfeld gefunden');
}
