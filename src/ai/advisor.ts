import { BUILDINGS, WONDER_IDS, isGoal, isUnit, isWonder } from '../data/buildings';
import type { BuildId, BuildingId, WonderId } from '../data/buildings';
import { CIVS } from '../data/civs';
import type { MissionId } from '../data/missions';
import { TECHS } from '../data/techs';
import type { TechId } from '../data/techs';
import { hash2 } from '../engine/rng';
import { isImprovement } from '../data/improvements';
import { UNITS } from '../data/units';
import type { UnitTypeId } from '../data/units';
import { buildOptions, cityUpkeep, cityYields, foundingObstacle, playerIncome } from '../engine/city';
import { distance, neighbors, withinRange } from '../engine/hex';
import { reachEver } from '../engine/path';
import { mood } from '../engine/mood';
import { canSail, isShip, isWater, needsEscort } from '../engine/sea';
import { researchOptions } from '../engine/research';
import { LENGTHS } from '../data/lengths';
import { atWar, inhabitants, knownResource, lastTurn, moveCost, playerYields, possibleWorks } from '../engine/state';
import type { City, GameState, Spy, Unit } from '../engine/state';
import { frontRoads, nextLink, upgrades } from '../engine/roads';
import { hangarObstacle, isAir, rebaseOptions } from '../engine/air';
import { missionChance, spiesOf, spyObstacle, stealable } from '../engine/spies';
import { ROUTE_COST, escortOf, isSeaRoute, routeOptions } from '../engine/trade';
import type { RouteOption } from '../engine/trade';
import { hostilesNear } from '../engine/units';

/**
 * Vorschläge für Bau, Forschung und Stadtplätze. Sie erscheinen dem Menschen als Empfehlung,
 * und die Computervölker folgen ihnen. Sie nutzen nur, was das jeweilige Volk sehen kann.
 */
const PEACEFUL: TechId[] = [
  'toepferei', 'bergbau', 'schrift', 'tierzucht', 'bronze', 'waehrung', 'strassenbau', 'philosophie', 'seefahrt', 'bildung', 'mauerwerk',
  'mathematik', 'ingenieurwesen', 'astronomie', 'buchdruck', 'bankwesen', 'reiten', 'eisen', 'bogenschiessen', 'mechanik', 'schiesspulver',
  'metallguss', 'dampfkraft', 'medizin', 'eisenbahn', 'elektrizitaet', 'rittertum', 'navigation', 'waffentechnik', 'hochseefahrt', 'stahl',
  'massenproduktion', 'chemie', 'rundfunk', 'verbrennungsmotor', 'elektronik', 'computer', 'antibiotika', 'luftfahrt', 'kernkraft', 'raketentechnik',
  'satelliten', 'raumfahrt', 'verbundstoffe',
];
const MODERN_ARMS: TechId[] = ['massenproduktion', 'verbrennungsmotor', 'luftfahrt', 'raketentechnik', 'verbundstoffe'];
const MARTIAL: TechId[] = ['bronze', 'bogenschiessen', 'eisen', 'mauerwerk', 'mathematik', 'reiten', 'mechanik', 'rittertum', 'schiesspulver', 'metallguss', 'waffentechnik', 'stahl', ...MODERN_ARMS];

/** In der Inselwelt führt fast jeder Weg übers Meer, deshalb kommen Seefahrt und Navigation früher. */
const ISLAND: TechId[] = ['toepferei', 'bergbau', 'seefahrt', ...PEACEFUL.filter((t) => !['toepferei', 'bergbau', 'seefahrt'].includes(t))];
const MARTIAL_ISLAND: TechId[] = ['bronze', 'seefahrt', 'bogenschiessen', 'eisen', 'mauerwerk', 'mathematik', 'navigation', 'mechanik', 'reiten', 'rittertum',
  'schiesspulver', 'metallguss', 'hochseefahrt', 'waffentechnik', 'stahl', ...MODERN_ARMS];

