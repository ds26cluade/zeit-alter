import { WORKS, isWay } from '../data/improvements';
import { TECHS } from '../data/techs';
import { cityYields } from './city';
import type { GameEvent } from './events';
import { distance, neighbors } from './hex';
import { mood } from './mood';
import { findPath, reachEver, roundsUntil } from './path';
import { nextRoad, openSites } from './roads';
import { isAir } from './air';
import { cargoOf, isAfloat, isWater, needsEscort } from './sea';
import { isShaft, shaftCities } from './shafts';
import { isUndug, possibleWorks } from './state';
import type { City, GameState, Unit } from './state';
import { disembark, landingPlan, landingRoute, march } from './units';
import { voyagePath } from './voyage';
import { flee, runWorker, startWork } from './worker';

/** Einheiten, die von selbst erkunden können. */
export const canExplore = (unit: Unit): boolean => unit.type === 'scout' || unit.type === 'pioneer';

/** Am schnellsten erreichbares Feld, von dem aus es Unbekanntes zu entdecken gibt. */
export function suggestScouting(state: GameState, unit: Unit): number | null {
  const { explored } = state.players[unit.owner]!;
  let best: number | null = null;
  let bestCost = Infinity;
  for (const [i, cost] of reachEver(state, unit, true)) {
    if (i === unit.pos || cost > bestCost || (cost === bestCost && i > best!)) continue;
    if (neighbors(state.map, i).every((n) => explored[n] === 1)) continue;
    best = i;
    bestCost = cost;
  }
  return best;
}

/** Landeinheiten, die in der Stadt stehen. */
export const garrisonOf = (state: GameState, city: City): Unit[] =>
  state.units.filter((u) => u.pos === city.pos && u.owner === city.owner && needsEscort(u.type));

/** Eigene Siedler, die in dieser Stadt mithelfen könnten, der nächste zuerst. Wer schon irgendwo mithilft, bleibt dort. */
export function settlersFor(state: GameState, city: City): { unit: Unit; rounds: number }[] {
  return state.units
    .filter((u) => u.owner === city.owner && u.type === 'settler' && u.task?.kind !== 'station')
    .flatMap((unit) => {
      if (unit.pos === city.pos) return [{ unit, rounds: 0 }];
      const path = findPath(state, unit, city.pos);
      return path ? [{ unit, rounds: roundsUntil(unit, path.at(-1)!) }] : [];
    })
    .sort((a, b) => a.rounds - b.rounds || a.unit.id - b.unit.id);
}

/** Zufriedenheit und Überschuss an Nahrung, wenn noch ein Siedler mithilft. */
export function withHelper(state: GameState, city: City, unit: Unit): { mood: number; surplus: number } {
  const next = { ...state, units: [...state.units.filter((u) => u.id !== unit.id), { ...unit, pos: city.pos, goto: null, task: { kind: 'station' as const } }] };
  return { mood: mood(next, city), surplus: cityYields(next, city).surplus };
}

/** Eigene Kampfeinheiten, die in die Stadt ziehen können, die nächste zuerst. Die letzte Einheit einer anderen Stadt bleibt dort. */
export function guards(state: GameState, city: City): { unit: Unit; rounds: number }[] {
  return state.units
    .filter((u) => u.owner === city.owner && needsEscort(u.type) && u.pos !== city.pos && !state.cities.some((c) => c.pos === u.pos && garrisonOf(state, c).length < 2))
    .flatMap((unit) => {
      const path = findPath(state, unit, city.pos);
      return path ? [{ unit, rounds: roundsUntil(unit, path.at(-1)!) }] : [];
    })
    .sort((a, b) => a.rounds - b.rounds || a.unit.id - b.unit.id);
}

/** Setzt laufende Aufträge fort: automatische Arbeiter, Straßenbau, Erkundung, Weltumrundung und Landungen. */
export function runOrders(state: GameState, unit: Unit, events: GameEvent[]): void {
  if (unit.task?.kind === 'explore') explore(state, unit, events);
  else if (unit.task?.kind === 'circle') circle(state, unit, events);
  else if (unit.task?.kind === 'shaft') digShaft(state, unit, unit.task.tile, events);
  else if (unit.task?.kind === 'land') bringAshore(state, unit, unit.task.tile, events);
  else if (unit.type === 'pioneer') pave(state, unit, events);
  else runWorker(state, unit, events);
}

function explore(state: GameState, unit: Unit, events: GameEvent[]): void {
  while (unit.moves > 0 && unit.task) {
    const target = suggestScouting(state, unit);
    if (target === null) {
      delete unit.task;
      events.push({ type: 'explored', unitId: unit.id, owner: unit.owner });
      returnAshore(state, unit, events);
      return;
    }
    const before = events.length;
    unit.goto = target;
    march(state, unit, events);
    unit.goto = null;
    // Ein Feind oder ein versperrter Weg beendet die Erkundung, dann entscheidet der Spieler.
    if (events.slice(before).some((e) => e.type === 'orderBlocked')) delete unit.task;
  }
}

