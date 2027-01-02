import { isBuilding, isUnit, isWonder } from '../data/buildings';
import type { WonderId } from '../data/buildings';
import { UNITS } from '../data/units';
import { borderCost, buildCost, buildObstacle, cityYields, growthCost, nextClaim, playerIncome } from './city';
import { recover } from './combat';
import { isAlive } from './diplomacy';
import type { GameEvent } from './events';
import { neighbors } from './hex';
import { canGrow, mood } from './mood';
import { learnTech, techCost } from './research';
import { runOrders } from './orders';
import { expirePacts } from './pacts';
import { continueBuild } from './queue';
import { fullMoves } from './sea';
import { advanceSpies } from './spies';
import { helpersOf, lastTurn, score } from './state';
import type { City, GameState } from './state';
import { plunderRoutes } from './trade';
import { addUnit, freeSpot, march } from './units';
import { recordPoints } from './history';
import { markExplored } from './visibility';
import { advanceWork } from './worker';

/** Verrechnet die Erträge aller Völker und beginnt die nächste Runde. */
export function settleTurn(state: GameState, events: GameEvent[]): void {
  plunderRoutes(state, events);
  recover(state);
  // Erst alle Einkünfte bestimmen, damit die Reihenfolge der Städte keine Rolle spielt.
  const incomes = state.players.map((_, p) => playerIncome(state, p));
  const yields = state.cities.map((c) => cityYields(state, c));
  const growing = state.cities.map((c) => canGrow(state, c));
  state.cities.forEach((city, k) => {
    feed(state, city, yields[k]!.surplus, growing[k]!, events);
    city.production += yields[k]!.production;
    finishBuild(state, city, events);
    growBorder(state, city);
  });
  state.players.forEach((player, p) => {
    player.gold = Math.max(0, player.gold + incomes[p]!.gold);
    player.science += incomes[p]!.science;
    const tech = player.research;
    if (tech && player.science >= techCost(player, tech)) {
      player.science -= techCost(player, tech);
      learnTech(state, p, tech, events);
    }
  });
  advanceSpies(state, events);
  for (const u of state.units) advanceWork(state, u, events);
  recordPoints(state);

  if (state.outcome === null && state.turn >= lastTurn(state)) state.outcome = { reason: 'time', player: leader(state) };
  if (state.outcome !== null) return;

  state.turn++;
  events.push({ type: 'turnStarted', turn: state.turn });
  for (const u of state.units) {
    u.moves = fullMoves(state, u, u.pos);
    u.skipped = false;
  }
  for (const u of state.units) {
    if (u.goto !== null) march(state, u, events);
    // Automatische Arbeiter und Pioniere der Computervölker ziehen hier genauso wie die des Menschen.
    runOrders(state, u, events);
  }
  expirePacts(state, events);
  for (const c of state.cities) {
    continueBuild(state, c);
    const restless = mood(state, c) < 0;
    if (restless !== c.restless) events.push({ type: restless ? 'unrest' : 'calm', cityId: c.id });
    c.restless = restless;
  }
}

/** Volk mit den meisten Punkten, bei Gleichstand das mit der kleineren Nummer, für sich allein also der Mensch. */
function leader(state: GameState): number {
  const ranked = state.players
    .map((_, p) => ({ p, total: isAlive(state, p) ? score(state, p).total : -1 }))
    .sort((a, b) => b.total - a.total || a.p - b.p);
  return ranked[0]!.p;
}

function feed(state: GameState, city: City, surplus: number, growing: boolean, events: GameEvent[]): void {
  city.food += surplus;
  const helpers = helpersOf(state, city);
  const cost = growthCost(city.pop + helpers.length);
  if (city.food < 0) {
    city.food = 0;
    // Der Siedler geht, bevor jemand verhungert.
    const helper = helpers.at(-1);
    if (helper) {
      delete helper.task;
      events.push({ type: 'cityStarved', cityId: city.id, unitId: helper.id });
    } else if (city.pop > 1) {
      city.pop--;
      events.push({ type: 'cityStarved', cityId: city.id });
    }
  } else if (city.food >= cost) {
    if (!growing) {
      // Der volle Speicher wartet, bis die Stadt wieder zufrieden ist.
      city.food = cost;
      return;
    }
    city.food -= cost;
    city.pop++;
    events.push({ type: 'cityGrew', cityId: city.id });
  }
}

function finishBuild(state: GameState, city: City, events: GameEvent[]): void {
  const id = city.build;
  if (!id) return;
  const cost = buildCost(state, city, id);
  if (city.production < cost) return;
  // Zum Beispiel Siedler in einer Stadt, die inzwischen geschrumpft ist: Der Auftrag wartet.
  if (buildObstacle(state, city, id)) return;
  if (isUnit(id)) {
    const spot = freeSpot(state, id, city.owner, city.pos);
    if (spot === null) return;
    const unit = addUnit(state, id, city.owner, spot);
    if (id === 'settler') city.pop--;
    else if (!UNITS[id].civil && city.buildings.includes('barracks')) unit.xp = 15;
  } else if (isBuilding(id)) {
    city.buildings.push(id);
    if (id === 'walls') city.hp += 100;
    if (isWonder(id)) finishWonder(state, city, id, events);
  } else if (id === 'spy') {
    state.spies.push({ id: state.nextId++, owner: city.owner, city: null, mission: null, arrived: false, left: 0 });
  } else {
    state.outcome ??= { reason: 'science', player: city.owner };
  }
  city.production -= cost;
  city.build = null;
  events.push({ type: 'built', cityId: city.id, item: id });
}

/** Wirkung im Augenblick der Fertigstellung. Wer dasselbe Wunder baut, geht leer aus, behält aber seine Produktion. */
function finishWonder(state: GameState, city: City, id: WonderId, events: GameEvent[]): void {
  const player = state.players[city.owner]!;
  if (id === 'gardens') for (const c of state.cities) if (c.owner === city.owner) c.pop++;
  if (id === 'oracle' && player.research) {
    // Der Ertrag dieser Runde zählt schon für die nächste Technologie.
    player.science = Math.max(0, player.science - techCost(player, player.research));
    learnTech(state, city.owner, player.research, events);
  }
  for (const c of state.cities) {
    if (c.queue?.includes(id)) {
      c.queue = c.queue.filter((x) => x !== id);
      if (!c.queue.length) delete c.queue;
    }
    if (c.id === city.id || c.build !== id) continue;
    c.build = null;
    events.push({ type: 'wonderLost', cityId: c.id, item: id, to: city.id });
  }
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