/** Schiffe, das stärkste zuerst. */
const SHIPS: UnitTypeId[] = ['cruiser', 'destroyer', 'ironclad', 'frigate', 'cog', 'galley'];
/** Jäger und Bomber, die stärksten zuerst. */
const INTERCEPTORS: UnitTypeId[] = ['jetfighter', 'fighterplane'];
const BOMBERS: UnitTypeId[] = ['jetbomber', 'bomber'];
/** Gebäude nach der Grundversorgung in der Reihenfolge ihres Nutzens. */
const LATER: BuildId[] = ['temple', 'university', 'academy', 'press', 'workshop', 'theater', 'factory', 'station', 'park', 'bank', 'hospital',
  'laboratory', 'powerplant', 'assembly', 'datacenter', 'reactor', 'radio', 'groundstation', 'airport', 'television', 'clinic'];
/** Gebäude für die Zufriedenheit, das günstigste zuerst. */
export const COMFORT: BuildingId[] = ['temple', 'theater', 'park', 'radio', 'television'];

/** Kampfeinheiten für das Land, ohne Kundschafter und Schiffe. */
export const isFighter = (u: Unit): boolean => needsEscort(u.type);

/** Gedachte Einheit für die Frage, was von einem Feld aus erreichbar wäre. */
const probe = (type: UnitTypeId, owner: number, pos: number): Unit => ({
  id: -1, type, owner, pos, hp: 100, moves: 2, goto: null, skipped: false, resting: false, work: null, auto: false,
  xp: 0, promotions: [], dug: 0, acted: false,
});

/** Felder, die Truppen eines Volkes von hier aus erreichen, sobald ein Schiff sie begleitet. Ohne Seefahrt zählt nur, was sicher zusammenhängt. */
export const troopReach = (state: GameState, player: number, from: number): Map<number, number> =>
  reachEver(state, probe('warrior', player, from), !canSail(state, player), false);

/** Gibt es ohne Schiff Städte, die eigene Truppen zum Schutz oder Angriff nicht erreichen? */
function needsShip(state: GameState, owner: number, cities: City[]): boolean {
  if (!canSail(state, owner)) return false;
  const reach = reachEver(state, probe('warrior', owner, cities[0]!.pos), true);
  if (cities.some((c) => c.id !== cities[0]!.id && !neighbors(state.map, c.pos).some((i) => reach.has(i)))) return true;
  const hostile = state.cities.filter((c) => atWar(state, owner, c.owner) && state.players[owner]!.explored[c.pos]);
  return hostile.length > 0 && !hostile.some((c) => withinRange(state.map, c.pos, 2).some((i) => reach.has(i)));
}

const wars = (state: GameState, player: number): number => state.relations.filter((r) => r.war && (r.a === player || r.b === player)).length;

export function suggestResearch(state: GameState, player: number): TechId | null {
  const p = state.players[player]!;
  const options = researchOptions(state, player);
  const [calm, armed] = state.world === 'islands' ? [ISLAND, MARTIAL_ISLAND] : [PEACEFUL, MARTIAL];
  const peaceful = calm.find((t) => options.includes(t)) ?? null;
  // Im Krieg hält das Heer mit der Wirtschaft Schritt: auf zwei zivile folgt eine militärische Technologie.
  const martial = p.techs.filter((t) => armed.includes(t)).length;
  if (wars(state, player) && p.techs.length > 5 && martial * 2 < p.techs.length) return armed.find((t) => options.includes(t)) ?? peaceful;
  return peaceful;
}

/** Güte eines Stadtplatzes nach bekanntem Umland. */
function siteValue(state: GameState, player: number, tile: number): number {
  const p = state.players[player]!;
  let sum = 0;
  for (const i of withinRange(state.map, tile, 2)) {
    const t = state.map.tiles[i]!;
    if (!p.explored[i] || (t.city !== undefined && i !== tile)) continue;
    const y = playerYields(p, t);
    const near = distance(state.map, tile, i) <= 1 ? 1.4 : 1;
    sum += near * (y.food + 1.1 * y.production + 0.6 * y.gold + (knownResource(p, t) ? 1.5 : 0));
  }
  return sum;
}

