import { CLEAR_PRODUCTION, WORKS, isWay } from '../data/improvements';
import type { WayId, WorkId } from '../data/improvements';
import { assignCitizens } from './city';
import type { GameEvent } from './events';
import { distance } from './hex';
import { findPath } from './path';
import { cityById, possibleWorks } from './state';
import type { GameState, Unit } from './state';
import { hostilesNear, march } from './units';

/** Runden, die ein Pionier je Feld braucht. Straßen baut er doppelt so schnell wie ein Arbeiter. */
export const pavingTurns = (way: WayId): number => (way === 'road' ? 1 : WORKS[way].turns);
const workTurns = (unit: Unit, kind: WorkId): number => (isWay(kind) && unit.type === 'pioneer' ? pavingTurns(kind) : WORKS[kind].turns);

export function startWork(unit: Unit, kind: WorkId): void {
  unit.work = { kind, left: workTurns(unit, kind) };
  unit.goto = null;
  unit.resting = false;
}

/** Arbeiten, die die Einheit hier beginnen kann. Eisenbahnen und Autobahnen bauen nur Pioniere. Niemand kommt dabei jemandem auf demselben Feld in die Quere. */
export function openWorks(state: GameState, unit: Unit): WorkId[] {
  const others = state.units.filter((u) => u.id !== unit.id && u.pos === unit.pos && u.work).map((u) => u.work!.kind);
  return possibleWorks(state, unit.owner, unit.pos)
    .filter((k) => (k === 'road' || !isWay(k) || unit.type === 'pioneer') && !others.some((o) => o === k || isWay(o) === isWay(k)));
}

/** Eine Runde Arbeit. */
export function advanceWork(state: GameState, unit: Unit, events: GameEvent[]): void {
  if (!unit.work || --unit.work.left > 0) return;
  const { kind } = unit.work;
  unit.work = null;
  // Das Gebiet kann sich inzwischen geändert haben.
  if (!possibleWorks(state, unit.owner, unit.pos).includes(kind)) return;
  const tile = state.map.tiles[unit.pos]!;
  if (isWay(kind)) {
    tile.road = true;
    if (kind !== 'road') tile.way = kind;
  }
  else if (kind === 'clear') {
    delete tile.forest;
    cityById(state, tile.city)!.production += CLEAR_PRODUCTION;
  } else tile.improvement = kind;
  events.push({ type: 'workDone', unitId: unit.id, kind, tile: unit.pos });
}

/** Lohnendster Auftrag im eigenen Gebiet. Bearbeitete und nahe Felder zuerst, Wald bleibt stehen. */
export function chooseJob(state: GameState, unit: Unit): { tile: number; kind: WorkId } | null {
  const busy = new Set(
    state.units.filter((u) => u.id !== unit.id && u.type === 'worker' && u.owner === unit.owner).map((u) => u.goto ?? u.pos),
  );
  const cities = state.cities.filter((c) => c.owner === unit.owner);
  const worked = new Set(cities.flatMap((c) => assignCitizens(state, c).tiles));
  const danger = hostilesNear(state, unit.owner, unit.pos, 12);
  const jobs: { tile: number; kind: WorkId; value: number }[] = [];
  state.map.tiles.forEach((t, i) => {
    if (busy.has(i) || !cities.some((c) => c.id === t.city) || danger.some((u) => distance(state.map, u.pos, i) <= 2)) return;
    const kind = possibleWorks(state, unit.owner, i).find((k) => !isWay(k) && k !== 'clear');
    if (!kind) return;
    const value = (worked.has(i) ? 8 : 0) + (t.resource ? 3 : 0) - 1.5 * distance(state.map, unit.pos, i);
    jobs.push({ tile: i, kind, value });
  });
  jobs.sort((a, b) => b.value - a.value || a.tile - b.tile);
  return jobs.find((j) => j.tile === unit.pos || findPath(state, unit, j.tile)) ?? null;
}

/** Vor Feinden in die nächste Stadt fliehen. Liefert `true`, wenn Gefahr besteht. */
export function flee(state: GameState, unit: Unit, events: GameEvent[]): boolean {
  if (!hostilesNear(state, unit.owner, unit.pos, 2).length) return false;
  unit.work = null;
  const refuge = state.cities
    .filter((c) => c.owner === unit.owner && c.pos !== unit.pos)
    .sort((a, b) => distance(state.map, a.pos, unit.pos) - distance(state.map, b.pos, unit.pos))
    .find((c) => findPath(state, unit, c.pos));
  if (refuge) {
    unit.goto = refuge.pos;
    march(state, unit, events);
    unit.goto = null;
  }
  return true;
}

/** Automatischer Arbeiter: Auftrag suchen, hingehen, anfangen. */
export function runWorker(state: GameState, unit: Unit, events: GameEvent[]): void {
  if (!unit.auto || unit.moves <= 0 || flee(state, unit, events) || unit.work) return;
  const job = chooseJob(state, unit);
  if (!job) return;
  if (job.tile !== unit.pos) {
    unit.goto = job.tile;
    march(state, unit, events);
  }
  if (unit.pos === job.tile && unit.moves > 0) startWork(unit, job.kind);
}
