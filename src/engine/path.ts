import { UNITS } from '../data/units';
import { neighbors } from './hex';
import { boardingTiles, cargoOf, crossesShore, fullMoves, isShip, isWater, needsEscort } from './sea';
import { STEP_PARTS, atWar, mayPass, roomFor, roundMoves, slotOf, stepCost, tileOwner } from './state';
import type { GameState, Unit } from './state';
import { visibleTiles } from './visibility';

/**
 * Bewegungskosten aus Sicht des Spielers. Unbekannte Felder gelten als eben,
 * damit die Wegsuche nichts über verdecktes Gelände verrät. Mit `escorted = false` bleibt die
 * Geleitpflicht außer Acht, um Wege zu planen, für die erst noch ein Schiff kommen muss.
 */
export function knownCosts(state: GameState, unit: Unit, onlyKnown = false, escorted = true): (from: number, to: number) => number | null {
  const { explored } = state.players[unit.owner]!;
  const visible = visibleTiles(state, unit.owner);
  const blocked = new Set<number>();
  // Ein Schiff braucht auch für seine Ladung Platz.
  const coming = { civil: 0, fighter: 0, ship: 0 };
  for (const u of [unit, ...cargoOf(state, unit)]) coming[slotOf(u.type) ?? 'fighter']++;
  const taken = { civil: new Map<number, number>(), fighter: new Map<number, number>(), ship: new Map<number, number>() };
  for (const o of state.units) {
    if (o.owner !== unit.owner) {
      if (visible.has(o.pos)) blocked.add(o.pos);
      continue;
    }
    const slot = slotOf(o.type);
    if (!slot || !coming[slot] || o.pos === unit.pos) continue;
    const n = (taken[slot].get(o.pos) ?? 0) + 1;
    taken[slot].set(o.pos, n);
    if (n + coming[slot] > 1 && n + coming[slot] > roomFor(state, o.pos, slot)) blocked.add(o.pos);
  }
  // Fremdes Gebiet ist im Frieden gesperrt. Wer schon darin steht, darf hinauslaufen.
  const here = tileOwner(state, unit.pos);
  const closed = new Set<number>();
  for (const c of state.cities) {
    if (c.owner === unit.owner) continue;
    blocked.add(c.pos);
    if (c.owner !== here && !atWar(state, unit.owner, c.owner) && !mayPass(state, unit.owner, c.owner)) closed.add(c.id);
  }
  const boarding = escorted && needsEscort(unit.type) ? boardingTiles(state, unit.owner) : null;
  const { tiles } = state.map;
  return (from, to) => {
    if (!explored[to]) return onlyKnown ? null : 1;
    if (blocked.has(to)) return null;
    if (boarding && isWater(tiles[to]!) && !boarding.has(to) && !(explored[from] && isWater(tiles[from]!))) return null;
    const { city } = state.map.tiles[to]!;
    return city !== undefined && closed.has(city) ? null : stepCost(state, unit, from, to);
  };
}

const parts = (moves: number): number => Math.round(STEP_PARTS * moves);

/** Ufer zwischen zwei Feldern, soweit beide bekannt sind. */
const knownShore = (state: GameState, unit: Unit, from: number, to: number): boolean => {
  const { explored } = state.players[unit.owner]!;
  return !!explored[from] && !!explored[to] && crossesShore(state.map, unit.type, from, to);
};

/** Zeitverlust durch Ein- oder Ausschiffen für die Planung weiter Wege, in Zwölfteln eines Bewegungspunkts. */
const SHORE_DELAY = 2 * STEP_PARTS;

/** Günstigste Wege ab der Einheit, gerechnet in Zwölfteln eines Bewegungspunkts. Endet, sobald `target` erreicht ist. */
function search(state: GameState, unit: Unit, target: number, limit: number, cost = knownCosts(state, unit)) {
  const { map } = state;
  // Feste Felder statt Hashtabellen: Die Computervölker suchen in jeder Runde viele Hundert Wege.
  const dist = new Int32Array(map.tiles.length).fill(-1);
  const prev = new Int32Array(map.tiles.length).fill(-1);
  dist[unit.pos] = 0;
  // Alle Kosten sind kleine ganze Zahlen, daher genügt eine Warteschlange je Entfernung.
  const buckets: number[][] = [[unit.pos]];
  for (let d = 0; d < buckets.length && d <= limit; d++) {
    for (const i of buckets[d] ?? []) {
      if (dist[i] !== d) continue;
      if (i === target) return { dist, prev };
      for (const n of neighbors(map, i)) {
        const c = cost(i, n);
        if (c === null) continue;
        let nd = d + parts(c);
        // Innerhalb einer Runde ist nach dem Ein- oder Ausschiffen Schluss.
        if (knownShore(state, unit, i, n)) nd = limit === Infinity ? nd + SHORE_DELAY : Math.max(nd, limit + 1);
        if (dist[n]! >= 0 && nd >= dist[n]!) continue;
        dist[n] = nd;
        prev[n] = i;
        (buckets[nd] ??= []).push(n);
      }
    }
  }
  return { dist, prev };
}

