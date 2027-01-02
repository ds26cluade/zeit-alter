import { BUILDINGS, PROJECTS } from '../data/buildings';
import { CIVS } from '../data/civs';
import { DIFFICULTIES } from '../data/difficulty';
import { SPEED, WORKS } from '../data/improvements';
import { LENGTHS } from '../data/lengths';
import { MISSIONS } from '../data/missions';
import { TECHS } from '../data/techs';
import { UNITS } from '../data/units';
import { WORLDS } from '../data/worlds';
import type { Command } from './commands';
import { MAP_HEIGHT, MAP_WIDTH } from './mapgen';
import type { GameSetup } from './newGame';
import { QUEUE_MAX } from './queue';

type Check = (v: unknown) => boolean;
const whole = (below: number): Check => (v) => Number.isInteger(v) && (v as number) >= 0 && (v as number) < below;
const oneOf = (table: object): Check => (v) => typeof v === 'string' && Object.hasOwn(table, v);
const maybe = (check: Check): Check => (v) => v === undefined || check(v);

const id = whole(1e9);
const tile = whole(MAP_WIDTH * MAP_HEIGHT);
const player = whole(4);

/** Alle Befehle, die ein Mitspieler über das Netz schicken darf, mit ihren Feldern. Rundenende und Ausstieg regelt der Raum. */
const COMMANDS: Record<Exclude<Command['type'], 'endTurn' | 'retire' | 'revealMap'>, Record<string, Check>> = {
  moveUnit: { unitId: id, target: tile },
  land: { unitId: id, target: maybe(tile) },
  skipUnit: { unitId: id },
  restUnit: { unitId: id },
  cancelOrder: { unitId: id },
  foundCity: { unitId: id },
  work: { unitId: id, kind: oneOf(WORKS) },
  automate: { unitId: id },
  dig: { unitId: id, target: tile },
  buildRoad: { unitId: id, target: tile, from: maybe(tile), direct: maybe((v) => v === true), way: maybe(oneOf(SPEED)) },
  explore: { unitId: id },
  circle: { unitId: id },
  station: { unitId: id, target: tile },
  attack: { unitId: id, target: tile },
  promote: { unitId: id, promotion: oneOf({ attack: 1, defense: 1, healing: 1 }) },
  upgrade: { unitId: id },
  setBuild: { cityId: id, item: oneOf({ ...UNITS, ...BUILDINGS, ...PROJECTS }) },
  setQueue: { cityId: id, items: (v) => Array.isArray(v) && v.length <= QUEUE_MAX && v.every(oneOf({ ...UNITS, ...BUILDINGS, ...PROJECTS })) },
  autoBuild: { cityId: id, on: (v) => typeof v === 'boolean', all: maybe((v) => v === true) },
  buy: { cityId: id },
  setFocus: { cityId: id, focus: oneOf({ balanced: 1, growth: 1, production: 1, gold: 1, science: 1 }) },
  toggleTile: { cityId: id, tile },
  cityAttack: { cityId: id, target: tile },
  openRoute: { cityId: id, to: id },
  closeRoute: { cityId: id },
  declareWar: { on: player },
  makePeace: { with: player },
  propose: { with: player, deal: (v) => {
    const kind = (v as { kind?: unknown } | null)?.kind;
    if (kind !== 'tech') return oneOf({ pass: 1, ally: 1, tribute: 1, ransom: 1 })(kind) && Object.keys(v as object).length === 1;
    return Object.entries(v as object).every(([k, x]) => k === 'kind' || ((k === 'want' || k === 'give') && oneOf(TECHS)(x)));
  } },
  answer: { with: player, accept: (v) => typeof v === 'boolean' },
  endPact: { with: player },
  setResearch: { tech: oneOf(TECHS) },
  buyResearch: {},
  sendSpy: { spyId: id, cityId: id, mission: oneOf(MISSIONS) },
  recallSpy: { spyId: id },
  upgradeAll: {},
};

const SETUP: Record<keyof GameSetup, Check> = {
  civ: oneOf(CIVS), rivals: whole(3), difficulty: oneOf(DIFFICULTIES), world: oneOf(WORLDS), length: oneOf(LENGTHS),
};

/** Übernimmt nur die bekannten Felder und nur, wenn alle stimmen. */
function pick(raw: unknown, fields: Record<string, Check>): Record<string, unknown> | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const out: Record<string, unknown> = {};
  for (const [key, check] of Object.entries(fields)) {
    const value = Object.hasOwn(raw, key) ? (raw as Record<string, unknown>)[key] : undefined;
    if (!check(value)) return null;
    if (value !== undefined) out[key] = value;
  }
  return out;
}

/** Prüft einen Befehl aus dem Netz. Ob er gerade erlaubt ist, entscheidet danach `applyCommand`. */
export function parseCommand(raw: unknown): Command | null {
  const type = (raw as { type?: unknown } | null)?.type;
  if (typeof type !== 'string' || !Object.hasOwn(COMMANDS, type)) return null;
  const fields = pick(raw, COMMANDS[type as keyof typeof COMMANDS]);
  return fields && ({ type, ...fields } as Command);
}

export const parseSetup = (raw: unknown): GameSetup | null => pick(raw, SETUP) as GameSetup | null;