/** Nächste eigene Stadt, sonst das nächste Land, für eine Einheit, die auf dem Wasser ist. */
export function shoreFor(state: GameState, unit: Unit): number | null {
  if (!isAfloat(state.map, unit) || isAir(unit.type)) return null;
  const land = [...reachEver(state, unit, true)].filter(([i]) => !isWater(state.map.tiles[i]!)).sort((a, b) => a[1] - b[1] || a[0] - b[0]);
  const home = land.find(([i]) => state.cities.some((c) => c.pos === i && c.owner === unit.owner));
  return (home ?? land[0])?.[0] ?? null;
}

/** Endet ein Auftrag auf dem Wasser, bleibt niemand dort liegen. */
function returnAshore(state: GameState, unit: Unit, events: GameEvent[]): void {
  const shore = shoreFor(state, unit);
  if (shore === null) return;
  unit.goto = shore;
  march(state, unit, events);
}

/** Beladenes Schiff: neben das Ziel fahren und dort alle absetzen. */
function bringAshore(state: GameState, ship: Unit, tile: number, events: GameEvent[]): void {
  const stop = (blocked: boolean) => {
    delete ship.task;
    if (blocked) events.push({ type: 'orderBlocked', unitId: ship.id, owner: ship.owner, reason: 'terrain' });
  };
  if (!cargoOf(state, ship).length) return stop(false);
  if (distance(state.map, ship.pos, tile) !== 1 && ship.moves > 0) {
    const berth = landingRoute(state, ship, tile)?.at(-2)?.tile;
    if (berth === undefined) return stop(true);
    const before = events.length;
    ship.goto = berth;
    march(state, ship, events);
    ship.goto = null;
    if (events.slice(before).some((e) => e.type === 'orderBlocked')) return stop(false);
  }
  // Wer gerade erst an Bord ist, kann erst in der nächsten Runde an Land.
  if (distance(state.map, ship.pos, tile) !== 1 || cargoOf(state, ship).some((u) => u.moves <= 0)) return;
  const plan = landingPlan(state, ship, tile);
  if (plan[0]?.tile !== tile) return stop(true);
  disembark(state, plan, events);
  events.push({ type: 'landed', unitId: ship.id, owner: ship.owner, tile, count: plan.flatMap((l) => l.units).length });
  stop(false);
}

/** Weltumrundung: Feld für Feld weiter, denn unterwegs taucht neues Land auf. */
function circle(state: GameState, unit: Unit, events: GameEvent[]): void {
  while (unit.moves > 0 && unit.task) {
    const next = voyagePath(state, unit)?.[0]?.tile;
    if (next === undefined) {
      delete unit.task;
      events.push({ type: 'orderBlocked', unitId: unit.id, owner: unit.owner, reason: 'terrain' });
      return;
    }
    const before = events.length;
    unit.goto = next;
    march(state, unit, events);
    unit.goto = null;
    if (events.slice(before).some((e) => e.type === 'orderBlocked')) delete unit.task;
  }
}

/** Feld, von dem aus der Pionier hier baut: das Feld selbst, vor einem Gebirge das nächste begehbare daneben. */
function standFor(state: GameState, unit: Unit, site: number): number | null {
  if (!isUndug(state.map.tiles[site]!)) return site === unit.pos || findPath(state, unit, site) ? site : null;
  const spots = neighbors(state.map, site).filter((i) => !isWater(state.map.tiles[i]!));
  if (spots.includes(unit.pos)) return unit.pos;
  return spots.flatMap((i) => {
    const path = findPath(state, unit, i);
    return path ? [{ i, n: roundsUntil(unit, path.at(-1)!), steps: path.length }] : [];
  }).sort((a, b) => a.n - b.n || a.steps - b.steps || a.i - b.i)[0]?.i ?? null;
}

/** Gebirge im eigenen Gebiet, in dem dieser Pionier eine Bergmine bauen kann, das einträglichste zuerst, dann das nächste. */
export function shaftSites(state: GameState, unit: Unit): { tile: number; cities: City[]; rounds: number }[] {
  const taken = new Set(state.units.flatMap((u) => (u.id !== unit.id && u.owner === unit.owner && u.task?.kind === 'shaft' ? [u.task.tile] : [])));
  return state.map.tiles.flatMap((t, tile) => {
    if (t.terrain !== 'mountain' || taken.has(tile) || !possibleWorks(state, unit.owner, tile).includes('shaft')) return [];
    const stand = standFor(state, unit, tile);
    if (stand === null) return [];
    const path = stand === unit.pos ? null : findPath(state, unit, stand);
    return [{ tile, cities: shaftCities(state, tile), rounds: WORKS.shaft.turns + (path ? roundsUntil(unit, path.at(-1)!) - 1 : 0) }];
  }).sort((a, b) => b.cities.length - a.cities.length || a.rounds - b.rounds || a.tile - b.tile);
}

