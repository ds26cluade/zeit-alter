import { BUILDINGS, PROJECTS } from '../data/buildings';
import { CIVS } from '../data/civs';
import { DIFFICULTIES } from '../data/difficulty';
import { SPEED, WORKS } from '../data/improvements';
import { MISSIONS } from '../data/missions';
import { ERAS, TECHS } from '../data/techs';
import { RESOURCES, TERRAIN } from '../data/terrain';
import { UNITS } from '../data/units';
import { LENGTHS } from '../data/lengths';
import { WORLDS } from '../data/worlds';
import { MAP_HEIGHT, MAP_WIDTH } from './mapgen';
import { mood } from './mood';
import { DEEDS_MAX } from './history';
import type { History } from './history';
import { QUEUE_MAX } from './queue';
import { SAVE_VERSION } from './state';
import type { GameState } from './state';

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);
const num = (v: unknown) => typeof v === 'number' && Number.isFinite(v);
const nonNegative = (v: unknown) => num(v) && (v as number) >= 0;
const key = (table: object) => (v: unknown) => typeof v === 'string' && Object.hasOwn(table, v);
const orNull = (check: (v: unknown) => boolean) => (v: unknown) => v === null || check(v);
const optional = (check: (v: unknown) => boolean) => (v: unknown) => v === undefined || check(v);
const list = (check: (v: unknown) => boolean) => (v: unknown) => Array.isArray(v) && v.every(check);
const shape = (fields: Record<string, (v: unknown) => boolean>) => (v: unknown) =>
  isObj(v) && Object.entries(fields).every(([k, check]) => check(v[k]));

const size = MAP_WIDTH * MAP_HEIGHT;
const bool = (v: unknown) => typeof v === 'boolean';
const text = (v: unknown) => typeof v === 'string' && v.length <= 60;
const tile = (v: unknown) => Number.isInteger(v) && (v as number) >= 0 && (v as number) < size;
const index = (v: unknown) => Number.isInteger(v) && (v as number) >= 0 && (v as number) < 4;
const unique = (check: (v: unknown) => boolean) => (v: unknown) => list(check)(v) && new Set(v as unknown[]).size === (v as unknown[]).length;

/** Je Ereignis müssen die Angaben da sein, die der Rückblick anzeigt, und alle Kurven gleich lang sein. */
const isHistory = ({ points, deeds }: History): boolean => points.every((l) => l.length === points[0]!.length) && deeds.length <= DEEDS_MAX
  && (deeds as unknown as Obj[]).every((d) => (!['captured', 'war', 'eliminated', 'ally'].includes(d.kind as string) || d.on !== undefined)
    && (!['captured', 'wonder', 'goal'].includes(d.kind as string) || d.city !== undefined) && (d.kind !== 'wonder' || d.item !== undefined) && (d.kind !== 'era' || d.era !== undefined));

