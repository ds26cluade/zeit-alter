import { UNITS } from '../data/units';
import type { UnitTypeId } from '../data/units';
import { neighbors } from './hex';
import { generateMap, pickStart } from './mapgen';
import { Rng } from './rng';
import { moveCost } from './state';
import type { GameState } from './state';
import { reveal } from './visibility';

export function newGame(seed: number): GameState {
  const rng = new Rng(seed);
  const map = generateMap(rng);
  const start = pickStart(map, rng);
  const state: GameState = {
    version: 1,
    seed,
    rng: 0,
    turn: 1,
    map,
    players: [{ name: 'Rom', techs: ['ackerbau'], explored: map.tiles.map(() => 0) }],
    units: [],
    nextUnitId: 1,
  };
  const beside = neighbors(map, start).filter((n) => moveCost(map.tiles[n]!) !== null);
  addUnit(state, 'scout', 0, start);
  addUnit(state, 'warrior', 0, beside[rng.int(beside.length)]!);
  state.rng = rng.state;
  return state;
}

function addUnit(state: GameState, type: UnitTypeId, owner: number, pos: number): void {
  const { moves, sight } = UNITS[type];
  state.units.push({ id: state.nextUnitId++, type, owner, pos, hp: 100, moves, goto: null, skipped: false });
  reveal(state, owner, pos, sight);
}
