import { BUILDINGS, PROJECTS } from '../data/buildings';
import { WORKS } from '../data/improvements';
import { TECHS } from '../data/techs';
import { RESOURCES, TERRAIN } from '../data/terrain';
import { UNITS } from '../data/units';
import { MAP_HEIGHT, MAP_WIDTH } from './mapgen';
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
const first = (v: unknown) => v === 0;

const isState = shape({
  version: (v) => v === SAVE_VERSION,
  seed: num, rng: num, nextId: nonNegative,
  turn: (v) => Number.isInteger(v) && (v as number) >= 1,
  map: (v) => shape({
    width: (w) => w === MAP_WIDTH,
    height: (h) => h === MAP_HEIGHT,
    tiles: list(shape({
      terrain: key(TERRAIN), resource: optional(key(RESOURCES)), improvement: optional(key({ farm: 1, mine: 1, pasture: 1 })),
      forest: optional(bool), road: optional(bool), city: optional(num),
    })),
  })(v) && (v as { tiles: unknown[] }).tiles.length === size,
  players: (v) => list(shape({
    name: text, techs: list(key(TECHS)), research: orNull(key(TECHS)), science: nonNegative, gold: nonNegative, founded: nonNegative,
    explored: (e) => Array.isArray(e) && e.length === size && e.every((x) => x === 0 || x === 1),
  }))(v) && (v as unknown[]).length === 1,
  units: list(shape({
    id: num, type: key(UNITS), owner: first, pos: tile, hp: num, moves: nonNegative, goto: orNull(tile),
    skipped: bool, resting: bool, auto: bool, work: orNull(shape({ kind: key(WORKS), left: num })),
  })),
  cities: list(shape({
    id: num, owner: first, name: text, pos: tile, food: nonNegative, production: nonNegative, border: num, claimed: nonNegative,
    pop: (v) => Number.isInteger(v) && (v as number) >= 1,
    build: orNull(key({ ...UNITS, ...BUILDINGS, ...PROJECTS })), buildings: list(key(BUILDINGS)),
    focus: key({ balanced: 1, growth: 1, production: 1, gold: 1, science: 1 }), locked: list(tile),
  })),
  outcome: orNull(shape({ reason: (v) => v === 'science' || v === 'time', player: first })),
});

/** Prüft eine fremde Datei, bevor sie als Spielstand gilt. */
export function parseSave(json: string): GameState | null {
  try {
    const data: unknown = JSON.parse(json);
    if (!isState(data)) return null;
    const state = data as GameState;
    const ids = new Set(state.cities.map((c) => c.id));
    return state.map.tiles.every((t) => t.city === undefined || ids.has(t.city)) ? state : null;
  } catch {
    return null;
  }
}