const isState = shape({
  version: (v) => v === SAVE_VERSION,
  seed: num, rng: num, nextId: nonNegative,
  difficulty: key(DIFFICULTIES),
  world: key(WORLDS),
  length: key(LENGTHS),
  turn: (v) => Number.isInteger(v) && (v as number) >= 1,
  map: (v) => shape({
    width: (w) => w === MAP_WIDTH,
    height: (h) => h === MAP_HEIGHT,
    tiles: list(shape({
      terrain: key(TERRAIN), resource: optional(key(RESOURCES)), improvement: optional(key({ farm: 1, mine: 1, pasture: 1 })),
      forest: optional(bool), road: optional(bool), way: optional(key({ rail: 1, motorway: 1 })), tunnel: optional(bool), fort: optional(bool), city: optional(num),
    })),
  })(v) && (v as { tiles: unknown[] }).tiles.length === size,
  players: (v) => list(shape({
    civ: key(CIVS), techs: unique(key(TECHS)), research: orNull(key(TECHS)), science: nonNegative, gold: nonNegative, founded: nonNegative,
    explored: (e) => Array.isArray(e) && e.length === size && e.every((x) => x === 0 || x === 1),
  }))(v) && (v as unknown[]).length >= 1 && (v as unknown[]).length <= 4,
  relations: list(shape({ a: index, b: index, met: bool, war: bool, since: num, truce: num, pass: optional(num), ally: optional(num), grudge: optional(num), dealt: optional(num), asked: optional(num), demand: optional(num) })),
  humans: (v) => unique(index)(v) && (v as unknown[]).length >= 1,
  offers: list(shape({ by: index, to: index, turn: num, price: optional(num), deal: optional(shape({ kind: key({ pass: 1, ally: 1, tech: 1, tribute: 1, ransom: 1 }), want: optional(key(TECHS)), give: optional(key(TECHS)) })) })),
  units: list(shape({
    id: num, type: key(UNITS), owner: index, pos: tile, hp: num, moves: nonNegative, goto: orNull(tile),
    skipped: bool, resting: bool, auto: bool, work: orNull(shape({ kind: key(WORKS), left: num, tile: optional(tile) })),
    task: optional((v) => (isObj(v) && (v.kind === 'land' || v.kind === 'shaft') ? shape({ kind: key({ land: 1, shaft: 1 }), tile }) : isObj(v) && v.kind === 'road' ? shape({ kind: key({ road: 1 }), from: tile, to: tile, direct: optional((d) => d === true), way: optional(key(SPEED)) }) : shape({ kind: key({ explore: 1, station: 1, circle: 1 }) }))(v)),
    xp: nonNegative, dug: nonNegative, acted: bool, flown: optional(bool), lap: optional(num), promotions: unique(key({ attack: 1, defense: 1, healing: 1 })),
  })),
  cities: list(shape({
    id: num, owner: index, name: text, pos: tile, food: nonNegative, production: nonNegative, border: num, claimed: nonNegative,
    pop: (v) => Number.isInteger(v) && (v as number) >= 1,
    build: orNull(key({ ...UNITS, ...BUILDINGS, ...PROJECTS })), queue: optional((v) => list(key({ ...UNITS, ...BUILDINGS, ...PROJECTS }))(v) && (v as unknown[]).length <= QUEUE_MAX), auto: optional((v) => v === true), buildings: unique(key(BUILDINGS)), hp: nonNegative, fired: bool, hit: bool, capitalOf: orNull(index), founder: index, taken: orNull(num), restless: bool, grace: optional(nonNegative), agitated: optional(num),
    focus: key({ balanced: 1, growth: 1, production: 1, gold: 1, science: 1 }), locked: list(tile),
  })),
  routes: list(shape({ city: num, to: num, path: list(tile), raided: bool })),
  spies: list(shape({ id: num, owner: index, city: orNull(num), mission: orNull(key(MISSIONS)), arrived: bool, left: nonNegative })),
  circled: optional(shape({ player: index, turn: num })),
  history: optional((v) => shape({
    from: nonNegative, points: list(list(num)),
    deeds: list(shape({
      turn: num, by: index, kind: key({ captured: 1, war: 1, eliminated: 1, ally: 1, wonder: 1, era: 1, goal: 1, circled: 1 }), on: optional(index), city: optional(text),
      capital: optional((c) => c === true), item: optional(key(BUILDINGS)), era: optional((e) => Number.isInteger(e) && (e as number) >= 0 && (e as number) < ERAS.length),
    })),
  })(v) && isHistory(v as History)),
  outcome: orNull(shape({ reason: key({ science: 1, time: 1, conquest: 1, eliminated: 1 }), player: index })),
});

/** Hebt ältere Spielstände Schritt für Schritt auf den heutigen Stand. */
function upgrade(data: unknown): unknown {
  if (!isObj(data)) return data;
  if (data.version === 2) return upgrade(addRivals(data));
  if (data.version === 3) return upgrade({ ...data, version: 4, difficulty: 'normal' });
  if (data.version === 4) return upgrade({ ...data, version: 5, world: 'continent' });
  if (data.version === 5) return upgrade({ ...data, version: 6, routes: [] });
  if (data.version === 6) return upgrade({ ...data, version: 7, length: 'short' });
  if (data.version === 7) return upgrade(addMood(data));
  if (data.version === 8) return upgrade({ ...data, version: 9, spies: [] });
  if (data.version === 9) return upgrade(addPaving(data));
  if (data.version === 10) return addHumans(data);
  return data;
}

