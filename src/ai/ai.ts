import { isGoal } from '../data/buildings';
import { UNITS } from '../data/units';
import { isAir } from '../engine/air';
import { buyPrice } from '../engine/city';
import { attackOptions, cityStrength, maxCityHp, openPromotions } from '../engine/combat';
import type { Forecast } from '../engine/combat';
import type { Command } from '../engine/commands';
import { power, wantsPeace, warObstacle } from '../engine/diplomacy';
import type { GameEvent } from '../engine/events';
import { distance, neighbors, withinRange } from '../engine/hex';
import { findPath, reachEver } from '../engine/path';
import { researchPrice } from '../engine/research';
import { Rng } from '../engine/rng';
import { canSail, cargoOf, isAfloat, isShip, isWater, needsEscort } from '../engine/sea';
import { allied, mayPass, atWar, isHuman, relation } from '../engine/state';
import { allyOf, dealTerms, reluctance, teachable } from '../engine/pacts';
import type { Deal, City, GameState, PromotionId, Unit } from '../engine/state';
import { spiesOf } from '../engine/spies';
import { ROUTE_COST, tradesWith } from '../engine/trade';
import { upgradeAllOption, upgradeObstacle, upgradeOption } from '../engine/upgrade';
import { hostilesNear } from '../engine/units';
import { visibleTiles } from '../engine/visibility';
import { DIFFICULTIES } from '../data/difficulty';
import { Volley, borderForts, fortSite } from './tactics';
import { runOrders, shoreFor, shaftSites, suggestScouting, withHelper } from '../engine/orders';
import { nextLink, nextRoad } from '../engine/roads';
import { ambitionOf as aggressionOf, isFighter, suggestBuild, suggestResearch, suggestBase, suggestEscort, suggestMission, suggestRaid, suggestRoute, suggestSite, troopReach } from './advisor';

type Act = (cmd: Exclude<Command, { type: 'endTurn' }>) => boolean;

const tactical = (state: GameState): boolean => DIFFICULTIES[state.difficulty].tactics;
const ambitionOf = (state: GameState, me: number): number => Math.min(1, aggressionOf(state, me) + DIFFICULTIES[state.difficulty].zeal);

const FIRST_WAR_TURN = 25;
const RESEARCH_RESERVE = 100;
/** So viel einer Stadt muss das Heer je Runde nehmen können, damit sich ein Sturm lohnt. */
const SIEGE_SHARE = 0.22;

/** Ein Computervolk zieht. Es nutzt dieselben Befehle wie der Mensch und nur sein eigenes Wissen. */
export function playTurn(state: GameState, me: number, events: GameEvent[], act: Act): void {
  if (!state.players[me]!.research) {
    const tech = suggestResearch(state, me);
    if (tech) act({ type: 'setResearch', tech });
  }
  diplomacy(state, me, act);
  for (const u of state.units.filter((x) => x.owner === me)) {
    if (UNITS[u.type].civil) moveCivilian(state, u, events, act);
  }
  command(state, me, act);
  if (state.outcome) return;
  manageCities(state, me, act);
  // Ziele werden jede Runde neu gewählt, nur Siedler behalten ihren Weg.
  for (const u of state.units) if (u.owner === me && u.type !== 'settler') u.goto = null;
}

// ---------- Diplomatie ----------

const citiesOf = (state: GameState, p: number): City[] => state.cities.filter((c) => c.owner === p);

/** Bekannte Städte eines anderen Volkes. */
const knownCities = (state: GameState, me: number, other: number): City[] =>
  citiesOf(state, other).filter((c) => state.players[me]!.explored[c.pos]);

function gap(state: GameState, me: number, targets: City[]): number {
  const own = citiesOf(state, me);
  return Math.min(Infinity, ...targets.flatMap((t) => own.map((c) => distance(state.map, c.pos, t.pos))));
}

/** Städte, in deren Nähe die eigenen Truppen über bekanntes Gelände gelangen. */
function withinReach(state: GameState, me: number, targets: City[]): City[] {
  const home = citiesOf(state, me)[0];
  if (!home || !targets.length) return [];
  // Fremdes Gebiet ist vor dem Krieg gesperrt, deshalb genügt ein Feld in der Umgebung.
  const reach = troopReach(state, me, home.pos);
  return targets.filter((c) => withinRange(state.map, c.pos, 4).some((i) => reach.has(i)));
}

