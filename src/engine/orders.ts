import { isWay } from '../data/improvements';
import type { GameEvent } from './events';
import { neighbors } from './hex';
import { findPath, reachEver, roundsUntil } from './path';
import { nextRoad, openSites } from './roads';
import { needsEscort } from './sea';
import { possibleWorks } from './state';
import type { City, GameState, Unit } from './state';
import { march } from './units';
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

/** Setzt laufende Aufträge fort: automatische Arbeiter, Straßenbau, Erkundung und Weltumrundung. */
export function runOrders(state: GameState, unit: Unit, events: GameEvent[]): void {
  if (unit.task?.kind === 'explore') explore(state, unit, events);
  else if (unit.task?.kind === 'circle') circle(state, unit, events);
  else if (unit.type === 'pioneer') pave(state, unit, events);
  else runWorker(state, unit, events);
}

function explore(state: GameState, unit: Unit, events: GameEvent[]): void {
  while (unit.moves > 0 && unit.task) {
    const target = suggestScouting(state, unit);
    if (target === null) {
      delete unit.task;
      events.push({ type: 'explored', unitId: unit.id, owner: unit.owner });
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

/** Pionier: zum nächsten offenen Feld der Straße gehen und dort bauen. */
function pave(state: GameState, unit: Unit, events: GameEvent[]): void {
  if ((!unit.auto && !unit.task) || unit.work) return;
  if (flee(state, unit, events)) return;
  const link = unit.auto ? nextRoad(state, unit.owner) : null;
  const road = unit.task?.kind === 'road' ? unit.task : link;
  if (!road) {
    unit.auto = false;
    events.push({ type: 'roadsDone', unitId: unit.id, owner: unit.owner });
    return;
  }
  const sites = openSites(state, unit, road);
  if (sites && !sites.length) {
    delete unit.task;
    events.push({ type: 'roadDone', unitId: unit.id, owner: unit.owner, tile: road.to, way: road.way ?? 'road' });
    return;
  }
  // Wo schon jemand an der Straße baut, wird kein Zweiter gebraucht.
  const busy = new Set(state.units.filter((u) => u.id !== unit.id && u.owner === unit.owner && u.work && isWay(u.work.kind)).map((u) => u.pos));
  const site = sites?.find((i) => !busy.has(i) && (i === unit.pos || findPath(state, unit, i)));
  if (site === undefined) {
    // Automatische Pioniere warten, bis das Feld frei ist, andere fragen nach.
    if (unit.auto || sites?.every((i) => busy.has(i))) return;
    delete unit.task;
    events.push({ type: 'orderBlocked', unitId: unit.id, owner: unit.owner, reason: 'terrain' });
    return;
  }
  if (site !== unit.pos && unit.moves > 0) {
    unit.goto = site;
    march(state, unit, events);
    unit.goto = null;
  }
  // Der letzte Schritt darf alle Bewegungspunkte kosten, sonst stünde er im Wald jede zweite Runde still.
  if (unit.pos !== site) return;
  // Neue Strecken entstehen gleich als Eisenbahn, sobald das ebenso schnell geht.
  const way = road.way ?? 'road';
  startWork(unit, way === 'road' && possibleWorks(state, unit.owner, site).includes('rail') ? 'rail' : way);
}
