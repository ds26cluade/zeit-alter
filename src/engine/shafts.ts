import { distance, withinRange } from './hex';
import { tileOwner } from './state';
import type { City, GameState, Tile } from './state';

/** So weit reicht der Nutzen einer Bergmine, und so viel Gold bekommt jede eigene Stadt in der Nähe je Runde. */
const SHAFT_RANGE = 3;
export const SHAFT_GOLD = 2;

/** Bergmine: Die Mine im Gebirge fördert Gold, ohne dass ein Einwohner dort arbeitet. */
export const isShaft = (t: Tile): boolean => t.terrain === 'mountain' && t.improvement === 'mine';

/** Städte, die an einer Bergmine auf diesem Feld verdienen: alle nahen Städte des Volkes, dem das Feld gehört. */
export function shaftCities(state: GameState, tile: number): City[] {
  const owner = tileOwner(state, tile);
  return state.cities.filter((c) => c.owner === owner && distance(state.map, c.pos, tile) <= SHAFT_RANGE);
}

/** Gold, das die Bergminen der Umgebung in diese Stadt bringen. */
export const shaftGold = (state: GameState, city: City): number =>
  SHAFT_GOLD * withinRange(state.map, city.pos, SHAFT_RANGE).filter((i) => isShaft(state.map.tiles[i]!) && tileOwner(state, i) === city.owner).length;
