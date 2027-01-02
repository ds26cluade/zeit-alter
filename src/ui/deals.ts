import { TECHS } from '../data/techs';
import type { TechId } from '../data/techs';
import type { GameEvent } from '../engine/events';
import { ALLY_ROUNDS, PASS_ROUNDS, dealOffer, dealTerms, teachable } from '../engine/pacts';
import { allied, atWar, mayPass, relation } from '../engine/state';
import type { Deal, GameState, Offer } from '../engine/state';
import { show } from './choosers';
import type { Option } from './choosers';
import { peopleOf } from './peoples';

export interface DealActions {
  propose: (deal: Deal) => void;
  answer: (accept: boolean) => void;
  end: () => void;
}

const dative = (people: string): string => people.replace(/([^n])$/, '$1n');
const quoted = (t: TechId): string => `„${TECHS[t].name}“`;
/** Preis aus Sicht dessen, der zahlt (positiv) oder bekommt (negativ). */
const cost = (price: number): string => (price > 0 ? `${price} Gold` : price < 0 ? `+${-price} Gold` : 'umsonst');

/** Was ein anderes Volk anbietet oder verlangt, in einem Satz. */
export function offerText(state: GameState, o: Offer): string {
  const who = `Die ${peopleOf(state, o.by)}`;
  const gold = Math.abs(o.price ?? 0);
  const deal = o.deal!;
  if (deal.kind === 'tribute') return `${who} verlangen ${gold} Gold Tribut. Zahlst du nicht, droht Krieg. Zahlst du, halten sie zehn Runden Frieden.`;
  if (deal.kind === 'ally') return `${who} bieten dir ein Bündnis für ${ALLY_ROUNDS} Runden an. Wird einer von euch angegriffen, steht der andere ihm bei.`;
  if (deal.kind === 'pass') return `${who} möchten ${PASS_ROUNDS} Runden lang freien Durchzug für euch beide.`;
  if (deal.kind === 'ransom') return `${who} bieten ${gold} Gold für Frieden.`;
  if (deal.give && deal.want) return `${who} tauschen ${quoted(deal.give)} gegen ${quoted(deal.want)}${!gold ? '' : (o.price ?? 0) < 0 ? `, und du zahlst ${gold} Gold` : `, und du bekommst ${gold} Gold`}.`;
  return deal.give ? `${who} bieten dir ${quoted(deal.give)} für ${gold} Gold an.` : `${who} möchten ${quoted(deal.want!)} für ${gold} Gold von dir lernen.`;
}

/** Meldung über einen geschlossenen Vertrag, `null`, wenn andere Meldungen genügen. */
export function dealNews(state: GameState, me: number, e: Extract<GameEvent, { type: 'dealMade' }>): string | null {
  const mine = e.by === me || e.to === me;
  const other = dative(peopleOf(state, e.by === me ? e.to : e.by));
  if (!mine) return e.deal.kind === 'ally' ? `Die ${peopleOf(state, e.by)} und die ${peopleOf(state, e.to)} sind jetzt verbündet` : null;
  const paid = e.by === me ? e.price : -e.price;
  const gold = paid > 0 ? `Du zahlst den ${other} ${paid} Gold` : paid < 0 ? `Die ${peopleOf(state, e.by === me ? e.to : e.by)} zahlen dir ${-paid} Gold` : '';
  if (e.deal.kind === 'ally') return `Bündnis mit den ${other} für ${ALLY_ROUNDS} Runden`;
  if (e.deal.kind === 'pass') return `Freier Durchzug bei den ${other} für ${PASS_ROUNDS} Runden${gold ? `. ${gold}` : ''}`;
  return gold || null;
}