/** Entfernung, über die ein Volk einen Krieg beginnt. Übers Meer geht es schneller voran. */
const strikeRange = (state: GameState, me: number): number => (state.world === 'islands' && canSail(state, me) ? 17 : 13);

function diplomacy(state: GameState, me: number, act: Act): void {
  const rng = new Rng(state.rng);
  const others = state.players.map((_, p) => p).filter((p) => p !== me && relation(state, me, p)?.met);
  const mine = power(state, me);
  answerOffers(state, me, mine, act);
  let fighting = others.filter((p) => atWar(state, me, p)).length;

  for (const p of others) {
    if (atWar(state, me, p)) {
      // Einen Menschen fragt man nicht jede Runde aufs Neue.
      if (isHuman(state, p) && (state.turn - relation(state, me, p)!.since) % 5) continue;
      if (wantsPeace(state, me, p) && act({ type: 'makePeace', with: p })) fighting--;
      continue;
    }
    const bound = mayPass(state, me, p);
    if (!bound) offerDeal(state, me, p, rng, act);
    if (state.turn < FIRST_WAR_TURN || (!bound && warObstacle(state, me, p))) continue;
    const targets = withinReach(state, me, knownCities(state, me, p));
    if (!targets.length) continue;
    const friend = allyOf(state, p);
    const ratio = mine / Math.max(1, power(state, p) + (friend === null || friend === me ? 0 : power(state, friend)));
    const winning = targets.some((c) => isGoal(c.build));
    // Wer die Sternwarte oder Weltausstellung baut, gewinnt bald. Dagegen zieht man auch mit schwächerem Heer.
    if (winning && ratio > 0.6 && gap(state, me, targets) < 22) {
      // Aus einem Vertrag muss man erst heraus, das verschafft dem anderen eine Warnung.
      if (act(bound ? { type: 'endPact', with: p } : { type: 'declareWar', on: p }) && !bound) fighting++;
      continue;
    }
    if (allied(state, me, p)) continue;
    const near = gap(state, me, targets) <= strikeRange(state, me);
    // Wer miteinander handelt, bricht seltener einen Krieg vom Zaun.
    const eager = ambitionOf(state, me) * (state.routes.some(tradesWith(state, me, p)) ? 0.5 : 1);
    if (fighting || !near || ratio < 2 - 0.9 * eager || citiesOf(state, me).length < 2) continue;
    // Menschen bekommen erst eine Drohung. Wer nicht zahlt, hat in der nächsten Runde Krieg.
    const { demand = -Infinity } = relation(state, me, p)!;
    const unpaid = demand === state.turn - 1;
    if (!unpaid && rng.next() >= 0.16 * eager) continue;
    if (bound) act({ type: 'endPact', with: p });
    else if (isHuman(state, p) && state.turn - demand > 10 && state.players[p]!.gold >= 30 && act({ type: 'propose', with: p, deal: { kind: 'tribute' } })) continue;
    else if (act({ type: 'declareWar', on: p })) fighting++;
  }
  state.rng = rng.state;
}

/** Nur wer für einen Menschen zieht, findet hier Angebote vor. */
function answerOffers(state: GameState, me: number, mine: number, act: Act): void {
  for (const o of state.offers.filter((x) => x.deal && x.to === me)) {
    const accept = o.deal!.kind === 'tribute' ? power(state, o.by) > 1.6 * mine : o.deal!.kind !== 'tech';
    act({ type: 'answer', with: o.by, accept });
  }
}

/** Abstand zwischen zwei Angeboten an denselben Menschen. */
const ASK_PAUSE = 15;

/** Bietet ein Bündnis an, wenn beide etwas davon haben, und Menschen ab und zu eine Technologie. */
function offerDeal(state: GameState, me: number, p: number, rng: Rng, act: Act): void {
  const human = isHuman(state, p);
  const r = relation(state, me, p)!;
  if (human && state.turn - (r.asked ?? 0) < ASK_PAUSE) return;
  const chance = rng.next();
  const pact = { kind: 'ally' } as const;
  if (chance < 0.06 && !reluctance(state, p, me, pact) && !dealTerms(state, me, p, pact).obstacle) {
    act({ type: 'propose', with: p, deal: pact });
    return;
  }
  if (!human || chance < 0.9) return;
  const offers = [
    ...teachable(state, me, p).map((give): Deal => ({ kind: 'tech', give })).filter((d) => !reluctance(state, p, me, { kind: 'tech', want: d.kind === 'tech' ? d.give! : 'ackerbau' })),
    ...teachable(state, p, me).map((want): Deal => ({ kind: 'tech', want })),
  ].map((deal) => ({ deal, ...dealTerms(state, me, p, deal) })).filter((o) => !o.obstacle && o.price <= state.players[me]!.gold - 20);
  const best = offers.sort((a, b) => Math.abs(b.price) - Math.abs(a.price))[0];
  if (best) act({ type: 'propose', with: p, deal: best.deal });
}

