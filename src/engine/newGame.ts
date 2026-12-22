import { neighbors } from './hex';
import { generateMap, pickStart } from './mapgen';
import { Rng } from './rng';
import { SAVE_VERSION, moveCost } from './state';
import type { GameState } from './state';
import { addUnit } from './units';

export function newGame(seed: number): GameState {
  const rng = new Rng(seed);
  const map = generateMap(rng);
  const start = pickStart(map, rng);
  const state: GameState = {
    version: SAVE_VERSION,
    seed,
    rng: 0,
    turn: 1,
    map,
    players: [{
      name: 'Rom', techs: ['ackerbau'], research: null, science: 0, gold: 20, founded: 0,
      explored: map.tiles.map(() => 0),
    }],
    units: [],
    cities: [],
    nextId: 1,
    outcome: null,
  };
  const beside = rng.shuffle(neighbors(map, start).filter((n) => moveCost(map.tiles[n]!) !== null));
  addUnit(state, 'settler', 0, start);
  addUnit(state, 'warrior', 0, beside[0]!);
  addUnit(state, 'scout', 0, beside[1]!);
  state.rng = rng.state;
  return state;
}