const each = (v: unknown, fn: (o: Obj) => Obj) => (Array.isArray(v) ? v.map((o) => (isObj(o) ? { ...o, ...fn(o) } : o)) : v);

/** Wer eine Stadt früher erobert hat, gilt als Gründer, außer bei Hauptstädten. */
const addMood = (data: Obj): Obj => ({
  ...data, version: 8, cities: each(data.cities, (c) => ({ founder: c.capitalOf ?? c.owner, taken: null, restless: false })),
});

/** Straßen gehörten früher zu „Reiten“. Wer es beherrscht, behält sie. */
const addPaving = (data: Obj): Obj => ({
  ...data, version: 10, players: each(data.players, (p) => (Array.isArray(p.techs) && p.techs.includes('reiten') ? { techs: [...p.techs, 'strassenbau'] } : {})),
});

/** Früher war Volk 0 immer der einzige Mensch, und Angebote nannten nur den Absender. */
const addHumans = (data: Obj): Obj => ({
  ...data, version: 11, humans: [0], offers: Array.isArray(data.offers) ? data.offers.map((by) => ({ by, to: 0, turn: data.turn })) : data.offers,
});

/** Partien aus Etappe 2 laufen ohne Gegner weiter. */
function addRivals(data: Obj): Obj {
  return {
    ...data,
    version: 3,
    relations: [],
    offers: [],
    players: each(data.players, () => ({ civ: 'rome' })),
    units: each(data.units, () => ({ xp: 0, promotions: [], dug: 0, acted: false })),
    cities: each(data.cities, (c) => {
      const has = (b: string) => Array.isArray(c.buildings) && c.buildings.includes(b);
      return { hp: has('walls') ? 300 : 200, fired: false, hit: false, capitalOf: has('palace') ? 0 : null };
    }),
  };
}

/** Prüft gespeicherte oder fremde Daten, bevor sie als Spielstand gelten. */
export function restore(raw: unknown): GameState | null {
  const data = upgrade(raw);
  if (!isState(data)) return null;
  const state = data as GameState;
  const ids = new Set(state.cities.map((c) => c.id));
  const n = state.players.length;
  const consistent = state.map.tiles.every((t) => t.city === undefined || ids.has(t.city))
    && [...state.units, ...state.cities].every((x) => x.owner < n)
    && state.cities.every((c) => (c.capitalOf ?? 0) < n)
    && state.routes.every((r) => ids.has(r.city) && state.cities.some((c) => c.id === r.to && c.pos === r.path.at(-1)))
    && new Set(state.routes.map((r) => r.city)).size === state.routes.length
    && state.spies.every((s) => s.owner < n && (s.city === null || ids.has(s.city)))
    && state.humans.every((p) => p < n)
    && state.offers.every((o) => o.by < n && o.to < n && o.by !== o.to)
    && state.relations.length === (n * (n - 1)) / 2
    && state.relations.every((r) => r.a < r.b && r.b < n)
    && (state.outcome?.player ?? 0) < n && (state.circled?.player ?? 0) < n
    && (!state.history || (state.history.points.length === n && state.history.deeds.every((d) => d.by < n && (!('on' in d) || d.on < n))));
  if (!consistent) return null;
  // Große Städte aus älteren Partien sollen nicht über Nacht in Unruhe geraten.
  if (isObj(raw) && (raw.version as number) < 8) for (const c of state.cities) c.grace = Math.max(0, -mood(state, c));
  return state;
}

export function parseSave(json: string): GameState | null {
  try {
    return restore(JSON.parse(json));
  } catch {
    return null;
  }
}
