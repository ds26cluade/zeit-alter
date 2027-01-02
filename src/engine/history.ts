import { TECHS } from '../data/techs';
import type { WonderId } from '../data/buildings';
import { isWonder } from '../data/buildings';
import type { GameEvent } from './events';
import { isAlive } from './diplomacy';
import { cityById, score } from './state';
import type { GameState } from './state';

/** Ereignis, das im Rückblick am Ende der Partie erscheint. */
export type Deed = { turn: number; by: number } & (
  | { kind: 'captured'; on: number; city: string; capital?: true }
  | { kind: 'war' | 'eliminated' | 'ally'; on: number }
  | { kind: 'wonder'; item: WonderId; city: string }
  | { kind: 'era'; era: number }
  | { kind: 'goal'; city: string }
  | { kind: 'circled' }
);

/** Verlauf der Partie. Er wird erst am Ende gezeigt, denn er verrät auch, was die anderen Völker tun. */
export interface History {
  /** Runde des ersten Eintrags. Ältere Partien beginnen mittendrin. */
  from: number;
  /** Punkte am Ende jeder Runde, je Volk. */
  points: number[][];
  deeds: Deed[];
}

/** Mehr Ereignisse hebt der Spielstand nicht auf. */
export const DEEDS_MAX = 400;

const historyOf = (state: GameState, turn: number): History =>
  (state.history ??= { from: turn, points: state.players.map(() => []), deeds: [] });

/** Hält die Punkte am Ende der Runde fest. */
export function recordPoints(state: GameState): void {
  const { points } = historyOf(state, state.turn);
  points.forEach((list, p) => list.push(isAlive(state, p) ? score(state, p).total : 0));
}

/** Sucht aus den Ereignissen heraus, was für den Rückblick zählt. */
export function recordDeeds(state: GameState, events: readonly GameEvent[], turn: number): void {
  const add = (deed: Deed) => {
    const { deeds } = historyOf(state, turn);
    if (deeds.length < DEEDS_MAX) deeds.push(deed);
  };
  // Was in derselben Runde gelernt wurde, zählt nicht als früher erreicht.
  const fresh = new Set(events.map((e) => (e.type === 'techDone' ? `${e.player} ${e.tech}` : '')));
  const reached = (player: number, era: number) => state.players[player]!.techs.some((t) => TECHS[t].era >= era && !fresh.has(`${player} ${t}`));
  for (const e of events) {
    if (e.type === 'cityCaptured') {
      const city = cityById(state, e.cityId);
      if (city) add({ turn, by: e.by, kind: 'captured', on: e.from, city: city.name, ...(city.capitalOf === e.from ? { capital: true as const } : {}) });
    } else if (e.type === 'warDeclared') add({ turn, by: e.by, kind: 'war', on: e.on });
    else if (e.type === 'dealMade' && e.deal.kind === 'ally') add({ turn, by: e.by, kind: 'ally', on: e.to });
    else if (e.type === 'eliminated') {
      const by = events.filter((x) => x.type === 'cityCaptured' && x.from === e.player).at(-1);
      if (by?.type === 'cityCaptured') add({ turn, by: by.by, kind: 'eliminated', on: e.player });
    } else if (e.type === 'worldCircled') add({ turn, by: e.owner, kind: 'circled' });
    else if (e.type === 'built' && isWonder(e.item)) {
      const city = cityById(state, e.cityId);
      if (city) add({ turn, by: city.owner, kind: 'wonder', item: e.item, city: city.name });
    } else if (e.type === 'goalStarted') {
      if (!state.history?.deeds.some((d) => d.kind === 'goal' && d.by === e.player)) add({ turn, by: e.player, kind: 'goal', city: cityById(state, e.cityId)?.name ?? '' });
    } else if (e.type === 'techDone') {
      const { era } = TECHS[e.tech];
      // Nur das erste Volk, das ein neues Zeitalter erreicht, und nur mit dem ersten Schritt.
      if (era > 0 && !state.history?.deeds.some((d) => d.kind === 'era' && d.era === era) && !state.players.some((_, k) => reached(k, era))) add({ turn, by: e.player, kind: 'era', era });
    }
  }
  // Endet die Partie mitten in der Runde, gehört ihr letzter Stand noch dazu.
  const { history } = state;
  if (state.outcome && history && history.points[0]!.length <= state.turn - history.from) recordPoints(state);
}

export interface Lead {
  player: number;
  from: number;
  to: number;
}

/** Wer wann vorn lag. Kurze Wechsel von weniger als `min` Runden zählen zum Abschnitt davor. */
export function leads({ from, points }: History, min = 5): Lead[] {
  const out: Lead[] = [];
  const length = points[0]?.length ?? 0;
  for (let i = 0; i < length; i++) {
    const last = out.at(-1);
    const top = Math.max(...points.map((l) => l[i]!));
    // Bei Gleichstand bleibt vorn, wer es schon war.
    const player = last && points[last.player]![i] === top ? last.player : points.findIndex((l) => l[i] === top);
    if (last?.player === player) last.to = from + i;
    else out.push({ player, from: from + i, to: from + i });
  }
  const merged: Lead[] = [];
  for (const l of out) {
    const last = merged.at(-1);
    if (last && (last.player === l.player || l.to - l.from + 1 < min)) last.to = l.to;
    else merged.push({ ...l });
  }
  // Ganz am Anfang wechselt es oft, dafür gibt es keinen Abschnitt davor.
  const [first, second] = merged;
  if (second && first!.to - first!.from + 1 < min) merged.splice(0, 2, { ...second, from: first!.from });
  return merged;
}

const WEIGHT: Record<Deed['kind'], number> = { eliminated: 9, circled: 7, goal: 6, wonder: 5, era: 5, captured: 4, war: 4, ally: 3 };

/** Die wichtigsten Ereignisse in ihrer Reihenfolge, solche mit eigener Beteiligung bevorzugt. */
export function highlights({ deeds }: History, me: number, count: number): Deed[] {
  const weight = (d: Deed) => WEIGHT[d.kind] + (d.kind === 'captured' && d.capital ? 4 : 0) + (d.by === me || ('on' in d && d.on === me) ? 2 : 0);
  return deeds.map((d, k) => ({ d, k })).sort((a, b) => weight(b.d) - weight(a.d) || a.k - b.k).slice(0, count)
    .sort((a, b) => a.k - b.k).map(({ d }) => d);
}
