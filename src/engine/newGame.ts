import { CIV_IDS } from '../data/civs';
import type { CivId } from '../data/civs';
import type { DifficultyId } from '../data/difficulty';
import type { LengthId } from '../data/lengths';
import type { WorldId } from '../data/worlds';
import { neighbors } from './hex';
import { generateMap, pickStarts } from './mapgen';
import { Rng } from './rng';
import { SAVE_VERSION, moveCost } from './state';
import type { GameState } from './state';
import { addUnit } from './units';

export interface GameOptions {
  civ: CivId;
  /** Volk eines zweiten Menschen in einer gemeinsamen Partie. Er spielt Volk 1. */
  guest?: CivId;
  /** Anzahl der Computervölker, 0 bis 3, zu zweit höchstens 2. */
  rivals: number;
  difficulty?: DifficultyId;
  world?: WorldId;
  length?: LengthId;
}

/** Alles, was man vor einer Partie wählt. */
export type GameSetup = Required<Omit<GameOptions, 'guest'>>;

export function newGame(seed: number, { civ, guest, rivals, difficulty = 'normal', world = 'continent', length = 'short' }: GameOptions = { civ: 'rome', rivals: 0 }): GameState {
  const humans = guest ? [civ, guest] : [civ];
  const rng = new Rng(seed);
  const map = generateMap(rng, world);
  const starts = pickStarts(map, rng, rivals + humans.length, world);
  const civs = [...humans, ...rng.shuffle(CIV_IDS.filter((c) => !humans.includes(c))).slice(0, rivals)];
  const state: GameState = {
    version: SAVE_VERSION,
    seed,
    rng: 0,
    turn: 1,
    difficulty,
    world,
    length,
    map,
    players: civs.map((c) => ({
      civ: c, techs: ['ackerbau'], research: null, science: 0, gold: 20, founded: 0, explored: map.tiles.map(() => 0),
    })),
    relations: civs.flatMap((_, a) => civs.slice(a + 1).map((__, k) => ({ a, b: a + 1 + k, met: false, war: false, since: 1, truce: 0 }))),
    humans: humans.map((_, p) => p),
    offers: [],
    units: [],
    cities: [],
    routes: [],
    spies: [],
    nextId: 1,
    outcome: null,
  };
  starts.forEach((start, player) => {
    const beside = rng.shuffle(neighbors(map, start).filter((n) => moveCost(map.tiles[n]!) !== null));
    addUnit(state, 'settler', player, start);
    addUnit(state, 'warrior', player, beside[0]!);
    addUnit(state, 'scout', player, beside[1]!);
  });
  state.rng = rng.state;
  return state;
}