// ---------- Einheiten ----------

function moveCivilian(state: GameState, u: Unit, events: GameEvent[], act: Act): void {
  if (u.type === 'worker') {
    if (!u.auto) act({ type: 'automate', unitId: u.id });
    else runOrders(state, u, events);
    return;
  }
  if (u.type === 'pioneer') {
    // Eine angefangene Festung wird erst fertig.
    if (u.work && !u.auto && !u.task) return;
    // Erst die Städte verbinden, dann die Grenzen befestigen, dann Bergminen und die übrigen Straßen. Zuletzt hilft er beim Erkunden.
    const fort = !u.task && !u.work && tactical(state) && !nextLink(state, u.owner) ? fortSite(state, u.owner) : null;
    if (fort !== null && (u.pos === fort || act({ type: 'moveUnit', unitId: u.id, target: fort }))) {
      if (u.pos === fort && u.moves > 0) act({ type: 'work', unitId: u.id, kind: 'fort' });
      return;
    }
    const site = !u.task && !u.work && !nextLink(state, u.owner) ? shaftSites(state, u)[0] : undefined;
    if (site && act({ type: 'dig', unitId: u.id, target: site.tile })) return;
    if (u.auto || u.task) runOrders(state, u, events);
    else if (!(nextRoad(state, u.owner) && act({ type: 'automate', unitId: u.id })) && !(state.turn < 90 && act({ type: 'explore', unitId: u.id })) && !u.resting) {
      // Auf dem Meer legt sich niemand schlafen.
      const shore = shoreFor(state, u);
      if (shore === null || !act({ type: 'moveUnit', unitId: u.id, target: shore })) act({ type: 'restUnit', unitId: u.id });
    }
    return;
  }
  const site = suggestSite(state, u.owner, u.pos, u);
  if (site === null) {
    // Ohne Bauplatz hilft der Siedler in der nächsten Stadt mit, die ihn ernähren kann und danach noch wächst.
    if (u.task?.kind === 'station') return;
    const near = citiesOf(state, u.owner).sort((a, b) => distance(state.map, a.pos, u.pos) - distance(state.map, b.pos, u.pos) || a.id - b.id);
    const home = near.find((c) => {
      const next = withHelper(state, c, u);
      return next.mood > 0 && next.surplus >= 0;
    });
    if (!home || !act({ type: 'station', unitId: u.id, target: home.pos })) act({ type: 'restUnit', unitId: u.id });
    return;
  }
  if (site !== u.pos) act({ type: 'moveUnit', unitId: u.id, target: site });
  if (u.pos === site && u.moves > 0) act({ type: 'foundCity', unitId: u.id });
}