/** Grund, warum der Pionier dort keine Bergmine bauen kann, oder `null`. */
export function shaftObstacle(state: GameState, unit: Unit, tile: number): string | null {
  if (unit.type !== 'pioneer') return 'Das können nur Pioniere.';
  const t = state.map.tiles[tile];
  if (t?.terrain !== 'mountain') return 'Bergminen gibt es nur im Gebirge.';
  if (isShaft(t)) return 'Hier ist schon eine Bergmine.';
  const { tech } = WORKS.shaft;
  if (!state.players[unit.owner]!.techs.includes(tech)) return `Dafür fehlt noch „${TECHS[tech].name}“.`;
  if (!possibleWorks(state, unit.owner, tile).includes('shaft')) return 'Das geht nur in deinem Gebiet.';
  if (state.units.some((u) => u.id !== unit.id && u.owner === unit.owner && u.task?.kind === 'shaft' && u.task.tile === tile)) return 'Dort baut schon ein anderer Pionier.';
  return standFor(state, unit, tile) === null ? 'Dorthin führt kein Weg.' : null;
}

/** Pionier: neben das Gebirge gehen und die Bergmine bauen. */
function digShaft(state: GameState, unit: Unit, tile: number, events: GameEvent[]): void {
  if (unit.work) return;
  if (!possibleWorks(state, unit.owner, tile).includes('shaft')) {
    delete unit.task;
    // Fertig oder das Gebiet gehört inzwischen einem anderen.
    if (!isShaft(state.map.tiles[tile]!)) events.push({ type: 'orderBlocked', unitId: unit.id, owner: unit.owner, reason: 'terrain' });
    return;
  }
  if (flee(state, unit, events)) return;
  const stand = standFor(state, unit, tile);
  if (stand === null) {
    delete unit.task;
    events.push({ type: 'orderBlocked', unitId: unit.id, owner: unit.owner, reason: 'terrain' });
    return;
  }
  if (stand !== unit.pos && unit.moves > 0) {
    unit.goto = stand;
    march(state, unit, events);
    unit.goto = null;
  }
  if (unit.pos === stand) startWork(unit, 'shaft', tile);
}

/** Pionier: zum nächsten offenen Feld der Straße gehen und dort bauen. */
function pave(state: GameState, unit: Unit, events: GameEvent[]): void {
  if ((!unit.auto && !unit.task) || unit.work) return;
  if (flee(state, unit, events)) return;
  const link = unit.auto ? nextRoad(state, unit.owner) : null;
  const road = unit.task?.kind === 'road' ? unit.task : link;
  if (!road) {
    unit.auto = false;
    events.push({ type: 'roadsDone', unitId: unit.id, owner: unit.owner });
    returnAshore(state, unit, events);
    return;
  }
  const sites = openSites(state, unit, road);
  if (sites && !sites.length) {
    delete unit.task;
    events.push({ type: 'roadDone', unitId: unit.id, owner: unit.owner, tile: road.to, way: road.way ?? 'road' });
    returnAshore(state, unit, events);
    return;
  }
  // Wo schon jemand an der Straße baut, wird kein Zweiter gebraucht.
  const busy = new Set(state.units.filter((u) => u.id !== unit.id && u.owner === unit.owner && u.work && (isWay(u.work.kind) || u.work.kind === 'tunnel')).map((u) => u.work!.tile ?? u.pos));
  let stand: number | null = null;
  const site = sites?.find((i) => !busy.has(i) && (stand = standFor(state, unit, i)) !== null);
  if (site === undefined || stand === null) {
    // Automatische Pioniere warten, bis das Feld frei ist, andere fragen nach.
    if (unit.auto || sites?.every((i) => busy.has(i))) {
      // Gewartet wird an Land.
      returnAshore(state, unit, events);
      unit.goto = null;
      return;
    }
    delete unit.task;
    events.push({ type: 'orderBlocked', unitId: unit.id, owner: unit.owner, reason: 'terrain' });
    return;
  }
  if (stand !== unit.pos && unit.moves > 0) {
    unit.goto = stand;
    march(state, unit, events);
    unit.goto = null;
  }
  // Der letzte Schritt darf alle Bewegungspunkte kosten, sonst stünde er im Wald jede zweite Runde still.
  if (unit.pos !== stand) return;
  if (stand !== site) {
    startWork(unit, 'tunnel', site);
    return;
  }
  // Neue Strecken entstehen gleich als Eisenbahn, sobald das ebenso schnell geht.
  const way = road.way ?? 'road';
  startWork(unit, way === 'road' && possibleWorks(state, unit.owner, site).includes('rail') ? 'rail' : way);
}
