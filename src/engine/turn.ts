import { buildDef, isBuilding, isUnit } from '../data/buildings';
import { TECHS } from '../data/techs';
import { UNITS } from '../data/units';
import { borderCost, buildObstacle, cityYields, growthCost, nextClaim, playerIncome } from './city';
import type { GameEvent } from './events';
import { neighbors } from './hex';
import { LAST_TURN } from './state';
import type { City, GameState } from './state';
import { addUnit, freeSpot, march } from './units';
import { markExplored } from './visibility';
import { advanceWork, runAuto } from './worker';

/** Verrechnet die Erträge und beginnt die nächste Runde. */
export function startNextTurn(state: GameState, events: GameEvent[]): void {
  // Erst alle Einkünfte bestimmen, damit die Reihenfolge der Städte keine Rolle spielt.
  const incomes = state.players.map((_, p) => playerIncome(state, p));
  const yields = state.cities.map((c) => cityYields(state, c));
  state.cities.forEach((city, k) => {
    feed(city, yields[k]!.surplus, events);
    city.production += yields[k]!.production;
    finishBuild(state, city, events);
    growBorder(state, city);
  });
  state.players.forEach((player, p) => {
    player.gold = Math.max(0, player.gold + incomes[p]!.gold);
    player.science += incomes[p]!.science;
    const tech = player.research;
    if (tech && player.science >= TECHS[tech].cost) {
      player.science -= TECHS[tech].cost;
      player.techs.push(tech);
      player.research = null;
      // Handel ist nur ein Lückenfüller: Nach neuem Wissen fragt die Stadt wieder nach einem Auftrag.
      for (const c of state.cities) if (c.owner === p && c.build === 'trade') c.build = null;
      events.push({ type: 'techDone', tech });
    }
  });
  for (const u of state.units) advanceWork(state, u, events);

  if (state.outcome === null && state.turn >= LAST_TURN) state.outcome = { reason: 'time', player: 0 };
  if (state.outcome !== null) {
    events.push({ type: 'gameOver' });
    return;
  }

  state.turn++;
  events.push({ type: 'turnStarted', turn: state.turn });
  for (const u of state.units) {
    u.moves = UNITS[u.type].moves;
    u.skipped = false;
  }
  for (const u of state.units) {
    if (u.goto !== null) march(state, u, events);
    runAuto(state, u, events);
  }
}

function feed(city: City, surplus: number, events: GameEvent[]): void {
  city.food += surplus;
  if (city.food < 0) {
    city.food = 0;
    if (city.pop > 1) {
      city.pop--;
      events.push({ type: 'cityStarved', cityId: city.id });
    }
  } else if (city.food >= growthCost(city.pop)) {
    city.food -= growthCost(city.pop);
    city.pop++;
    events.push({ type: 'cityGrew', cityId: city.id });
  }
}

function finishBuild(state: GameState, city: City, events: GameEvent[]): void {
  const id = city.build;
  if (!id || city.production < buildDef(id).cost) return;
  // Zum Beispiel Siedler in einer Stadt, die inzwischen geschrumpft ist: Der Auftrag wartet.
  if (buildObstacle(state, city, id)) return;
  if (isUnit(id)) {
    const spot = freeSpot(state, id, city.pos);
    if (spot === null) return;
    addUnit(state, id, city.owner, spot);
    if (id === 'settler') city.pop--;
  } else if (isBuilding(id)) {
    city.buildings.push(id);
  } else {
    state.outcome = { reason: 'science', player: city.owner };
  }
  city.production -= buildDef(id).cost;
  city.build = null;
  events.push({ type: 'built', cityId: city.id, item: id });
}

function growBorder(state: GameState, city: City): void {
  city.border += city.buildings.includes('temple') ? 2 : 1;
  if (city.border < borderCost(city.claimed)) return;
  const tile = nextClaim(state, city);
  if (tile === null) return;
  city.border -= borderCost(city.claimed);
  city.claimed++;
  state.map.tiles[tile]!.city = city.id;
  markExplored(state, city.owner, [tile, ...neighbors(state.map, tile)]);
}