/** Bester bekannter Platz in der Nähe eines Feldes, `null`, wenn keiner lohnt. */
export function suggestSite(state: GameState, player: number, from: number, unit?: Unit): number | null {
  const first = !state.cities.some((c) => c.owner === player);
  const claimed = state.units.filter((u) => u.type === 'settler' && u.owner === player && u.id !== unit?.id).map((u) => u.goto ?? -1);
  const danger = hostilesNear(state, player, from, 12);
  // Über das Meer lohnen sich auch weitere Wege.
  const range = first ? 3 : state.world === 'islands' && canSail(state, player) ? 15 : 9;
  const reach = reachEver(state, unit ?? probe('settler', player, from), true);
  const sites = withinRange(state.map, from, range)
    .filter((i) => {
      const t = state.map.tiles[i]!;
      return reach.has(i) && moveCost(t) !== null && !foundingObstacle(state, player, i)
        && !claimed.some((c) => c >= 0 && distance(state.map, c, i) < 4)
        && !danger.some((u) => distance(state.map, u.pos, i) <= 3);
    })
    // Die erste Stadt soll nicht lange auf sich warten lassen.
    .map((i) => ({ i, v: siteValue(state, player, i) - distance(state.map, from, i) * (first ? 3 : 0.8) }))
    .filter((s) => first || s.v > 14)
    .sort((a, b) => b.v - a.v || a.i - b.i);
  return sites[0]?.i ?? null;
}

/** Kampfeinheiten, die ein Volk zurzeit haben sollte. */
function wantedFighters(state: GameState, player: number, cities: City[], ambition: number): number {
  if (state.players.length === 1) return 0;
  const war = wars(state, player);
  const base = state.turn < 12 ? 1 : cities.length;
  return Math.round(base + (war ? 3 + 0.8 * cities.length : 0) + ambition * Math.max(0, cities.length - 1));
}

function bestFighter(state: GameState, city: City, options: BuildId[]): UnitTypeId | null {
  const fighters = options.filter((id): id is UnitTypeId => id in UNITS && needsEscort(id as UnitTypeId));
  const own = state.units.filter((u) => u.owner === city.owner && isFighter(u));
  const shooters = own.filter((u) => UNITS[u.type].ranged).length;
  // Etwa jede dritte Einheit schießt, im Krieg die Hälfte. Sie erleidet beim Angriff keinen Schaden, und Geschütze brechen Mauern.
  const war = wars(state, city.owner) > 0;
  const wantShooter = shooters * (war ? 1 : 2) < own.length - shooters;
  const value = (id: UnitTypeId) => {
    const d = UNITS[id];
    return Math.max(d.strength, d.ranged ?? 0) + (!!d.ranged === wantShooter ? 6 : 0) + (war && wantShooter && d.siege ? 8 : 0) - d.cost / 12;
  };
  return fighters.sort((a, b) => value(b) - value(a))[0] ?? null;
}

