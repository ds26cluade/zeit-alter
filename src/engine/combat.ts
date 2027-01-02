import { UNITS } from '../data/units';
import { interceptorFor, isAir } from './air';
import { isAlive } from './diplomacy';
import type { GameEvent } from './events';
import { distance } from './hex';
import { movesLeftAt } from './path';
import { logVoyage } from './voyage';
import { Rng } from './rng';
import { SEA_PENALTY, cargoOf, carry, isAfloat, isShip, isWater } from './sea';
import { callHome } from './spies';
import { empireBonus, wonderCity, atWar, cityAt, hasRoom, techLevel } from './state';
import type { City, GameState, PromotionId, Unit } from './state';
import { march } from './units';
import { closeRoutes } from './trade';
import { CITY_SIGHT } from './city';
import { reveal, visibleTiles } from './visibility';

const SPREAD = 0.15;
const RANGE = 2;
const PROMOTION_BONUS = 5;
/** Schutz für alle, die in einer Festung stehen. */
const FORT_BONUS = 6;
/** Flugabwehr trifft nur halb so gut wie ein Kampf am Boden. */
const FLAK = 0.5;

export const PROMOTIONS: Record<PromotionId, { name: string; effect: string }> = {
  attack: { name: 'Angriff', effect: '+5 beim Angreifen' },
  defense: { name: 'Verteidigung', effect: '+5 beim Verteidigen' },
  healing: { name: 'Heilung', effect: '+10 Leben, auch unterwegs' },
};

/** Beförderungen gibt es bei 15 und bei 45 Erfahrungspunkten. */
export function openPromotions(u: Unit): number {
  return UNITS[u.type].civil ? 0 : (u.xp >= 45 ? 2 : u.xp >= 15 ? 1 : 0) - u.promotions.length;
}

export const maxCityHp = (city: City): number => (city.buildings.includes('walls') ? 300 : 200);

/** Jede weitere Einheit in der Stadt und jedes weitere Schiff davor erhöht ihre Stärke um so viel. */
const RESERVE = 2;
/** Mehr bringen auch viele nicht, sonst wäre eine volle Kaserne uneinnehmbar. */
const RESERVE_MAX = 10;

/** Eigene Schiffe im Hafen und auf den Wasserfeldern direkt neben der Stadt. */
export const harborShips = (state: GameState, city: City): Unit[] =>
  state.units.filter((u) => u.owner === city.owner && isShip(u.type) && distance(state.map, u.pos, city.pos) <= 1);

/** Kampfeinheiten in der Stadt und Schiffe davor, die stärksten zuerst. */
const garrison = (state: GameState, city: City): Unit[] =>
  [...harborShips(state, city), ...state.units.filter((u) => u.pos === city.pos && u.owner === city.owner && !UNITS[u.type].civil && !isAir(u.type) && !isShip(u.type))]
    .sort((a, b) => UNITS[b.type].strength - UNITS[a.type].strength);

/** Verteidigungsstärke: Grundwert, Technologien, Mauer, ein Fünftel der stärksten Einheit darin oder davor und 2 für jede weitere, höchstens 10. */
export function cityStrength(state: GameState, city: City): number {
  const [guard, ...others] = garrison(state, city);
  return 13 + techLevel(state.players[city.owner]!) + (city.buildings.includes('walls') ? 8 : 0) + empireBonus(state, city.owner).strength
    + (guard ? Math.round(UNITS[guard.type].strength / 5) + Math.min(RESERVE_MAX, RESERVE * others.length) : 0);
}

const cityFire = (state: GameState, city: City): number => 10 + techLevel(state.players[city.owner]!);

function attackStrength(state: GameState, u: Unit, against: Unit | City, from: number): number {
  const def = UNITS[u.type];
  let s = def.ranged ?? def.strength;
  if (u.promotions.includes('attack')) s += PROMOTION_BONUS;
  if (!isShip(u.type) && isWater(state.map.tiles[from]!)) s -= SEA_PENALTY;
  if (def.siege && 'pop' in against) s += 10;
  if (u.type === 'spearman' && 'type' in against && UNITS[against.type].mounted) s += 10;
  return s;
}

function defenseStrength(state: GameState, u: Unit, against?: Unit | City): number {
  const t = state.map.tiles[u.pos]!;
  let s = UNITS[u.type].strength + 3 * u.dug - (isAfloat(state.map, u) ? SEA_PENALTY : 0);
  if (isAir(u.type)) return airStrength(u);
  if (t.forest || t.terrain === 'hill') s += 3;
  if (t.fort) s += FORT_BONUS;
  if (u.promotions.includes('defense')) s += PROMOTION_BONUS;
  if (u.type === 'spearman' && against && 'type' in against && UNITS[against.type].mounted) s += 10;
  return s;
}

