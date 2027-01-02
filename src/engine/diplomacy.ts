import { isGoal } from '../data/buildings';
import { UNITS } from '../data/units';
import type { GameEvent } from './events';
import { allied, mayPass, relation } from './state';
import type { GameState } from './state';
import { closeRoutes, tradesWith } from './trade';
import { visibleTiles } from './visibility';

const TRUCE = 10;
/** So lange dauert ein Krieg mindestens, bevor der Computer über Frieden redet. */
const MIN_WAR = 6;

export const isAlive = (state: GameState, player: number): boolean =>
  state.cities.some((c) => c.owner === player) || state.units.some((u) => u.owner === player && u.type === 'settler');

/** Völker lernen sich kennen, sobald eines eine Einheit oder Stadt des anderen sieht. */
export function updateContacts(state: GameState, events: GameEvent[]): void {
  if (state.relations.every((r) => r.met)) return;
  state.players.forEach((_, p) => {
    const open = state.relations.filter((r) => !r.met && (r.a === p || r.b === p));
    if (!open.length) return;
    const visible = visibleTiles(state, p);
    for (const r of open) {
      const other = r.a === p ? r.b : r.a;
      if (![...state.units, ...state.cities].some((x) => x.owner === other && visible.has(x.pos))) continue;
      r.met = true;
      events.push({ type: 'met', a: r.a, b: r.b });
    }
  });
}

/** Militärische Stärke als grobe Summe über alle Einheiten. */
export function power(state: GameState, player: number): number {
  let sum = 0;
  for (const u of state.units) {
    const def = UNITS[u.type];
    if (u.owner === player && !def.civil) sum += (Math.max(def.strength, def.ranged ?? 0) ** 1.5 * u.hp) / 1000;
  }
  return sum;
}

export function warObstacle(state: GameState, by: number, on: number): string | null {
  const r = relation(state, by, on);
  if (!r?.met) return 'Ihr kennt euch noch nicht.';
  if (r.war) return 'Es herrscht schon Krieg.';
  if (allied(state, by, on)) return 'Ihr seid verbündet. Beende zuerst das Bündnis.';
  if (mayPass(state, by, on)) return 'Beende zuerst das Durchzugsrecht.';
  return state.turn < r.truce ? `Der Friedensvertrag gilt bis Runde ${r.truce}.` : null;
}

export function declareWar(state: GameState, by: number, on: number, events: GameEvent[]): void {
  beginWar(state, by, on, events);
  // Wer ein Volk angreift, hat auch dessen Verbündeten gegen sich, es sei denn, ein Vertrag bindet ihn.
  state.players.forEach((_, p) => {
    if (p === by || p === on || !allied(state, on, p) || !isAlive(state, p)) return;
    const r = relation(state, p, by)!;
    if (r.war || mayPass(state, p, by) || state.turn < r.truce) return;
    r.met = true;
    beginWar(state, p, by, events, on);
  });
}

function beginWar(state: GameState, by: number, on: number, events: GameEvent[], ally?: number): void {
  const r = relation(state, by, on)!;
  r.war = true;
  r.since = state.turn;
  dropOffers(state, by, on);
  events.push({ type: 'warDeclared', by, on, ...(ally === undefined ? {} : { ally }) });
  closeRoutes(state, tradesWith(state, by, on), 'war', events);
}

export function makePeace(state: GameState, a: number, b: number, events: GameEvent[]): void {
  const r = relation(state, a, b)!;
  r.war = false;
  r.since = state.turn;
  r.truce = state.turn + TRUCE;
  dropOffers(state, a, b);
  events.push({ type: 'peaceMade', a, b });
}

/** Angebote zwischen den beiden haben sich erledigt. */
function dropOffers(state: GameState, a: number, b: number): void {
  state.offers = state.offers.filter((o) => !((o.by === a && o.to === b) || (o.by === b && o.to === a)));
}

/** Hat `by` dem Volk `to` Frieden angeboten? */
export const hasOffered = (state: GameState, by: number, to: number): boolean => state.offers.some((o) => !o.deal && o.by === by && o.to === to);

/** Ist ein Computervolk kriegsmüde genug für Frieden? */
export function wantsPeace(state: GameState, player: number, enemy: number): boolean {
  const r = relation(state, player, enemy)!;
  const length = state.turn - r.since;
  if (length < MIN_WAR) return false;
  // Wer kurz vor dem Wissenschaftssieg steht, bekommt keine Ruhe.
  if (state.cities.some((c) => c.owner === enemy && isGoal(c.build))) return false;
  const ratio = power(state, player) / Math.max(1, power(state, enemy));
  return ratio < 0.8 || length > 18 + 10 * ratio;
}