/** `ambition` 0 bis 1 erhöht die Zahl der Truppen über das Nötige hinaus, `skip` schlägt der Berater nie vor. */
export function suggestBuild(state: GameState, city: City, ambition = 0, skip: BuildId[] = []): BuildId {
  const options = buildOptions(state, city).filter((id) => !skip.includes(id));
  const can = (id: BuildId) => options.includes(id);
  const { owner } = city;
  const cities = state.cities.filter((c) => c.owner === owner);
  const units = state.units.filter((u) => u.owner === owner);
  const planned = (test: (id: BuildId) => boolean) => cities.filter((c) => c.id !== city.id && c.build && test(c.build)).length;
  const fighter = bestFighter(state, city, options);

  const besieged = hostilesNear(state, owner, city.pos, 4).length > 0;
  if (besieged && fighter) {
    const defenders = units.filter((u) => isFighter(u) && distance(state.map, u.pos, city.pos) <= 2).length;
    if (defenders < 2) return fighter;
    if (can('walls')) return 'walls';
  }

  const { goal } = LENGTHS[state.length];
  if (can(goal) && !planned(isGoal)) {
    // Nur in einer der stärksten Städte, sonst zieht sich der Bau zu lange hin.
    const output = (c: City) => cityYields(state, { ...c, build: null }).production;
    if (output(city) >= 0.8 * Math.max(...cities.map(output))) return goal;
  }

  const fighters = units.filter(isFighter).length + planned((id) => id in UNITS && needsEscort(id as UnitTypeId));
  const wanted = wantedFighters(state, owner, cities, ambition);
  if (fighter && fighters < Math.min(wanted, cities.length)) return fighter;

  const income = playerIncome(state, owner).gold;
  const settlers = units.filter((u) => u.type === 'settler').length + planned((id) => id === 'settler');
  const upkeepGrowth = cityUpkeep(cities.length + settlers + 1) - cityUpkeep(cities.length);
  const affordable = income - upkeepGrowth >= -Math.min(4, state.players[owner]!.gold / 12);
  if (can('settler') && city.pop >= 2 && settlers < 1 + cities.length / 3 && affordable && state.turn < 100
    && suggestSite(state, owner, city.pos) !== null) return 'settler';

  const workers = units.filter((u) => u.type === 'worker').length + planned((id) => id === 'worker');
  const jobs = state.map.tiles.filter((t, i) => cities.some((c) => c.id === t.city)
    && possibleWorks(state, owner, i).some(isImprovement)).length;
  if (workers < cities.length * 0.7 && jobs > 2 * workers) return 'worker';

  // Ein Pionier genügt, um nach und nach alle Städte zu verbinden und die Grenzen zu erschließen.
  if (can('pioneer') && cities.length > 2 && city.buildings.length > 1 && lastTurn(state) - state.turn > 40
    && !units.some((u) => u.type === 'pioneer') && !planned((id) => id === 'pioneer') && (nextLink(state, owner) || frontRoads(state, owner).length || upgrades(state, owner, 'rail').length
      || state.map.tiles.some((t, i) => t.terrain === 'mountain' && possibleWorks(state, owner, i).includes('shaft')))) return 'pioneer';

  // Kurz bevor eine größere Stadt an ihre Grenze stößt, sorgt sie für ihre Einwohner.
  const comfort = inhabitants(state, city) >= 5 && mood(state, city) <= 1 ? COMFORT.find(can) : undefined;
  if (comfort) return comfort;

  // Nur wenige wichtige Städte bekommen einen Geheimdienst, zuerst die Hauptstadt.
  const agencies = cities.filter((c) => c.buildings.includes('agency')).length + planned((id) => id === 'agency');
  if (can('agency') && income >= 15 && city.buildings.length > 5 && (agencies ? agencies < cities.length / 5 && inhabitants(state, city) >= 8 : city.buildings.includes('palace'))
    && state.relations.some((r) => r.met && (r.a === owner || r.b === owner))) return 'agency';

  // Truppen über die Grundsicherung hinaus wechseln sich mit Gebäuden ab.
  if (fighter && fighters < wanted && (wars(state, owner) || city.buildings.length % 2 === 1)) return fighter;

  const plane = suggestPlane(state, city, cities, units, options, ambition);
  if (plane) return plane;

  // Eine kleine Flotte, sobald das Volk über das Meer wächst oder kämpft.
  const ship = SHIPS.find(can);
  // Ein Geleitschiff bringt auch im Frieden Gold.
  const lanes = state.routes.filter((r) => cities.some((c) => c.id === r.city) && isSeaRoute(state, r.path)).length;
  const fleet = units.filter((u) => isShip(u.type)).length + planned((id) => isUnit(id) && isShip(id));
  // Ohne Schiff kommt kein Heer übers Meer.
  if (ship && state.players.length > 1 && !fleet && needsShip(state, owner, cities)) return ship;
  if (ship && state.players.length > 1 && (lanes || state.world === 'islands')) {
    const wantedShips = state.world !== 'islands' ? 0 : wars(state, owner) ? 1 + cities.length / 3 : ambition * (cities.length / 3);
    if (fleet < Math.max(wantedShips, lanes / 2) && city.buildings.length > 1) return ship;
  }
  const wonder = suggestWonder(state, city, cities, units, can);
  if (wonder) return wonder;
  const wet = state.map.tiles.filter((t) => t.city === city.id && isWater(t)).length;
  if (wet >= 4 && inhabitants(state, city) >= 3 && can('harbor')) return 'harbor';

  if (can('spy') && city.buildings.length > 2 && !planned((id) => id === 'spy') && state.cities.some((c) => !spyObstacle(state, owner, c))) return 'spy';

  const order: BuildId[] = income < 2 ? ['market', 'granary', 'library'] : ['granary', 'library', 'market'];
  const building = [...order, ...LATER].find(can);
  if (building) return building;
  if (state.players.length > 1 && state.turn > 60 && can('walls')) return 'walls';
  // Noch nichts freigeschaltet: Arbeiter und Späher nützen früh mehr als Handel.
  if (state.turn < 60) {
    if (workers < cities.length) return 'worker';
    if (units.filter((u) => u.type === 'scout').length + planned((id) => id === 'scout') < 2) return 'scout';
    if (units.filter((u) => u.type === 'warrior').length + planned((id) => id === 'warrior') < cities.length) return 'warrior';
  }
  return 'trade';
}

