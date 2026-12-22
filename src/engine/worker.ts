import { CLEAR_PRODUCTION, WORKS } from '../data/improvements';
import type { WorkId } from '../data/improvements';
import { assignCitizens } from './city';
import type { GameEvent } from './events';
import { distance } from './hex';
import { findPath } from './path';
import { cityById, possibleWorks } from './state';
import type { GameState, Unit } from './state';
import { march } from './units';

export function startWork(unit: Unit, kind: WorkId): void {
  unit.work = { kind, left: WORKS[kind].turns };
  unit.goto = null;
  unit.resting = false;
}

/** Eine Runde Arbeit. */
export function advanceWork(state: GameState, unit: Unit, events: GameEvent[]): void {
  if (!unit.work || --unit.work.left > 0) return;
  const { kind } = unit.work;
  unit.work = null;
  // Das Gebiet kann sich inzwischen geändert haben.
  if (!possibleWorks(state, unit.owner, unit.pos).includes(kind)) return;
  const tile = state.map.tiles[unit.pos]!;
  if (kind === 'road') tile.road = true;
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
  const jobs: { tile: number; kind: WorkId; value: number }[] = [];
  state.map.tiles.forEach((t, i) => {
    if (busy.has(i) || !cities.some((c) => c.id === t.city)) return;
    const kind = possibleWorks(state, unit.owner, i).find((k) => k !== 'road' && k !== 'clear');
    if (!kind) return;
    const value = (worked.has(i) ? 8 : 0) + (t.resource ? 3 : 0) - 1.5 * distance(state.map, unit.pos, i);
    jobs.push({ tile: i, kind, value });
  });
  jobs.sort((a, b) => b.value - a.value || a.tile - b.tile);
  return jobs.find((j) => j.tile === unit.pos || findPath(state, unit, j.tile)) ?? null;
}

/** Automatischer Arbeiter: Auftrag suchen, hingehen, anfangen. */
export function runAuto(state: GameState, unit: Unit, events: GameEvent[]): void {
  if (!unit.auto || unit.work || unit.moves <= 0) return;
  const job = chooseJob(state, unit);
  if (!job) return;
  if (job.tile !== unit.pos) {
    unit.goto = job.tile;
    march(state, unit, events);
  }
  if (unit.pos === job.tile && unit.moves > 0) startWork(unit, job.kind);
}