/** Alle Verträge, die mit einem Volk möglich sind, mit Preis oder Grund der Ablehnung. */
export function chooseDeal(state: GameState, me: number, other: number, act: DealActions): void {
  const back = () => chooseDeal(state, me, other, act);
  const option = (name: string, detail: string, deal: Deal): Option => {
    const { price, obstacle } = dealTerms(state, me, other, deal);
    return { name, right: cost(price), detail: obstacle ?? detail, disabled: obstacle !== null, pick: () => act.propose(deal) };
  };
  const title = `Verhandeln mit den ${dative(peopleOf(state, other))}`;
  const offer = dealOffer(state, other, me);
  const answers: Option[] = offer ? [
    { name: offer.deal!.kind === 'tribute' ? 'Zahlen' : 'Annehmen', right: cost(-(offer.price ?? 0)), detail: 'Der Vertrag gilt sofort', disabled: -(offer.price ?? 0) > state.players[me]!.gold, pick: () => act.answer(true) },
    { name: 'Ablehnen', right: '', detail: offer.deal!.kind === 'tribute' ? 'Dann droht Krieg' : 'Ohne Folgen', pick: () => act.answer(false) },
  ] : [];
  const asked = dealOffer(state, me, other);
  const note = offer ? offerText(state, offer) : asked ? 'Dein Angebot ist unterwegs. Ein neues ersetzt es.' : 'Ein Vertrag gilt für beide Seiten.';
  if (atWar(state, me, other)) {
    const ransom = option('Frieden erkaufen', 'Der Krieg endet sofort, danach gelten zehn Runden Frieden', { kind: 'ransom' });
    show(title, note, [{ heading: 'Im Krieg', options: [ransom.right === 'umsonst' && !ransom.disabled ? { ...ransom, name: 'Frieden schließen', detail: 'Sie sind auch ohne Gold dazu bereit' } : ransom] }]);
    return;
  }
  const buy = teachable(state, other, me);
  const sell = teachable(state, me, other);
  const wait = buy[0] ? dealTerms(state, me, other, { kind: 'tech', want: buy[0] }).obstacle : null;
  show(title, note, [
    { options: answers },
    { heading: 'Verträge', options: [
      option('Durchzugsrecht', `${PASS_ROUNDS} Runden freier Weg durch beide Gebiete`, { kind: 'pass' }),
      option('Bündnis', `${ALLY_ROUNDS} Runden Durchzug und Beistand bei Angriffen`, { kind: 'ally' }),
      ...(mayPass(state, me, other) ? [{ name: allied(state, me, other) ? 'Bündnis kündigen' : 'Durchzug kündigen', right: '', detail: 'Krieg ist dann frühestens in fünf Runden möglich', pick: act.end }] : []),
    ] },
    { heading: 'Technologien', options: [
      { name: 'Technologie erwerben', right: buy.length ? `${buy.length} möglich` : '', detail: !buy.length ? 'Sie können dir gerade nichts beibringen' : relation(state, me, other)!.dealt !== undefined && wait?.startsWith('Das nächste') ? wait : 'Für Gold oder im Tausch', disabled: !buy.length || !!wait?.startsWith('Das nächste'), pick: () => chooseTech(state, me, other, buy, sell, act, back) },
      ...sell.map((give) => option(`${TECHS[give].name} verkaufen`, 'Du behältst dein Wissen', { kind: 'tech', give })),
    ] },
    { heading: 'Drohen', options: [option('Tribut fordern', 'Danach seid ihr zehn Runden zum Frieden verpflichtet', { kind: 'tribute' })] },
  ]);
}

function chooseTech(state: GameState, me: number, other: number, buy: TechId[], sell: TechId[], act: DealActions, back: () => void): void {
  const pay = (want: TechId): void => {
    const way = (name: string, give?: TechId): Option => {
      const deal: Deal = { kind: 'tech', want, ...(give ? { give } : {}) };
      const { price, obstacle } = dealTerms(state, me, other, deal);
      return { name, right: cost(price), detail: obstacle ?? (give ? 'Beide lernen etwas, der Rest in Gold' : 'Du lernst es sofort'), disabled: obstacle !== null, pick: () => act.propose(deal) };
    };
    show(TECHS[want].name, `Was gibst du den ${dative(peopleOf(state, other))} dafür?`, [
      { options: [way('Nur Gold'), ...[...sell].sort((a, b) => TECHS[b].cost - TECHS[a].cost).map((give) => way(`Gegen ${TECHS[give].name}`, give))] },
      { options: [{ name: 'Zurück', right: '', detail: 'Andere Technologie wählen', pick: () => chooseTech(state, me, other, buy, sell, act, back) }] },
    ]);
  };
  show('Technologie erwerben', `Die ${peopleOf(state, other)} beherrschen das schon, und du hast alle Voraussetzungen.`, [
    { options: buy.map((want): Option => ({ name: TECHS[want].name, right: cost(dealTerms(state, me, other, { kind: 'tech', want }).price), detail: sell.length ? 'Für Gold oder im Tausch' : 'Für Gold', pick: () => pay(want) })) },
    { options: [{ name: 'Zurück', right: '', detail: 'Zu den Verträgen', pick: back }] },
  ]);
}