/** Ein Volk baut höchstens ein Weltwunder auf einmal, in einer starken, sicheren Stadt und nur, wenn es sich noch auszahlt. */
function suggestWonder(state: GameState, city: City, cities: City[], units: Unit[], can: (id: BuildId) => boolean): WonderId | null {
  if (city.buildings.length < 3 || cities.some((c) => c.id !== city.id && isWonder(c.build))) return null;
  const output = (c: City) => cityYields(state, { ...c, build: null }).production;
  const mine = output(city);
  const time = Math.min(20, (lastTurn(state) - state.turn) / 2);
  const useful = (id: WonderId) => can(id) && BUILDINGS[id].cost - city.production <= time * mine
    && (id !== 'lighthouse' || state.world === 'islands' || units.filter((u) => isShip(u.type)).length > 1)
    && (id !== 'bazaar' || state.routes.filter((r) => cities.some((c) => c.id === r.city)).length > 1)
    && (id !== 'greatwall' || wars(state, city.owner) > 0);
  const best = WONDER_IDS.find(useful);
  return best && mine >= 0.8 * Math.max(...cities.map(output)) ? best : null;
}

/** Einige Flugzeuge für den Krieg und zur Abwehr, dafür zuerst ein Flughafen. */
function suggestPlane(state: GameState, city: City, cities: City[], units: Unit[], options: BuildId[], ambition: number): BuildId | null {
  const { owner } = city;
  if (state.players.length < 2 || !state.players[owner]!.techs.includes('luftfahrt')) return null;
  const war = wars(state, owner) > 0;
  const under = (test: (id: UnitTypeId) => boolean) => cities.filter((c) => c.id !== city.id && c.build && isUnit(c.build) && test(c.build)).length;
  const planes = units.filter((u) => isAir(u.type));
  const wanted = war ? 1 + cities.length / 3 : ambition * (cities.length / 4);
  if (planes.length + under(isAir) >= wanted) return null;
  // Der erste Flughafen entsteht dort, wo am meisten produziert wird.
  if (options.includes('airport') && !cities.some((c) => c.build === 'airport' || !hangarObstacle(state, c))) {
    const output = (c: City) => cityYields(state, { ...c, build: null }).production;
    return output(city) >= 0.8 * Math.max(...cities.filter((c) => !c.buildings.includes('airport')).map(output)) ? 'airport' : null;
  }
  const guards = planes.filter((u) => UNITS[u.type].intercepts).length + under((id) => !!UNITS[id].intercepts);
  const kinds = guards * 2 <= planes.length + under(isAir) ? INTERCEPTORS : BOMBERS;
  return kinds.find((id) => options.includes(id)) ?? null;
}

/** Stadt, von der aus ein Flugzeug im Krieg mehr ausrichtet, oder `null`, wenn es schon richtig steht. */
export function suggestBase(state: GameState, unit: Unit): City | null {
  const targets = state.cities.filter((c) => atWar(state, unit.owner, c.owner) && state.players[unit.owner]!.explored[c.pos]);
  if (!targets.length) return null;
  const gap = (tile: number) => Math.min(...targets.map((c) => distance(state.map, c.pos, tile)));
  if (gap(unit.pos) <= UNITS[unit.type].air!) return null;
  const best = rebaseOptions(state, unit).sort((a, b) => gap(a.pos) - gap(b.pos) || a.id - b.id)[0];
  return best && gap(best.pos) < gap(unit.pos) ? best : null;
}