/** Erreichte Felder mit ihren Wegkosten. */
function reached(dist: Int32Array): Map<number, number> {
  const out = new Map<number, number>();
  dist.forEach((d, i) => {
    if (d >= 0) out.set(i, d);
  });
  return out;
}

export interface PathStep {
  tile: number;
  /** Runde, in der das Feld erreicht wird: 0 = diese Runde. */
  turn: number;
}

/** Anzahl der Runden bis zu einem Wegfeld. Die laufende zählt nur mit, wenn die Einheit noch ziehen kann. */
export function roundsUntil(unit: Unit, step: PathStep): number {
  return step.turn + (unit.moves > 0 ? 1 : 0);
}

/**
 * Bekannter Weg mit der frühesten Ankunft, ohne das Startfeld, oder `null`, wenn es keinen gibt. Gerechnet wird in Runden
 * und übrigen Bewegungspunkten: Was am Rundenende verfällt, zählt mit, deshalb lohnt sich auch ein Umweg über eine Straße.
 * Unter gleich schnellen Wegen gewinnt der mit den geringsten Kosten.
 */
export function findPath(state: GameState, unit: Unit, target: number, escorted = true): PathStep[] | null {
  if (target === unit.pos) return null;
  const { map } = state;
  const { explored } = state.players[unit.owner]!;
  const cost = knownCosts(state, unit, false, escorted);
  const size = map.tiles.length;
  const prev = new Int32Array(size).fill(-1);
  // Zeitpunkt der Ankunft: volle Runden mal ROUND, dazu der verbrauchte Teil der Runde in Zwölfteln eines Punkts.
  const time = new Int32Array(size).fill(-1);
  const spent = new Int32Array(size);
  const start = ROUND - parts(unit.moves);
  time[unit.pos] = start;
  const buckets: number[][] = [];
  buckets[start] = [unit.pos];
  for (let now = start; now < buckets.length && time[target]! !== now; now++) {
    for (const i of buckets[now] ?? []) {
      if (time[i] !== now) continue;
      let round = now;
      let left = (ROUND - (now % ROUND)) % ROUND;
      if (left === 0) left = parts(explored[i] || isShip(unit.type) ? fullMoves(state, unit, i) : UNITS[unit.type].moves);
      else round = now - (now % ROUND);
      for (const n of neighbors(map, i)) {
        const c = cost(i, n);
        if (c === null) continue;
        const at = round + ROUND - (knownShore(state, unit, i, n) ? 0 : Math.max(0, left - parts(c)));
        const sum = spent[i]! + parts(c);
        if (time[n]! >= 0 && (at > time[n]! || (at === time[n]! && sum >= spent[n]!))) continue;
        if (at !== time[n]) (buckets[at] ??= []).push(n);
        time[n] = at;
        spent[n] = sum;
        prev[n] = i;
      }
    }
  }
  if (time[target]! < 0) return null;
  const path: PathStep[] = [];
  for (let i = target; i !== unit.pos; i = prev[i]!) path.push({ tile: i, turn: Math.ceil(time[i]! / ROUND) - 1 });
  return path.reverse();
}

/** Rechengröße für eine Runde, größer als die Bewegung jeder Einheit in Zwölfteln. */
const ROUND = 128;

/** Felder, die in dieser Runde nach aktuellem Wissen erreichbar sind. Ein Restpunkt genügt für jedes Feld. */
export function reachableTiles(state: GameState, unit: Unit): Set<number> {
  const out = new Set(movesLeftAt(state, unit).keys());
  out.delete(unit.pos);
  return out;
}

/** Alles, was die Einheit irgendwann erreicht, mit den Wegkosten in Zwölfteln eines Punkts. Wahlweise nur über bekanntes Gelände. */
export function reachEver(state: GameState, unit: Unit, onlyKnown: boolean, escorted = true): Map<number, number> {
  return reached(search(state, unit, -1, Infinity, knownCosts(state, unit, onlyKnown, escorted)).dist);
}

/** Erreichbare Felder samt dort übriger Bewegungspunkte, einschließlich des eigenen Feldes. */
export function movesLeftAt(state: GameState, unit: Unit): Map<number, number> {
  if (unit.moves <= 0) return new Map([[unit.pos, 0]]);
  const { dist } = search(state, unit, -1, parts(unit.moves) - 1);
  return new Map([...reached(dist)].map(([i, d]) => [i, Math.max(0, roundMoves(unit.moves - d / STEP_PARTS))]));
}