/** Stärke in der Luft, gegen Jäger und Flugabwehr. */
const airStrength = (u: Unit): number => UNITS[u.type].strength + (u.promotions.includes('defense') ? PROMOTION_BONUS : 0);

const baseDamage = (own: number, other: number): number => 30 * Math.exp(0.04 * (own - other));

/** Wer ein Feld verteidigt: auf dem Wasser das Schiff, sonst die Kampfeinheit, die am längsten durchhält, zuletzt ein Zivilist. */
export function defenderOf(state: GameState, units: Unit[], against?: Unit | City): Unit | null {
  const staying = (u: Unit) => (isShip(u.type) && isWater(state.map.tiles[u.pos]!) ? Infinity : UNITS[u.type].civil ? 0 : u.hp / baseDamage(0, defenseStrength(state, u, against)));
  return units.reduce<Unit | null>((best, u) => (best && staying(best) >= staying(u) ? best : u), null);
}

/** Was auf einem Feld angegriffen wird: zuerst die Stadt, dann der beste Verteidiger, zuletzt Zivilisten. */
export function targetAt(state: GameState, player: number, tile: number, against?: Unit | City): Unit | City | null {
  const hostile = (x: { owner: number }) => x.owner !== player && atWar(state, player, x.owner);
  const city = cityAt(state, tile);
  if (city) return hostile(city) ? city : null;
  return defenderOf(state, state.units.filter((u) => u.pos === tile && hostile(u)), against);
}

export interface Forecast {
  /** Feld, von dem aus angegriffen wird. */
  from: number;
  target: Unit | City;
  /** Schaden am Ziel und an der eigenen Einheit, ohne Zufall. */
  dealt: number;
  taken: number;
  /** Zivile Einheiten werden kampflos erbeutet. */
  capture: boolean;
  /** Jäger, der das Flugzeug vorher abfängt, soweit man ihn sieht, und der Schaden durch ihn. */
  interceptor: Unit | null;
  duel: number;
}

/** Alle Angriffe, die der Einheit in dieser Runde offenstehen, nach Zielfeld. */
export function attackOptions(state: GameState, unit: Unit, visible = visibleTiles(state, unit.owner)): Map<number, Forecast> {
  const out = new Map<number, Forecast>();
  const def = UNITS[unit.type];
  if (def.civil || unit.moves <= 0) return out;
  // Flugzeuge finden auch Städte, die sie gerade nicht sehen, aber schon kennen.
  const { explored } = state.players[unit.owner]!;
  const spotted = (x: Unit | City) => visible.has(x.pos) || (!!def.air && 'pop' in x && !!explored[x.pos]);
  const targets = new Set(
    [...state.units, ...state.cities].filter((x) => x.owner !== unit.owner && atWar(state, unit.owner, x.owner) && spotted(x)).map((x) => x.pos),
  );
  if (!targets.size) return out;
  // Landeinheiten greifen lieber vom Land aus an. Schießen können sie auf dem Wasser gar nicht.
  const wet = (i: number) => !isShip(unit.type) && isWater(state.map.tiles[i]!);
  const reach = [...movesLeftAt(state, unit)].filter(([i, left]) => left > 0 && !(def.ranged && wet(i)))
    .sort((a, b) => Number(wet(a[0])) - Number(wet(b[0])) || b[1] - a[1] || a[0] - b[0]);
  for (const tile of targets) {
    const target = targetAt(state, unit.owner, tile, unit)!;
    const capture = 'type' in target && !!UNITS[target.type].civil;
    // Fernkämpfer erbeuten nichts, dafür treffen sie über zwei Felder.
    if (capture && def.ranged) continue;
    // Nahkämpfer bleiben in ihrem Element: Schiffe auf dem Wasser, alle anderen an Land.
    if (!def.ranged && isShip(unit.type) !== isWater(state.map.tiles[tile]!)) continue;
    const spot = reach.find(([i]) => distance(state.map, i, tile) <= (def.air ?? (def.ranged ? RANGE : 1)));
    if (!spot) continue;
    const attack = attackStrength(state, unit, target, spot[0]);
    const defense = 'pop' in target ? cityStrength(state, target) : defenseStrength(state, target, unit);
    const guard = def.air ? interceptorFor(state, target.owner, tile) : null;
    const interceptor = guard && visible.has(guard.pos) ? guard : null;
    const flak = def.air && ('pop' in target || UNITS[target.type].flak) ? FLAK * baseDamage(defense, airStrength(unit)) : 0;
    out.set(tile, {
      from: spot[0], target, capture, interceptor,
      duel: interceptor ? baseDamage(airStrength(interceptor), airStrength(unit)) : 0,
      dealt: capture ? 0 : baseDamage(attack, defense),
      taken: capture ? 0 : def.ranged ? flak : baseDamage(defense, attack),
    });
  }
  return out;
}

