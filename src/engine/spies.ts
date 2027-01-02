import { MISSIONS } from '../data/missions';
import type { MissionId } from '../data/missions';
import { TECHS } from '../data/techs';
import type { TechId } from '../data/techs';
import type { GameEvent } from './events';
import { canResearch, learnTech } from './research';
import { Rng } from './rng';
import { allied, mayPass, cityById, inhabitants, relation } from './state';
import type { City, GameState, Spy } from './state';

/** So lange ist ein Spion in eine andere Stadt unterwegs. */
export const SPY_TRAVEL = 3;
export const AGITATION = 3;
const AGITATION_ROUNDS = 8;
const SABOTAGE_MAX = 50;
/** Jeder Spion zu Hause erschwert fremde Aufträge um so viele Prozentpunkte, höchstens zwei zählen. */
export const GUARD_PERCENT = 15;
const PALACE_PERCENT = 10;
const MIN_CHANCE = 10;
/** Ein Geheimdienst senkt die Chance fremder Aufträge in seiner Stadt um so viele Prozentpunkte. */
export const AGENCY_PERCENT = 40;
/** Anteil der Fehlschläge in Prozent, bei denen der Spion auffliegt. */
export const caughtPercent = (city: City): number => (city.buildings.includes('agency') ? 90 : 50);

export const spiesOf = (state: GameState, player: number): Spy[] => state.spies.filter((s) => s.owner === player);

/** In jedem Zeitalter ab der Klassik darf ein Volk einen Spion mehr haben. */
export const spyLimit = (state: GameState, player: number): number =>
  Math.max(0, ...state.players[player]!.techs.map((t) => TECHS[t].era));

/** Wertvollste Technologie, die das andere Volk kennt und das eigene schon erforschen könnte. */
export function stealable(state: GameState, player: number, from: number): TechId | null {
  const options = state.players[from]!.techs.filter((t) => canResearch(state, player, t));
  return options.sort((a, b) => TECHS[b].cost - TECHS[a].cost)[0] ?? null;
}

/** Grund, warum ein Volk hier nicht spionieren kann, oder `null`. */
export function spyObstacle(state: GameState, player: number, city: City): string | null {
  if (city.owner === player) return 'Das ist deine eigene Stadt.';
  if (!relation(state, player, city.owner)?.met || !state.players[player]!.explored[city.pos]) return 'Diese Stadt kennst du noch nicht.';
  if (allied(state, player, city.owner)) return 'Verbündete spioniert man nicht aus.';
  return null;
}

/** Erfolgschance in Prozent. */
export function missionChance(state: GameState, city: City, mission: MissionId): number {
  if (mission === 'watch') return 100;
  const guards = state.spies.filter((s) => s.owner === city.owner && s.city === null).length;
  return Math.max(MIN_CHANCE, MISSIONS[mission].chance - GUARD_PERCENT * Math.min(2, guards) - (city.buildings.includes('palace') ? PALACE_PERCENT : 0) - (city.buildings.includes('agency') ? AGENCY_PERCENT : 0));
}

export function sendSpy(state: GameState, spy: Spy, city: City, mission: MissionId): string | null {
  const obstacle = spyObstacle(state, spy.owner, city);
  if (obstacle) return obstacle;
  if (mission === 'research' && !stealable(state, spy.owner, city.owner)) return 'Dieses Volk kennt nichts, was dir fehlt.';
  const there = spy.city === city.id;
  if (there && spy.mission === mission) return null;
  spy.mission = mission;
  if (there && !spy.arrived) return null;
  spy.city = city.id;
  spy.arrived = there;
  spy.left = there ? MISSIONS[mission].rounds : SPY_TRAVEL;
  return null;
}

export function callHome(spy: Spy): void {
  Object.assign(spy, { city: null, mission: null, arrived: false, left: 0 } satisfies Partial<Spy>);
}

/** Spione reisen, arbeiten und wiederholen ihren Auftrag, bis er nicht mehr möglich ist oder sie auffliegen. */
export function advanceSpies(state: GameState, events: GameEvent[]): void {
  const rng = new Rng(state.rng);
  for (const spy of [...state.spies]) {
    const city = spy.city === null ? undefined : cityById(state, spy.city);
    if (!city || !spy.mission) continue;
    const { owner } = spy;
    const { rounds } = MISSIONS[spy.mission];
    if (!spy.arrived) {
      if (--spy.left > 0) continue;
      spy.arrived = true;
      spy.left = rounds;
      events.push({ type: 'spyArrived', owner, cityId: city.id });
      continue;
    }
    if (spy.mission === 'watch' || --spy.left > 0) continue;
    spy.left = rounds;
    const tech = spy.mission === 'research' ? stealable(state, owner, city.owner) : null;
    if (spy.mission === 'research' && !tech) {
      spy.mission = 'watch';
      events.push({ type: 'spyIdle', owner, spyId: spy.id, cityId: city.id });
      continue;
    }
    if (rng.next() * 100 >= missionChance(state, city, spy.mission)) {
      const caught = rng.next() * 100 < caughtPercent(city);
      events.push({ type: 'spyFailed', owner, on: city.owner, cityId: city.id, caught });
      if (!caught) continue;
      state.spies = state.spies.filter((s) => s !== spy);
      // Ein enttarnter Spion bricht den Friedensvertrag.
      const r = relation(state, owner, city.owner)!;
      if (mayPass(state, owner, city.owner)) events.push({ type: 'pactEnded', a: r.a, b: r.b, by: city.owner, kind: allied(state, owner, city.owner) ? 'ally' : 'pass' });
      delete r.ally;
      delete r.pass;
      r.truce = Math.min(r.truce, state.turn);
      continue;
    }
    let amount = 0;
    if (spy.mission === 'gold') {
      const victim = state.players[city.owner]!;
      amount = Math.min(Math.floor(victim.gold), 15 + 5 * inhabitants(state, city));
      victim.gold -= amount;
      state.players[owner]!.gold += amount;
    } else if (spy.mission === 'sabotage') {
      amount = Math.min(SABOTAGE_MAX, Math.floor(city.production / 2));
      city.production -= amount;
    } else if (spy.mission === 'unrest') {
      city.agitated = state.turn + AGITATION_ROUNDS;
    }
    events.push({ type: 'spyDone', owner, on: city.owner, cityId: city.id, mission: spy.mission, amount });
    if (tech) learnTech(state, owner, tech, events);
  }
  state.rng = rng.state;
}