function command(state: GameState, me: number, act: Act): void {
  const mine = () => state.units.filter((u) => u.owner === me && !UNITS[u.type].civil);
  for (const u of mine()) {
    while (openPromotions(u) > 0) {
      const order: PromotionId[] = UNITS[u.type].ranged ? ['attack', 'healing', 'defense'] : ['defense', 'attack', 'healing'];
      if (!act({ type: 'promote', unitId: u.id, promotion: order.find((p) => !u.promotions.includes(p))! })) break;
    }
  }

  // Erst schießen, dann stürmen, dabei nach jedem Angriff neu bewerten.
  const clever = tactical(state);
  const volley = clever && state.relations.some((r) => r.war && (r.a === me || r.b === me)) ? new Volley(state, mine(), visibleTiles(state, me)) : null;
  const order = mine().sort((a, b) => Number(!!UNITS[b.type].ranged) - Number(!!UNITS[a.type].ranged));
  for (const { id } of order) {
    const u = state.units.find((x) => x.id === id);
    if (!u || state.outcome) continue;
    const best = bestAttack(state, u, volley);
    volley?.spend(id);
    if (best !== null) act({ type: 'attack', unitId: id, target: best });
  }
  if (state.outcome) return;

  for (const u of mine().filter((x) => isAir(x.type) && x.moves > 0)) {
    const base = u.hp >= 50 ? suggestBase(state, u) : null;
    if (!base || !act({ type: 'moveUnit', unitId: u.id, target: base.pos })) hold(u, act);
  }

  // Wasserfelder, an denen Truppen auf ein Schiff warten.
  const waiting: number[] = [];
  // Jede Stadt bekommt eine Besatzung, bedrohte zuerst.
  const free = new Set(mine().filter((u) => u.moves > 0 && !isAir(u.type)).map((u) => u.id));
  const visible = visibleTiles(state, me);
  const cities = citiesOf(state, me)
    .map((c) => ({ c, threat: hostilesNear(state, me, c.pos, 5, visible).length }))
    .sort((a, b) => b.threat - a.threat);
  for (const { c, threat } of cities) {
    // Einzelne Feinde binden kein halbes Heer.
    const wanted = threat > (clever ? 2 : 0) ? 2 : 1;
    const around = mine().filter((u) => isFighter(u) && distance(state.map, u.pos, c.pos) <= (threat ? 1 : 0));
    around.sort((a, b) => Number(b.pos === c.pos) - Number(a.pos === c.pos));
    for (const u of around.slice(0, wanted)) if (free.delete(u.id)) hold(u, act);
    for (let k = around.length; k < wanted; k++) {
      const helper = mine()
        .filter((u) => free.has(u.id) && isFighter(u) && distance(state.map, u.pos, c.pos) <= (threat ? 8 : 14))
        .sort((a, b) => distance(state.map, a.pos, c.pos) - distance(state.map, b.pos, c.pos))[0];
      if (!helper) break;
      free.delete(helper.id);
      approach(state, helper, c.pos, act, waiting);
    }
  }

  if (clever) {
    // Festungen besetzt im Frieden, wer übrig ist, im Krieg nur, wenn dort Feinde stehen.
    const war = state.relations.some((r) => r.war && (r.a === me || r.b === me));
    for (const fort of borderForts(state, me)) {
      if (war && !hostilesNear(state, me, fort, 4, visible).length) continue;
      const guard = mine().filter((u) => free.has(u.id) && isFighter(u) && distance(state.map, u.pos, fort) <= 8)
        .sort((a, b) => distance(state.map, a.pos, fort) - distance(state.map, b.pos, fort) || a.id - b.id)[0];
      if (!guard) continue;
      free.delete(guard.id);
      if (guard.pos === fort || !act({ type: 'moveUnit', unitId: guard.id, target: fort })) hold(guard, act);
    }
  }

  const target = siegeTarget(state, me);
  const army = mine().filter((u) => free.has(u.id) && isFighter(u));
  const strong = army.filter((u) => u.hp >= 45);
  const base = target && nearest(state, citiesOf(state, me), target.pos);
  // Je stärker die Stadt, desto größer muss das Heer sein.
  // Eine angeschlagene Stadt lässt man nicht mehr aus den Augen.
  const weak = target !== null && target.hp < 0.65 * maxCityHp(target);
  const broken = clever && target !== null && target.hp < 0.3 * maxCityHp(target);
  const needed = target ? (broken ? 1 : weak ? 2 : Math.max(3, Math.ceil(cityStrength(state, target) / 11))) : 0;
  // Wer schon auf dem Weg vom Sammelpunkt zur Stadt ist, zählt mit. Sonst kehrte das Heer auf halber Strecke um.
  const route = target && base && clever ? distance(state.map, base.pos, target.pos) + 3 : 0;
  const gathered = target ? strong.filter((u) => distance(state.map, u.pos, target.pos) <= 5
    || (base && distance(state.map, u.pos, base.pos) + distance(state.map, u.pos, target.pos) <= route)
    || (base && distance(state.map, u.pos, base.pos) <= 3)).length : 0;
  const advance = target !== null && gathered >= needed;

  const exploring = state.turn < (state.world === 'islands' ? 120 : 90);
  // Schiffe ziehen zuletzt, dann steht fest, wo Truppen auf sie warten.
  const rest = mine().filter((u) => free.has(u.id)).sort((p, q) => Number(isShip(p.type)) - Number(isShip(q.type)));
  for (const u of rest) {
    if (isShip(u.type) && waiting.length && ferry(state, u, waiting, act)) continue;
    if (isShip(u.type) && u.hp >= 45) {
      // Erst plündern, dann den Feldzug begleiten, im Frieden erkunden und Handelswege sichern.
      const raid = suggestRaid(state, u);
      if (raid === null && target) {
        // Bis das Heer aufbricht, warten Schiffe am Sammelpunkt, denn ohne sie kommt es nicht übers Meer.
        const post = advance || !base ? target : base;
        if (distance(state.map, u.pos, post.pos) > 1) approach(state, u, post.pos, act, waiting);
        else hold(u, act);
        continue;
      }
      const unknown = exploring && raid === null ? suggestScouting(state, u) : null;
      if (raid === null && unknown === null && setsSail(state, me) && !cargoOf(state, u).length && act({ type: 'circle', unitId: u.id })) continue;
      const goal = raid ?? unknown ?? suggestEscort(state, u);
      if (goal === null || goal === u.pos || !act({ type: 'moveUnit', unitId: u.id, target: goal })) hold(u, act);
    } else if (u.type === 'scout') {
      const unknown = exploring ? suggestScouting(state, u) : null;
      if (unknown === null || !act({ type: 'moveUnit', unitId: u.id, target: unknown })) hold(u, act);
    } else if (isShip(u.type)) {
      // Angeschlagene Schiffe kehren heim.
      const goal = nearest(state, citiesOf(state, me), u.pos);
      if (goal && distance(state.map, u.pos, goal.pos) > 1) approach(state, u, goal.pos, act, waiting);
      else hold(u, act);
    } else if (u.hp < 45) {
      // Verwundete erholen sich an Ort und Stelle, wenn für den Heimweg erst ein Schiff kommen müsste.
      const home = nearest(state, citiesOf(state, me), u.pos);
      if (home && distance(state.map, home.pos, u.pos) > 1) approach(state, u, home.pos, act, null);
      else hold(u, act);
    } else if (target && advance) {
      approach(state, u, target.pos, act, waiting);
    } else if (base) {
      if (distance(state.map, u.pos, base.pos) > 2) approach(state, u, base.pos, act, waiting);
      else hold(u, act);
    } else if (isAfloat(state.map, u)) {
      // Ohne Auftrag bleibt niemand auf dem Wasser.
      const home = nearest(state, citiesOf(state, me), u.pos);
      if (home) approach(state, u, home.pos, act, waiting);
    } else if (state.turn < 30 && !citiesOf(state, me).some((c) => distance(state.map, c.pos, u.pos) <= 1)) {
      const home = nearest(state, citiesOf(state, me), u.pos);
      if (home) approach(state, u, home.pos, act, waiting);
    } else {
      hold(u, act);
    }
  }
}