/** Schadensspanne für die Vorschau. */
export const damageRange = (mean: number): [number, number] => [Math.round(mean * (1 - SPREAD)), Math.round(mean * (1 + SPREAD))];

function roll(state: GameState, mean: number): number {
  const rng = new Rng(state.rng);
  const damage = Math.round(mean * (1 - SPREAD + 2 * SPREAD * rng.next()));
  state.rng = rng.state;
  return damage;
}

/** Führt den Angriff aus. Liefert den Grund, falls er nicht möglich ist. */
export function attack(state: GameState, unit: Unit, tile: number, events: GameEvent[]): string | null {
  const plan = attackOptions(state, unit).get(tile);
  if (!plan) return 'Dieses Ziel ist nicht in Reichweite.';
  unit.goto = null;
  unit.work = null;
  unit.resting = unit.skipped = unit.auto = false;
  delete unit.task;
  if (plan.from !== unit.pos) {
    unit.goto = plan.from;
    march(state, unit, events);
    unit.goto = null;
    // Unterwegs Entdecktes kann den Weg verlängert haben.
    if (unit.pos !== plan.from || unit.moves <= 0) return null;
  }
  unit.dug = 0;
  unit.acted = true;
  unit.moves = 0;
  const { target } = plan;
  if (plan.capture) {
    enter(state, unit, tile, events);
    return null;
  }

  if (isAir(unit.type) && dogfight(state, unit, target.owner, tile, events)) return null;

  const ranged = UNITS[unit.type].ranged !== undefined;
  let dealt = roll(state, plan.dealt);
  let taken = plan.taken ? roll(state, plan.taken) : 0;
  // Fallen beide, überlebt mit einem Punkt, wer weniger tief ins Minus gerät.
  if (dealt >= target.hp && taken >= unit.hp) {
    if (target.hp - dealt < unit.hp - taken) taken = unit.hp - 1;
    else dealt = target.hp - 1;
  }
  const isCity = 'pop' in target;
  // Fernkampf allein nimmt keine Stadt ein.
  target.hp = Math.max(0, target.hp - dealt);
  unit.hp = Math.max(0, unit.hp - taken);
  events.push({
    type: 'combat', from: unit.pos, to: tile, dealt, taken,
    attacker: { unit: unit.id, owner: unit.owner, hp: unit.hp },
    defender: { [isCity ? 'city' : 'unit']: target.id, owner: target.owner, hp: target.hp },
  });
  unit.xp += 5;
  if (isCity) target.hit = true;
  else target.xp += 3;
  if (unit.hp <= 0) removeUnit(state, unit, target.owner, events);
  if (target.hp > 0) return null;
  if (isCity) {
    if (!ranged && unit.hp > 0) captureCity(state, target, unit, events);
  } else {
    removeUnit(state, target, unit.owner, events);
    if (!ranged && unit.hp > 0) enter(state, unit, tile, events);
  }
  return null;
}

/** Ein Jäger stellt das angreifende Flugzeug vor dem Ziel. Liefert, ob es dabei abgeschossen wurde. */
function dogfight(state: GameState, unit: Unit, defender: number, tile: number, events: GameEvent[]): boolean {
  const guard = interceptorFor(state, defender, tile);
  if (!guard) return false;
  guard.flown = true;
  guard.acted = true;
  const taken = Math.min(unit.hp, roll(state, baseDamage(airStrength(guard), airStrength(unit))));
  // Ein Abschuss gelingt nur einer Seite, der Angreifer fällt zuerst.
  const dealt = Math.min(taken >= unit.hp ? guard.hp - 1 : guard.hp, roll(state, baseDamage(airStrength(unit), airStrength(guard))));
  unit.hp -= taken;
  guard.hp -= dealt;
  events.push({
    type: 'combat', from: unit.pos, to: guard.pos, dealt, taken, intercepted: true,
    attacker: { unit: unit.id, owner: unit.owner, hp: unit.hp },
    defender: { unit: guard.id, owner: guard.owner, hp: guard.hp },
  });
  unit.xp += 3;
  guard.xp += 5;
  if (guard.hp <= 0) removeUnit(state, guard, unit.owner, events);
  if (unit.hp <= 0) removeUnit(state, unit, defender, events);
  return unit.hp <= 0;
}