/** In so vielen Runden soll ein Handelsweg seine Kosten einbringen. */
const PAYBACK = 10;

/** Bester Handelsweg der Stadt, sofern er sich bald und noch vor Spielende bezahlt macht. */
export function suggestRoute(state: GameState, city: City): RouteOption | null {
  if (lastTurn(state) - state.turn <= PAYBACK) return null;
  const gain = (o: RouteOption) => o.gold + (o.to.owner === city.owner ? o.partner : 0);
  const options = routeOptions(state, city);
  if (!options.length) return null;
  const best = options.reduce((a, b) => (gain(b) > gain(a) ? b : a));
  return gain(best) * PAYBACK >= ROUTE_COST ? best : null;
}

/** Nächstes Feld auf einem eigenen Seeweg, dem noch ein Geleitschiff fehlt. */
export function suggestEscort(state: GameState, ship: Unit): number | null {
  const { map } = state;
  const open = state.routes.filter((r) => {
    if (state.cities.find((c) => c.id === r.city)!.owner !== ship.owner || !isSeaRoute(state, r.path)) return false;
    const guard = escortOf(state, r);
    return !guard || guard.id === ship.id;
  });
  return nearestOf(state, ship, open.flatMap((r) => r.path.filter((i) => isWater(map.tiles[i]!))));
}

/** Nächstes Feld, auf dem das Schiff einen ungeschützten feindlichen Handelsweg plündern kann. */
export function suggestRaid(state: GameState, ship: Unit): number | null {
  const open = state.routes.filter((r) => atWar(state, ship.owner, state.cities.find((c) => c.id === r.city)!.owner) && !escortOf(state, r));
  return nearestOf(state, ship, open.flatMap((r) => r.path.filter((i) => isWater(state.map.tiles[i]!))));
}

function nearestOf(state: GameState, unit: Unit, tiles: number[]): number | null {
  if (!tiles.length) return null;
  const reach = reachEver(state, unit, true);
  const cost = (i: number) => reach.get(i) ?? Infinity;
  const best = tiles.reduce((a, b) => (cost(b) < cost(a) ? b : a));
  return cost(best) < Infinity ? best : null;
}

/** Lohnendster Auftrag für einen Spion, auf Wunsch nur in einer bestimmten Stadt. */
export function suggestMission(state: GameState, spy: Spy, only?: City): { city: City; mission: MissionId } | null {
  const { owner } = spy;
  const others = spiesOf(state, owner).filter((s) => s.id !== spy.id && s.city !== null);
  let best: { city: City; mission: MissionId } | null = null;
  let bestValue = 0;
  for (const city of only ? [only] : state.cities) {
    if (spyObstacle(state, owner, city)) continue;
    const war = atWar(state, owner, city.owner);
    const tech = stealable(state, owner, city.owner);
    // Vom Bau der Sternwarte oder Weltausstellung erfahren alle Völker.
    const worth: [MissionId, number][] = [
      ['sabotage', isGoal(city.build) ? 200 : war ? 30 : 10],
      ['research', tech ? 60 + 20 * TECHS[tech].era : 0],
      ['gold', 25 + 3 * inhabitants(state, city)],
      ['unrest', war ? 45 : 15],
    ];
    for (const [mission, value] of worth) {
      if (others.some((s) => s.city === city.id && s.mission === mission)) continue;
      // Ein fester Zufallsanteil verteilt die Spione auf mehrere Städte.
      const v = value * missionChance(state, city, mission) * (0.85 + 0.3 * hash2(spy.id, city.id, 91));
      if (v > bestValue) {
        best = { city, mission };
        bestValue = v;
      }
    }
  }
  return best;
}

export const ambitionOf = (state: GameState, player: number): number => CIVS[state.players[player]!.civ].aggression;