/** Im Frieden schickt ein Volk ein einzelnes Schiff um die Welt, solange der Ruhm noch zu haben ist. */
const setsSail = (state: GameState, me: number): boolean =>
  !state.circled && !state.units.some((u) => u.owner === me && u.task?.kind === 'circle');

function hold(u: Unit, act: Act): void {
  if (!u.resting) act({ type: 'restUnit', unitId: u.id });
}

const nearest = (state: GameState, cities: City[], tile: number): City | null =>
  [...cities].sort((a, b) => distance(state.map, a.pos, tile) - distance(state.map, b.pos, tile))[0] ?? null;

/** Holt Truppen am nächstgelegenen Ufer ab. Das Schiff bleibt neben dem Wasserfeld, damit sie an Bord gehen können. */
function ferry(state: GameState, ship: Unit, waiting: number[], act: Act): boolean {
  const served = waiting.findIndex((w) => distance(state.map, w, ship.pos) <= 1);
  const reach = served < 0 ? reachEver(state, ship, true) : null;
  const cost = (i: number) => reach?.get(i) ?? Infinity;
  const berths = waiting.flatMap((w) => neighbors(state.map, w).map((i) => ({ i, w }))).sort((a, b) => cost(a.i) - cost(b.i));
  const berth = berths[0];
  if (served < 0 && (!berth || cost(berth.i) === Infinity || !act({ type: 'moveUnit', unitId: ship.id, target: berth.i }))) return false;
  if (served >= 0) hold(ship, act);
  // Diese Truppen sind versorgt, weitere Schiffe kümmern sich um andere.
  const done = served >= 0 ? waiting[served]! : berth!.w;
  for (let k = waiting.length - 1; k >= 0; k--) if (distance(state.map, waiting[k]!, done) <= 2) waiting.splice(k, 1);
  return true;
}

