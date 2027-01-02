import { isGoal } from '../data/buildings';
import { TECHS } from '../data/techs';
import type { TechId } from '../data/techs';
import { isAlive, makePeace, power, wantsPeace } from './diplomacy';
import type { GameEvent } from './events';
import { canResearch, learnTech } from './research';
import { allied, atWar, isHuman, mayPass, relation, score } from './state';
import type { Deal, GameState, Offer, Relation } from './state';
import { tradesWith } from './trade';

export const PASS_ROUNDS = 20;
export const ALLY_ROUNDS = 30;
/** So lange schont man sich nach einer Kündigung, damit niemand aus dem Hinterhalt angreift. */
export const NOTICE = 5;
/** Abstand zwischen zwei Technologiegeschäften mit demselben Volk. */
const TECH_PAUSE = 10;
/** So lange verzeiht ein Volk einen Tribut nicht und zahlt auch nicht noch einmal. */
const GRUDGE = 20;
const TRIBUTE_PEACE = 10;
const PASS_PRICE = 25;
/** In den letzten Runden eines Vertrags lässt er sich erneuern. */
const RENEWAL = 5;

/** Verbündeter eines Volkes, jedes hat höchstens einen. */
export const allyOf = (state: GameState, player: number): number | null => {
  const k = state.players.findIndex((_, p) => p !== player && allied(state, player, p) && isAlive(state, p));
  return k < 0 ? null : k;
};

/** Gold je Forschungspunkt. Computervölker zahlen Menschen nur die Hälfte dessen, was sie selbst verlangen. */
const rate = (state: GameState, seller: number, buyer: number): number =>
  isHuman(state, seller) && !isHuman(state, buyer) ? 1 : allied(state, seller, buyer) ? 1.5 : 2;

const worth = (state: GameState, seller: number, buyer: number, tech?: TechId): number =>
  (tech ? Math.round(rate(state, seller, buyer) * TECHS[tech].cost) : 0);

/** Technologien, die `to` beherrscht und `by` als Nächstes lernen könnte. */
export const teachable = (state: GameState, to: number, by: number): TechId[] =>
  state.players[to]!.techs.filter((t) => canResearch(state, by, t));

const buildsGoal = (state: GameState, p: number): boolean => state.cities.some((c) => c.owner === p && isGoal(c.build));

/** Was ein Vertrag kostet. Ein negativer Preis bedeutet, dass `by` Gold bekommt. */
function priceOf(state: GameState, by: number, to: number, deal: Deal): number {
  if (deal.kind === 'tech') return worth(state, to, by, deal.want) - worth(state, by, to, deal.give);
  if (deal.kind === 'pass') return isHuman(state, to) || !isHuman(state, by) || state.routes.some(tradesWith(state, by, to)) || allied(state, by, to) ? 0 : PASS_PRICE;
  if (deal.kind === 'tribute') return -Math.round(Math.min(state.players[to]!.gold / 2, 15 + state.turn / 3));
  if (deal.kind === 'ransom') {
    if (wantsPeace(state, to, by)) return 0;
    const ratio = power(state, to) / Math.max(1, power(state, by));
    return Math.round((20 + state.turn / 2) * Math.min(3, Math.max(0.5, ratio)));
  }
  return 0;
}

/** Hindernis, das für beide Seiten gilt, egal wer zustimmen muss. */
function barrier(state: GameState, by: number, to: number, deal: Deal, r: Relation): string | null {
  if (deal.kind === 'ransom') return !r.war ? 'Es herrscht kein Krieg.' : isHuman(state, to) ? 'Ein Mitspieler entscheidet selbst über Frieden.' : null;
  if (r.war) return 'Ihr führt Krieg.';
  if (deal.kind === 'pass') return mayPass(state, by, to) && !((r.pass ?? 0) - state.turn <= RENEWAL && !allied(state, by, to)) ? 'Das gilt schon.' : null;
  if (deal.kind === 'ally') {
    if (allied(state, by, to)) return r.ally! - state.turn > RENEWAL ? `Das Bündnis gilt bis Runde ${r.ally}.` : null;
    if (allyOf(state, by) !== null) return 'Du hast schon einen Verbündeten.';
    if (allyOf(state, to) !== null) return 'Sie haben schon einen Verbündeten.';
    return state.players.some((_, p) => p !== by && p !== to && isAlive(state, p)) ? null : 'Es gibt kein drittes Volk, gegen das ihr zusammenhalten könntet.';
  }
  if (deal.kind === 'tech') {
    if (!deal.want && !deal.give) return 'Wähle eine Technologie.';
    if (deal.want && !teachable(state, to, by).includes(deal.want)) return 'Diese Technologie kannst du noch nicht lernen.';
    if (deal.give && !teachable(state, by, to).includes(deal.give)) return 'Damit können sie noch nichts anfangen.';
    const again = (r.dealt ?? -Infinity) + TECH_PAUSE;
    return state.turn < again ? `Das nächste Geschäft ist ab Runde ${again} möglich.` : null;
  }
  if (allied(state, by, to)) return 'Von Verbündeten verlangt man keinen Tribut.';
  return isHuman(state, to) && isHuman(state, by) ? 'Das geht nur bei Computervölkern.' : null;
}

