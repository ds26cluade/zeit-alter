import type { GameEvent } from '../engine/events';
import { atWar } from '../engine/state';
import type { GameState } from '../engine/state';

/** Kopie, an der die Ereignisse einer Runde nacheinander gezeigt werden. Die Karte selbst wird geteilt. */
export function stageOf(state: GameState, player: number): GameState {
  return {
    ...state,
    units: state.units.map((u) => ({ ...u })),
    cities: state.cities.map((c) => ({ ...c })),
    players: state.players.map((p, k) => (k === player ? { ...p, explored: [...p.explored] } : p)),
  };
}

/** Überträgt ein Ereignis auf die Anzeige. */
export function applyEvent(stage: GameState, player: number, e: GameEvent): void {
  const unit = (id?: number) => stage.units.find((u) => u.id === id);
  const city = (id?: number) => stage.cities.find((c) => c.id === id);
  if (e.type === 'step') {
    const u = unit(e.unitId);
    if (u) u.pos = e.to;
    for (const id of e.cargo ?? []) Object.assign(unit(id) ?? {}, { pos: e.to });
    if (e.owner === player) for (const i of e.revealed) stage.players[player]!.explored[i] = 1;
  } else if (e.type === 'combat') {
    for (const side of [e.attacker, e.defender]) {
      const x = unit(side.unit) ?? city(side.city);
      if (x) x.hp = side.hp;
    }
  } else if (e.type === 'unitLost') {
    stage.units = stage.units.filter((u) => u.id !== e.unitId);
  } else if (e.type === 'unitCaptured') {
    Object.assign(unit(e.unitId) ?? {}, { owner: e.by, type: 'worker', moves: 0 });
  } else if (e.type === 'cityCaptured') {
    Object.assign(city(e.cityId) ?? {}, { owner: e.by, build: null });
  }
}

/**
 * Lohnt es sich, das Ereignis zu zeigen? Eigene Züge immer, fremde nur, wenn man sie sieht und
 * mit dem Volk im Krieg liegt. Alles andere geschieht ohne Wartezeit.
 */
export function worthShowing(stage: GameState, player: number, e: GameEvent, visible: Set<number>): boolean {
  if (e.type === 'step') return e.owner === player || (atWar(stage, player, e.owner) && (visible.has(e.from) || visible.has(e.to)));
  return e.type === 'combat' && (visible.has(e.from) || visible.has(e.to));
}