/** Zieht ans Ufer, wo der Weg übers Meer beginnt, und meldet das Wasserfeld als Wartepunkt. */
function gather(state: GameState, u: Unit, tile: number, act: Act, waiting: number[]): boolean {
  const path = findPath(state, u, tile, false);
  const wet = (i: number) => isWater(state.map.tiles[i]!);
  const k = path?.findIndex((p, n) => wet(p.tile) && !wet(path[n - 1]?.tile ?? u.pos)) ?? -1;
  if (k < 0) return false;
  waiting.push(path![k]!.tile);
  return k > 0 && act({ type: 'moveUnit', unitId: u.id, target: path![k - 1]!.tile });
}

/** Zieht zum Ziel oder auf das nächste freie Feld daneben. Landeinheiten bevorzugen festen Boden. */
function approach(state: GameState, u: Unit, tile: number, act: Act, waiting: number[] | null): void {
  const wet = (i: number) => !isShip(u.type) && isWater(state.map.tiles[i]!);
  const rank = (i: number) => distance(state.map, i, tile) + (wet(i) ? (UNITS[u.type].ranged ? 2.5 : 0.5) : 0);
  const spots = [tile, ...neighbors(state.map, tile), ...withinRange(state.map, tile, 2)].sort((a, b) => rank(a) - rank(b));
  const here = distance(state.map, u.pos, tile) <= 2 ? rank(u.pos) : Infinity;
  const reach = reachEver(state, u, false);
  for (const s of new Set(spots)) {
    if (s === u.pos || rank(s) >= here) continue;
    if (reach.has(s) && act({ type: 'moveUnit', unitId: u.id, target: s })) return;
  }
  if (waiting && here === Infinity && needsEscort(u.type) && canSail(state, u.owner)) {
    const free = reachEver(state, u, false, false);
    const goal = spots.find((s) => free.has(s));
    if (goal !== undefined && gather(state, u, goal, act, waiting)) return;
  }
  hold(u, act);
}

/** Feindliche Stadt, gegen die sich ein Feldzug am ehesten lohnt. */
function siegeTarget(state: GameState, me: number): City | null {
  const value = (c: City) => gap(state, me, [c]) + cityStrength(state, c) / 4 - (isGoal(c.build) ? 25 : 0) - (c.capitalOf !== null ? 3 : 0) - 12 * (1 - c.hp / maxCityHp(c));
  const clever = tactical(state);
  const near = (c: City, mine: boolean) => state.units.filter((u) => u.owner === (mine ? me : c.owner) && isFighter(u) && distance(state.map, u.pos, c.pos) <= (mine ? 4 : 2)).length;
  const known = state.cities.filter((c) => atWar(state, me, c.owner) && state.players[me]!.explored[c.pos]);
  return withinReach(state, me, known)
    // Truppen vor der Stadt sprechen für sie, damit das Heer nicht jede Runde umkehrt, Verteidiger dagegen.
    .map((c) => ({ c, v: value(c) + (clever ? Math.min(6, 1.5 * near(c, false)) - Math.min(6, 1.5 * near(c, true)) : 0) }))
    .sort((a, b) => a.v - b.v || a.c.id - b.c.id)[0]?.c ?? null;
}

function bestAttack(state: GameState, u: Unit, volley: Volley | null): number | null {
  const guarding = state.cities.some((c) => c.pos === u.pos && c.owner === u.owner);
  // Angeschlagene Flugzeuge bleiben am Boden.
  if (isAir(u.type) && u.hp < 50) return null;
  let best: number | null = null;
  let bestValue = 6;
  for (const [tile, f] of attackOptions(state, u)) {
    // Was das Heer gemeinsam in dieser Runde besiegt, geht vor.
    const share = f.capture || !volley ? null : volley.share(state, tile, f.target.hp, 'pop' in f.target);
    const v = attackValue(state, u, f, guarding, share) + (share === null || share < 1 ? 0 : 'pop' in f.target ? 45 : 18);
    if (v > bestValue) {
      best = tile;
      bestValue = v;
    }
  }
  return best;
}