function removeUnit(state: GameState, unit: Unit, by: number, events: GameEvent[]): void {
  // Ohne ihr Schiff müssen die Truppen selbst entscheiden, wie es weitergeht.
  for (const u of cargoOf(state, unit)) u.resting = false;
  state.units = state.units.filter((u) => u.id !== unit.id);
  events.push({ type: 'unitLost', unitId: unit.id, unit: unit.type, owner: unit.owner, by });
  checkElimination(state, unit.owner, by, events);
}

/** Sieger rückt auf das Feld vor und erbeutet zivile Einheiten. Siedler werden dabei zu Arbeitern. */
function enter(state: GameState, unit: Unit, tile: number, events: GameEvent[]): void {
  const from = unit.pos;
  const others = state.units.filter((u) => u.pos === tile && u.owner !== unit.owner);
  if (others.some((u) => !UNITS[u.type].civil)) return;
  // Erbeutete Zivilisten bleiben auf dem Feld. Reicht der Platz nicht auch für die Ladung, bleibt sie zurück.
  const load = cargoOf(state, unit);
  const cargo = load.length && hasRoom({ ...state, units: others }, others[0]?.owner ?? unit.owner, tile, load) ? carry(state, load, tile) : [];
  unit.pos = tile;
  events.push({ type: 'step', unitId: unit.id, owner: unit.owner, from, to: tile, revealed: reveal(state, unit.owner, tile, UNITS[unit.type].sight), ...(cargo.length ? { cargo } : {}) });
  logVoyage(state, unit, from, tile, events);
  for (const u of others) {
    const loser = u.owner;
    events.push({ type: 'unitCaptured', unitId: u.id, unit: u.type, from: loser, by: unit.owner });
    delete u.task;
    Object.assign(u, { type: 'worker', owner: unit.owner, goto: null, work: null, auto: false, resting: false, moves: 0 } satisfies Partial<Unit>);
    checkElimination(state, loser, unit.owner, events);
  }
}

function captureCity(state: GameState, city: City, unit: Unit, events: GameEvent[]): void {
  const loser = city.owner;
  closeRoutes(state, (r) => r.city === city.id || r.to === city.id, 'captured', events);
  // Besatzung fällt, Zivilisten werden erbeutet.
  for (const u of state.units.filter((x) => x.pos === city.pos && !UNITS[x.type].civil)) {
    state.units = state.units.filter((x) => x.id !== u.id);
    events.push({ type: 'unitLost', unitId: u.id, unit: u.type, owner: u.owner, by: unit.owner });
  }
  const hadPalace = city.buildings.includes('palace');
  Object.assign(city, {
    owner: unit.owner, pop: Math.max(1, Math.ceil(city.pop / 2)), food: 0, production: 0, build: null, locked: [], focus: 'balanced',
    fired: true, hit: false, buildings: city.buildings.filter((b) => b !== 'palace' && b !== 'walls' && b !== 'barracks' && b !== 'agency'), hp: 80,
    taken: city.founder === unit.owner ? null : state.turn, grace: 0, agitated: 0,
  } satisfies Partial<City>);
  delete city.queue;
  delete city.auto;
  events.push({ type: 'cityCaptured', cityId: city.id, from: loser, by: unit.owner });
  for (const s of state.spies) if (s.city === city.id && s.owner === unit.owner) callHome(s);
  enter(state, unit, city.pos, events);
  reveal(state, unit.owner, city.pos, CITY_SIGHT);
  // Die eigene alte Hauptstadt zurückzuerobern bringt auch den Palast zurück.
  if (city.capitalOf === unit.owner) {
    for (const c of state.cities) if (c.owner === unit.owner) c.buildings = c.buildings.filter((b) => b !== 'palace');
    city.buildings.unshift('palace');
  } else if (!state.cities.some((c) => c.owner === unit.owner && c.buildings.includes('palace'))) {
    city.buildings.unshift('palace');
  }
  if (hadPalace) {
    const next = state.cities.filter((c) => c.owner === loser).sort((a, b) => b.pop - a.pop || a.id - b.id)[0];
    next?.buildings.unshift('palace');
  }
  checkElimination(state, loser, unit.owner, events);
  checkConquest(state, unit.owner);
}