/** Warum ein Computervolk `to` nicht einwilligt, oder `null`. */
export function reluctance(state: GameState, by: number, to: number, deal: Deal): string | null {
  const r = relation(state, by, to)!;
  const ratio = power(state, by) / Math.max(1, power(state, to));
  const angry = state.turn < (r.grudge ?? 0);
  if (deal.kind === 'tribute') {
    if (angry) return 'Sie haben erst vor Kurzem gezahlt.';
    if (ratio < 2) return 'Sie fürchten dein Heer nicht.';
    return state.players[to]!.gold < 20 ? 'Bei ihnen ist nichts zu holen.' : null;
  }
  if (deal.kind === 'ransom') return buildsGoal(state, by) ? 'Sie wollen deinen Sieg verhindern.' : state.turn - r.since < 3 ? 'Der Krieg hat gerade erst begonnen.' : null;
  if (angry) return 'Sie tragen dir den Tribut noch nach.';
  if (deal.kind === 'pass') return null;
  if (buildsGoal(state, by)) return 'Sie wollen deinen Sieg verhindern.';
  if (deal.kind === 'tech') return deal.want && !allied(state, by, to) && score(state, by).total > 1.25 * score(state, to).total ? 'Du bist ihnen schon zu weit voraus.' : null;
  if (state.turn - r.since < 10) return 'Der Frieden muss erst zehn Runden halten.';
  if (ratio < 0.5) return 'Dein Heer ist ihnen zu schwach.';
  const foe = state.players.some((_, p) => atWar(state, by, p) && atWar(state, to, p));
  return foe || mayPass(state, by, to) || state.routes.some(tradesWith(state, by, to)) ? null : 'Erst Handel, Durchzug oder ein gemeinsamer Feind schafft Vertrauen.';
}

/** Preis und mögliches Hindernis, bevor man etwas vorschlägt. */
export function dealTerms(state: GameState, by: number, to: number, deal: Deal): { price: number; obstacle: string | null } {
  const r = relation(state, by, to);
  if (!r?.met) return { price: 0, obstacle: 'Ihr kennt euch noch nicht.' };
  const price = priceOf(state, by, to, deal);
  const obstacle = barrier(state, by, to, deal, r) ?? (isHuman(state, to) ? null : reluctance(state, by, to, deal)) ?? funds(state, by, to, price);
  return { price, obstacle };
}

const funds = (state: GameState, by: number, to: number, price: number): string | null =>
  (price > state.players[by]!.gold ? 'Dafür reicht dein Gold nicht.' : -price > state.players[to]!.gold ? 'So viel Gold haben sie nicht.' : null);

/** Ein Computervolk antwortet sofort, ein Mensch bekommt ein Angebot. */
export function propose(state: GameState, by: number, to: number, deal: Deal, events: GameEvent[]): string | null {
  const { price, obstacle } = dealTerms(state, by, to, deal);
  if (obstacle) return obstacle;
  if (!isHuman(state, to)) {
    enact(state, by, to, deal, price, events);
    return null;
  }
  state.offers = state.offers.filter((o) => !(o.deal && o.by === by && o.to === to));
  state.offers.push({ by, to, turn: state.turn, deal, price });
  if (!isHuman(state, by)) relation(state, by, to)![deal.kind === 'tribute' ? 'demand' : 'asked'] = state.turn;
  return null;
}

export const dealOffer = (state: GameState, by: number, to: number): Offer | undefined => state.offers.find((o) => o.deal && o.by === by && o.to === to);

export function answer(state: GameState, player: number, by: number, accept: boolean, events: GameEvent[]): string | null {
  const offer = dealOffer(state, by, player);
  if (!offer) return 'Dieses Angebot gilt nicht mehr.';
  if (accept) {
    const price = offer.price ?? 0;
    const obstacle = barrier(state, by, player, offer.deal!, relation(state, by, player)!)
      ?? (-price > state.players[player]!.gold ? 'Dafür reicht dein Gold nicht.' : price > state.players[by]!.gold ? 'So viel Gold haben sie nicht mehr.' : null);
    if (obstacle) return obstacle;
    enact(state, by, player, offer.deal!, price, events);
  }
  state.offers = state.offers.filter((o) => o !== offer);
  return null;
}

function enact(state: GameState, by: number, to: number, deal: Deal, price: number, events: GameEvent[]): void {
  const r = relation(state, by, to)!;
  state.players[by]!.gold -= price;
  state.players[to]!.gold += price;
  events.push({ type: 'dealMade', by, to, deal, price });
  if (deal.kind === 'pass') r.pass = state.turn + PASS_ROUNDS;
  else if (deal.kind === 'ally') r.ally = state.turn + ALLY_ROUNDS;
  else if (deal.kind === 'tribute') {
    r.grudge = state.turn + GRUDGE;
    r.truce = Math.max(r.truce, state.turn + TRIBUTE_PEACE);
  } else if (deal.kind === 'ransom') makePeace(state, by, to, events);
  else {
    r.dealt = state.turn;
    if (deal.want) learnTech(state, by, deal.want, events);
    if (deal.give) learnTech(state, to, deal.give, events);
  }
}

/** Kündigt Bündnis und Durchzug. Danach bleibt kurz Zeit, die Truppen zurückzuziehen. */
export function endPact(state: GameState, by: number, other: number, events: GameEvent[]): string | null {
  const r = relation(state, by, other);
  if (!r || !mayPass(state, by, other)) return 'Mit diesem Volk gibt es keinen Vertrag.';
  events.push({ type: 'pactEnded', a: r.a, b: r.b, by, kind: allied(state, by, other) ? 'ally' : 'pass' });
  delete r.ally;
  delete r.pass;
  r.truce = Math.max(r.truce, state.turn + NOTICE);
  return null;
}

/** Abgelaufene Verträge enden zu Beginn der Runde. */
export function expirePacts(state: GameState, events: GameEvent[]): void {
  for (const r of state.relations) {
    for (const kind of ['ally', 'pass'] as const) {
      if (r[kind] === undefined || state.turn < r[kind]!) continue;
      delete r[kind];
      if (kind === 'ally' || !mayPass(state, r.a, r.b)) events.push({ type: 'pactEnded', a: r.a, b: r.b, by: null, kind });
    }
  }
}