function attackValue(state: GameState, u: Unit, f: Forecast, guarding: boolean, share: number | null): number {
  const ranged = UNITS[u.type].ranged !== undefined;
  // Eine Besatzung verlässt ihre Stadt nicht, nur Fernkämpfer schießen von dort.
  if (guarding && (!ranged || f.from !== u.pos)) return -100;
  if (f.capture) return 45;
  const loss = f.taken + f.duel;
  const dies = loss >= u.hp;
  const wins = f.dealt >= f.target.hp;
  let value = Math.min(f.dealt, f.target.hp) - 0.8 * loss - (dies ? 45 : 0);
  if ('pop' in f.target) {
    if (wins) return ranged ? value : 200 - (dies ? 100 : 0);
    const friends = state.units.filter((x) => x.owner === u.owner && isFighter(x) && distance(state.map, x.pos, f.target.pos) <= 2).length;
    // Mit Übersicht stürmt das Heer, wenn die Stadt in wenigen Runden fallen kann, sonst nach Augenmaß.
    value += f.target.hp < 110 ? 30 : (share === null ? friends >= 3 : share >= SIEGE_SHARE) ? 14 : ranged || share === null ? -10 : -30;
  } else if (wins) value += 35;
  return value;
}

// ---------- Städte ----------

function manageCities(state: GameState, me: number, act: Act): void {
  const ambition = ambitionOf(state, me);
  for (const c of citiesOf(state, me)) {
    const threatened = hostilesNear(state, me, c.pos, 4).length > 0;
    // Bedrohte Städte dürfen einen zivilen Auftrag für die Verteidigung unterbrechen.
    if (!c.build || c.build === 'trade' || (threatened && !isGoal(c.build))) {
      const item = suggestBuild(state, c, ambition);
      if (item !== c.build) act({ type: 'setBuild', cityId: c.id, item });
    }
  }
  for (const c of citiesOf(state, me)) {
    const best = state.players[me]!.gold >= ROUTE_COST + 10 ? suggestRoute(state, c) : null;
    if (best) act({ type: 'openRoute', cityId: c.id, to: best.to.id });
  }
  modernize(state, me, act);
  commandSpies(state, me, act);
  const { gold } = state.players[me]!;
  const urgent = citiesOf(state, me).sort((a, b) => hostilesNear(state, me, b.pos, 4).length - hostilesNear(state, me, a.pos, 4).length);
  for (const c of urgent) {
    const price = buyPrice(state, c);
    if (price !== null && price <= state.players[me]!.gold - 10 && (price >= 30 || gold > 150)) act({ type: 'buy', cityId: c.id });
  }
  // Echter Überschuss fließt in die Forschung, eine Rücklage für Truppen und Städte bleibt.
  const price = researchPrice(state, me);
  if (price !== null && price <= state.players[me]!.gold - RESEARCH_RESERVE) act({ type: 'buyResearch' });
}

/** Spione ohne Auftrag ziehen los. Baut jemand am Sieg, sabotiert ihn der nächste verfügbare Spion. */
function commandSpies(state: GameState, me: number, act: Act): void {
  const own = spiesOf(state, me);
  const saboteur = own.some((s) => s.mission === 'sabotage' && isGoal(state.cities.find((c) => c.id === s.city)?.build ?? null));
  for (const spy of own) {
    const plan = suggestMission(state, spy);
    if (!plan) continue;
    const urgent = !saboteur && spy === own[0] && plan.mission === 'sabotage' && isGoal(plan.city.build);
    if (spy.city === null || urgent || (spy.arrived && spy.mission === 'watch')) act({ type: 'sendSpy', spyId: spy.id, cityId: plan.city.id, mission: plan.mission });
  }
}

/** Rüstet mit übrigem Gold veraltete Truppen um, zuerst dort, wo Feinde stehen. */
function modernize(state: GameState, me: number, act: Act): void {
  const reserve = 20;
  const all = upgradeAllOption(state, me);
  if (all && all.price + reserve <= state.players[me]!.gold) act({ type: 'upgradeAll' });
  const old = state.units.filter((u) => u.owner === me && !UNITS[u.type].civil && !upgradeObstacle(state, u))
    .map((u) => ({ u, danger: hostilesNear(state, me, u.pos, 4).length, price: upgradeOption(state, u)!.price }))
    .sort((a, b) => b.danger - a.danger || a.price - b.price || a.u.id - b.u.id);
  for (const { u, price } of old) if (price + reserve <= state.players[me]!.gold) act({ type: 'upgrade', unitId: u.id });
}