function checkElimination(state: GameState, player: number, by: number, events: GameEvent[]): void {
  if (isAlive(state, player)) return;
  state.units = state.units.filter((u) => u.owner !== player);
  state.offers = state.offers.filter((o) => o.by !== player && o.to !== player);
  state.spies = state.spies.filter((s) => s.owner !== player);
  for (const r of state.relations) if (r.a === player || r.b === player) r.war = false;
  events.push({ type: 'eliminated', player });
  // Verloren ist die Partie erst, wenn kein Mensch mehr übrig ist. Bis dahin sieht der Besiegte zu.
  if (!state.humans.some((p) => isAlive(state, p))) state.outcome ??= { reason: 'eliminated', player: by };
  else checkConquest(state, by);
}

/** Eroberungssieg: alle ursprünglichen Hauptstädte in einer Hand. */
function checkConquest(state: GameState, player: number): void {
  const holdsAll = state.players.every((_, p) => {
    if (p === player) return true;
    const capital = state.cities.find((c) => c.capitalOf === p);
    return capital ? capital.owner === player : !isAlive(state, p);
  });
  if (holdsAll && state.players.length > 1) state.outcome ??= { reason: 'conquest', player };
}

export interface CityShot {
  target: Unit;
  dealt: number;
}

/** Feindliche Einheiten in Reichweite der Stadt. */
export function cityTargets(state: GameState, city: City, visible = visibleTiles(state, city.owner)): Map<number, CityShot> {
  const out = new Map<number, CityShot>();
  if (city.fired) return out;
  for (const u of state.units) {
    if (u.owner === city.owner || !atWar(state, city.owner, u.owner) || !visible.has(u.pos) || distance(state.map, city.pos, u.pos) > RANGE) continue;
    // In einer feindlichen Stadt ist die Besatzung geschützt.
    const target = targetAt(state, city.owner, u.pos, city);
    if (!target || 'pop' in target) continue;
    out.set(u.pos, { target, dealt: baseDamage(cityFire(state, city), defenseStrength(state, target, city)) });
  }
  return out;
}

export function cityAttack(state: GameState, city: City, tile: number, events: GameEvent[]): string | null {
  const shot = cityTargets(state, city).get(tile);
  if (!shot) return city.fired ? 'Die Stadt hat in dieser Runde schon geschossen.' : 'Dieses Ziel ist nicht in Reichweite.';
  const { target } = shot;
  const dealt = roll(state, shot.dealt);
  target.hp = Math.max(0, target.hp - dealt);
  target.xp += 3;
  city.fired = true;
  events.push({
    type: 'combat', from: city.pos, to: tile, dealt, taken: 0,
    attacker: { city: city.id, owner: city.owner, hp: city.hp },
    defender: { unit: target.id, owner: target.owner, hp: target.hp },
  });
  if (target.hp <= 0) removeUnit(state, target, city.owner, events);
  return null;
}

/** Städte, die noch nicht geschossen haben, feuern am Rundenende auf das lohnendste Ziel. */
export function autoFire(state: GameState, player: number, events: GameEvent[]): void {
  for (const city of state.cities.filter((c) => c.owner === player)) {
    const best = [...cityTargets(state, city)].sort(
      ([, a], [, b]) => Number(b.dealt >= b.target.hp) - Number(a.dealt >= a.target.hp) || b.dealt - a.dealt,
    )[0];
    if (best) cityAttack(state, city, best[0], events);
  }
}

/** Heilung und Verschanzung am Rundenende. */
export function recover(state: GameState): void {
  const infirmary = wonderCity(state, 'infirmary')?.owner;
  for (const u of state.units) {
    const medic = u.promotions.includes('healing');
    if (u.hp < 100 && (!u.acted || medic)) {
      const city = cityAt(state, u.pos);
      const home = state.cities.some((c) => c.id === state.map.tiles[u.pos]!.city && c.owner === u.owner);
      u.hp = Math.min(100, u.hp + (city || state.map.tiles[u.pos]!.fort ? 20 : home ? 15 : 10) + (medic ? 10 : 0) + (u.owner === infirmary ? 10 : 0));
    }
    u.dug = u.resting && !u.acted && !UNITS[u.type].civil && !isAir(u.type) && !isWater(state.map.tiles[u.pos]!) ? Math.min(2, u.dug + 1) : 0;
    u.acted = false;
    delete u.flown;
  }
  for (const c of state.cities) {
    // Unter Beschuss lässt sich nichts ausbessern.
    if (!c.hit) c.hp = Math.min(maxCityHp(c), c.hp + 15);
    c.hit = false;
    c.fired = false;
  }
}

