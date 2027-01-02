import { isGoal } from '../data/buildings';
import type { BuildId } from '../data/buildings';
import { playTurn } from '../ai/ai';
import { CIVS } from '../data/civs';
import type { WayId, WorkId } from '../data/improvements';
import type { MissionId } from '../data/missions';
import type { TechId } from '../data/techs';
import { UNITS } from '../data/units';
import { isAir, rebaseObstacle } from './air';
import { CITY_SIGHT, buildCost, buildObstacle, buyPrice, foundingObstacle, workableTiles } from './city';
import { attack, autoFire, cityAttack, openPromotions } from './combat';
import { declareWar, hasOffered, isAlive, makePeace, updateContacts, wantsPeace, warObstacle } from './diplomacy';
import type { GameEvent } from './events';
import { withinRange } from './hex';
import { recordDeeds } from './history';
import { findPath } from './path';
import { canResearch, researchPrice, techCost } from './research';
import { voyageObstacle } from './voyage';
import { canExplore, runOrders, shaftObstacle, suggestScouting } from './orders';
import { nextRoad, roadObstacle } from './roads';
import type { Road } from './roads';
import { needsEscort } from './sea';
import { callHome, sendSpy } from './spies';
import { hasRoom, inhabitants, isHuman, relation } from './state';
import type { Deal, City, Focus, GameState, PromotionId, Unit } from './state';
import { openRoute, routeOf } from './trade';
import { settleTurn } from './turn';
import { upgradeAll, upgradeUnit } from './upgrade';
import { disembark, landingObstacle, landingPlan, march } from './units';
import { markExplored, reveal } from './visibility';
import { answer, endPact, propose } from './pacts';
import { continueBuild, dropQueued, setQueue } from './queue';
import { openWorks, startWork } from './worker';

export type { GameEvent } from './events';

type UnitCommand =
  | { type: 'moveUnit'; unitId: number; target: number }
  /** Setzt alle Einheiten an Bord des Schiffs auf ein Landfeld daneben. */
  /** Ladung des Schiffs an Land setzen. Liegt das Ziel weiter weg, fährt das Schiff erst hin. */
  | { type: 'land'; unitId: number; target?: number }
  | { type: 'skipUnit'; unitId: number }
  | { type: 'restUnit'; unitId: number }
  /** Hebt Marsch, Ruhe, Arbeit und Automatik auf. */
  | { type: 'cancelOrder'; unitId: number }
  | { type: 'foundCity'; unitId: number }
  | { type: 'work'; unitId: number; kind: WorkId }
  /** Arbeiter suchen sich Arbeit, Pioniere bauen nacheinander alle geplanten Straßen. */
  | { type: 'automate'; unitId: number }
  /** Baut von hier oder von `from` bis zum Ziel eine Straße, Eisenbahn oder Autobahn. */
  /** Bergmine auf dem Gebirge `target`. */
  | { type: 'dig'; unitId: number; target: number }
  | { type: 'buildRoad'; unitId: number; target: number; from?: number; direct?: true; way?: WayId }
  | { type: 'explore'; unitId: number }
  /** Schiff fährt von selbst einmal um die Welt. */
  | { type: 'circle'; unitId: number }
  /** Zieht in eine eigene Stadt und verschanzt sich dort als Besatzung. */
  | { type: 'station'; unitId: number; target: number }
  /** Greift ein Feld an und zieht vorher in Reichweite. */
  | { type: 'attack'; unitId: number; target: number }
  | { type: 'promote'; unitId: number; promotion: PromotionId }
  /** Rüstet eine veraltete Einheit im eigenen Gebiet gegen Gold um. */
  | { type: 'upgrade'; unitId: number };

type CityCommand =
  | { type: 'setBuild'; cityId: number; item: BuildId }
  /** Ersetzt die Liste der Aufträge, die auf den laufenden folgen. */
  | { type: 'setQueue'; cityId: number; items: BuildId[] }
  /** Lässt die Stadt selbst entscheiden, mit `all` gleich alle eigenen Städte. */
  | { type: 'autoBuild'; cityId: number; on: boolean; all?: true }
  | { type: 'buy'; cityId: number }
  | { type: 'setFocus'; cityId: number; focus: Focus }
  | { type: 'toggleTile'; cityId: number; tile: number }
  | { type: 'cityAttack'; cityId: number; target: number }
  | { type: 'openRoute'; cityId: number; to: number }
  /** Löst den Handelsweg der Stadt auf, etwa für einen besseren Partner. */
  | { type: 'closeRoute'; cityId: number };

type DiplomacyCommand =
  | { type: 'declareWar'; on: number }
  /** Bietet Frieden an oder nimmt ein Angebot an. Nicht angenommene Angebote verfallen am Rundenende. */
  | { type: 'makePeace'; with: number }
  /** Schlägt einen Vertrag vor. Computervölker antworten sofort. */
  | { type: 'propose'; with: number; deal: Deal }
  /** Antwort auf ein Angebot von `with`. */
  | { type: 'answer'; with: number; accept: boolean }
  /** Kündigt Bündnis und Durchzug. */
  | { type: 'endPact'; with: number };

type SpyCommand =
  /** Schickt einen Spion in eine fremde Stadt oder ändert dort seinen Auftrag. */
  | { type: 'sendSpy'; spyId: number; cityId: number; mission: MissionId }
  | { type: 'recallSpy'; spyId: number };

export type Command = UnitCommand | CityCommand | DiplomacyCommand | { type: 'setResearch'; tech: TechId }
  /** Bezahlt den Rest der laufenden Forschung. Sie ist am Rundenende fertig. */
  | { type: 'buyResearch' }
  | SpyCommand | { type: 'upgradeAll' } | { type: 'revealMap' } | { type: 'endTurn' }
  /** Gibt in einer gemeinsamen Partie das eigene Volk an den Computer ab. */
  | { type: 'retire' };

export type CommandResult =
  | { ok: true; state: GameState; events: GameEvent[] }
  | { ok: false; reason: string };

/**
 * Einziger Weg, einen Spielstand zu verändern. Der übergebene Stand bleibt unberührt,
 * dadurch kann die Oberfläche Züge zurücknehmen, indem sie den alten Stand behält.
 */
export function applyCommand(prev: GameState, player: number, cmd: Command): CommandResult {
  if (prev.outcome) return { ok: false, reason: 'Die Partie ist beendet.' };
  const state = structuredClone(prev);
  const events: GameEvent[] = [];
  const reason = cmd.type === 'endTurn' ? endTurn(state, player, events) : perform(state, player, cmd, events);
  if (reason !== null) return { ok: false, reason };
  if (cmd.type !== 'skipUnit' && 'unitId' in cmd) updateContacts(state, events);
  recordDeeds(state, events, prev.turn);
  if (state.outcome) events.push({ type: 'gameOver' });
  return { ok: true, state, events };
}

/** Lässt den Computer eine ganze Runde für den Spieler ziehen. Grundlage der Simulationen. */
export function playAutomatically(prev: GameState, player: number): { state: GameState; events: GameEvent[] } {
  const state = structuredClone(prev);
  const events: GameEvent[] = [];
  playTurn(state, player, events, (cmd) => perform(state, player, cmd, events) === null);
  if (!state.outcome) endTurn(state, player, events);
  recordDeeds(state, events, prev.turn);
  return { state, events };
}

/** Beendet die Runde für alle: Städte feuern, die Computervölker ziehen, dann werden die Erträge verrechnet. */
function endTurn(state: GameState, player: number, events: GameEvent[]): null {
  // Was ein Mensch in dieser Runde einem anderen anbietet, sieht der vielleicht erst in der nächsten.
  state.offers = state.offers.filter((o) => isHuman(state, o.by) && o.turn === state.turn);
  for (const p of new Set([player, ...state.humans])) autoFire(state, p, events);
  state.players.forEach((_, p) => {
    if (p === player || isHuman(state, p) || state.outcome || !isAlive(state, p)) return;
    playTurn(state, p, events, (cmd) => perform(state, p, cmd, events) === null);
    if (!state.outcome) autoFire(state, p, events);
  });
  if (!state.outcome) settleTurn(state, events);
  updateContacts(state, events);
  return null;
}

/** Führt den Befehl unmittelbar am Spielstand aus oder liefert den Grund der Ablehnung, ohne etwas zu ändern. */
function perform(state: GameState, player: number, cmd: Exclude<Command, { type: 'endTurn' }>, events: GameEvent[]): string | null {
  if (cmd.type === 'revealMap') {
    state.players[player]!.explored.fill(1);
    return null;
  }
  if (cmd.type === 'retire') {
    if (state.humans.length < 2 || !isHuman(state, player)) return 'Das geht nur in gemeinsamen Partien.';
    state.humans = state.humans.filter((p) => p !== player);
    state.offers = state.offers.filter((o) => o.by !== player && o.to !== player);
    return null;
  }
  if (cmd.type === 'upgradeAll') return upgradeAll(state, player, events);
  if (cmd.type === 'declareWar') {
    const obstacle = warObstacle(state, player, cmd.on);
    if (!obstacle) declareWar(state, player, cmd.on, events);
    return obstacle;
  }
  if (cmd.type === 'makePeace') {
    if (!relation(state, player, cmd.with)?.war) return 'Es herrscht kein Krieg.';
    const offered = hasOffered(state, cmd.with, player);
    if (isHuman(state, cmd.with) && !offered) {
      // Ein Mensch entscheidet selbst.
      if (!hasOffered(state, player, cmd.with)) state.offers.push({ by: player, to: cmd.with, turn: state.turn });
      return null;
    }
    if (!offered && !wantsPeace(state, cmd.with, player)) return `Die ${CIVS[state.players[cmd.with]!.civ].people} lehnen ab.`;
    makePeace(state, player, cmd.with, events);
    return null;
  }
  if (cmd.type === 'propose') return state.players[cmd.with] && cmd.with !== player ? propose(state, player, cmd.with, cmd.deal, events) : 'Dieses Volk gibt es nicht.';
  if (cmd.type === 'answer') return answer(state, player, cmd.with, cmd.accept, events);
  if (cmd.type === 'endPact') return endPact(state, player, cmd.with, events);
  if (cmd.type === 'setResearch') {
    if (!canResearch(state, player, cmd.tech)) return 'Dafür fehlen noch Voraussetzungen.';
    state.players[player]!.research = cmd.tech;
    return null;
  }
  if (cmd.type === 'buyResearch') {
    const p = state.players[player]!;
    if (!p.research) return 'Wähle zuerst eine Forschung.';
    const price = researchPrice(state, player);
    if (price === null) return 'Diese Forschung ist nächste Runde ohnehin fertig.';
    if (p.gold < price) return 'Dafür reicht das Gold nicht.';
    p.gold -= price;
    p.science = techCost(p, p.research);
    return null;
  }
  if ('spyId' in cmd) {
    const spy = state.spies.find((s) => s.id === cmd.spyId && s.owner === player);
    if (!spy) return 'Dieser Spion gehört dir nicht.';
    if (cmd.type === 'recallSpy') {
      callHome(spy);
      return null;
    }
    const city = state.cities.find((c) => c.id === cmd.cityId);
    return city ? sendSpy(state, spy, city, cmd.mission) : 'Diese Stadt gibt es nicht.';
  }
  if ('cityId' in cmd) {
    const city = state.cities.find((c) => c.id === cmd.cityId);
    return city?.owner === player ? runCity(state, city, cmd, events) : 'Diese Stadt gehört dir nicht.';
  }
  const unit = state.units.find((u) => u.id === cmd.unitId);
  return unit?.owner === player ? runUnit(state, unit, cmd, events) : 'Diese Einheit gehört dir nicht.';
}

function runUnit(state: GameState, unit: Unit, cmd: UnitCommand, events: GameEvent[]): string | null {
  switch (cmd.type) {
    case 'moveUnit':
      if (isAir(unit.type)) return rebase(state, unit, cmd.target, events);
      if (!state.map.tiles[cmd.target] || !findPath(state, unit, cmd.target)) return 'Dorthin führt kein Weg.';
      clearOrders(unit);
      unit.goto = cmd.target;
      march(state, unit, events);
      return null;
    case 'land': {
      const obstacle = cmd.target === undefined ? null : landingObstacle(state, unit, cmd.target);
      if (obstacle) return obstacle;
      const plan = landingPlan(state, unit, cmd.target);
      if (cmd.target !== undefined && plan[0]?.tile !== cmd.target) {
        clearOrders(unit);
        unit.task = { kind: 'land', tile: cmd.target };
        runOrders(state, unit, events);
        return null;
      }
      if (!plan.length) return 'Hier kann niemand an Land gehen.';
      disembark(state, plan, events);
      return null;
    }
    case 'skipUnit':
      unit.skipped = true;
      return null;
    case 'restUnit':
      clearOrders(unit);
      unit.resting = true;
      return null;
    case 'cancelOrder':
      clearOrders(unit);
      return null;
    case 'attack':
      return attack(state, unit, cmd.target, events);
    case 'promote':
      if (openPromotions(unit) <= 0 || unit.promotions.includes(cmd.promotion)) return 'Diese Beförderung ist nicht möglich.';
      unit.promotions.push(cmd.promotion);
      return null;
    case 'upgrade':
      return upgradeUnit(state, unit, events);
    case 'foundCity':
      return foundCity(state, unit, events);
    case 'work':
      if (unit.type !== 'worker' && unit.type !== 'pioneer') return 'Das können nur Arbeiter und Pioniere.';
      if (unit.moves <= 0) return `${unit.type === 'worker' ? 'Der Arbeiter' : 'Der Pionier'} ist für diese Runde erschöpft.`;
      if (!openWorks(state, unit).includes(cmd.kind)) return 'Das geht auf diesem Feld nicht.';
      clearOrders(unit);
      startWork(unit, cmd.kind);
      return null;
    case 'automate':
      if (unit.type !== 'worker' && unit.type !== 'pioneer') return 'Das können nur Arbeiter und Pioniere.';
      if (unit.type === 'pioneer' && !nextRoad(state, unit.owner)) return 'Zurzeit fehlt keine wichtige Straße.';
      clearOrders(unit);
      unit.auto = true;
      runOrders(state, unit, events);
      return null;
    case 'dig': {
      const obstacle = shaftObstacle(state, unit, cmd.target);
      if (obstacle) return obstacle;
      clearOrders(unit);
      unit.task = { kind: 'shaft', tile: cmd.target };
      runOrders(state, unit, events);
      return null;
    }
    case 'buildRoad': {
      const road: Road = { from: cmd.from ?? unit.pos, to: cmd.target, ...(cmd.direct ? { direct: true } : {}), ...(cmd.way ? { way: cmd.way } : {}) };
      const obstacle = roadObstacle(state, unit, road);
      if (obstacle) return obstacle;
      clearOrders(unit);
      unit.task = { kind: 'road', ...road };
      runOrders(state, unit, events);
      return null;
    }
    case 'station': {
      const city = state.cities.find((c) => c.pos === cmd.target);
      if (!needsEscort(unit.type) && unit.type !== 'settler') return 'Stationieren lassen sich nur Kampfeinheiten an Land und Siedler.';
      if (city?.owner !== unit.owner) return 'Das geht nur in eigenen Städten.';
      if (unit.pos === cmd.target) {
        clearOrders(unit);
        if (unit.type === 'settler') unit.task = { kind: 'station' };
        else unit.resting = true;
        return null;
      }
      if (!findPath(state, unit, cmd.target)) return hasRoom(state, unit.owner, cmd.target, [unit]) ? 'Dorthin führt kein Weg.' : 'In dieser Stadt ist kein Platz mehr.';
      clearOrders(unit);
      unit.goto = cmd.target;
      unit.task = { kind: 'station' };
      march(state, unit, events);
      return null;
    }
    case 'explore':
      if (!canExplore(unit)) return 'Das können nur Kundschafter und Pioniere.';
      if (suggestScouting(state, unit) === null) return 'Hier gibt es nichts mehr zu entdecken.';
      clearOrders(unit);
      unit.task = { kind: 'explore' };
      runOrders(state, unit, events);
      return null;
    case 'circle': {
      const obstacle = voyageObstacle(state, unit);
      if (obstacle) return obstacle;
      clearOrders(unit);
      unit.task = { kind: 'circle' };
      runOrders(state, unit, events);
      return null;
    }
  }
}

/** Verlegt ein Flugzeug in eine andere eigene Stadt. */
function rebase(state: GameState, unit: Unit, target: number, events: GameEvent[]): string | null {
  const obstacle = rebaseObstacle(state, unit, state.cities.find((c) => c.pos === target));
  if (obstacle) return obstacle;
  clearOrders(unit);
  const from = unit.pos;
  unit.pos = target;
  unit.moves = 0;
  unit.acted = true;
  events.push({ type: 'step', unitId: unit.id, owner: unit.owner, from, to: target, revealed: reveal(state, unit.owner, target, UNITS[unit.type].sight) });
  return null;
}

function clearOrders(unit: Unit): void {
  delete unit.task;
  unit.goto = null;
  unit.skipped = unit.resting = unit.auto = false;
  unit.work = null;
  unit.dug = 0;
}

function foundCity(state: GameState, unit: Unit, events: GameEvent[]): string | null {
  if (unit.type !== 'settler') return 'Nur Siedler gründen Städte.';
  if (unit.moves <= 0) return 'Der Siedler ist für diese Runde erschöpft.';
  const obstacle = foundingObstacle(state, unit.owner, unit.pos);
  if (obstacle) return obstacle;

  const player = state.players[unit.owner]!;
  const names = CIVS[player.civ].cities;
  const n = player.founded++;
  const round = Math.floor(n / names.length);
  const city: City = {
    id: state.nextId++, owner: unit.owner, pos: unit.pos, pop: 1, food: 0, production: 0,
    name: names[n % names.length]! + (round ? ` ${round + 1}` : ''),
    build: null, buildings: state.cities.some((c) => c.owner === unit.owner) ? [] : ['palace'],
    focus: 'balanced', locked: [], border: 0, claimed: 0, hp: 200, fired: false, hit: false, capitalOf: n === 0 ? unit.owner : null,
    founder: unit.owner, taken: null, restless: false,
  };
  state.cities.push(city);
  const center = state.map.tiles[unit.pos]!;
  delete center.forest;
  delete center.improvement;
  delete center.fort;
  center.road = true;
  center.city = city.id;
  const area = withinRange(state.map, unit.pos, 1);
  for (const i of area) state.map.tiles[i]!.city ??= city.id;
  reveal(state, unit.owner, unit.pos, CITY_SIGHT);
  markExplored(state, unit.owner, area);
  state.units = state.units.filter((u) => u.id !== unit.id);
  events.push({ type: 'cityFounded', cityId: city.id });
  return null;
}

function runCity(state: GameState, city: City, cmd: CityCommand, events: GameEvent[]): string | null {
  switch (cmd.type) {
    case 'setBuild': {
      const obstacle = buildObstacle(state, city, cmd.item);
      if (obstacle) return `Nicht möglich: ${obstacle}.`;
      if (isGoal(cmd.item) && city.build !== cmd.item) announceGoal(state, city, events);
      city.build = cmd.item;
      dropQueued(city, cmd.item);
      return null;
    }
    case 'setQueue':
      return setQueue(state, city, cmd.items);
    case 'autoBuild': {
      for (const c of cmd.all ? state.cities.filter((x) => x.owner === city.owner) : [city]) {
        if (cmd.on) c.auto = true;
        else delete c.auto;
        continueBuild(state, c);
      }
      return null;
    }
    case 'buy': {
      const price = buyPrice(state, city);
      const player = state.players[city.owner]!;
      if (price === null) return 'Das lässt sich nicht kaufen.';
      if (player.gold < price) return 'Dafür reicht das Gold nicht.';
      player.gold -= price;
      city.production = buildCost(state, city, city.build!);
      return null;
    }
    case 'cityAttack':
      return cityAttack(state, city, cmd.target, events);
    case 'openRoute':
      return openRoute(state, city, cmd.to, events);
    case 'closeRoute':
      if (!routeOf(state, city)) return 'Diese Stadt hat keinen Handelsweg.';
      state.routes = state.routes.filter((r) => r.city !== city.id);
      return null;
    case 'setFocus':
      city.focus = cmd.focus;
      return null;
    case 'toggleTile': {
      if (city.locked.includes(cmd.tile)) {
        city.locked = city.locked.filter((i) => i !== cmd.tile);
        return null;
      }
      if (!workableTiles(state, city).includes(cmd.tile)) return 'Dieses Feld kann die Stadt nicht bearbeiten.';
      // Mehr Felder als Einwohner geht nicht, das älteste wird wieder frei.
      city.locked = [...city.locked, cmd.tile].slice(-inhabitants(state, city));
      return null;
    }
  }
}

/** Der Bau der Sternwarte oder Weltausstellung bleibt nicht geheim: Alle erfahren davon und kennen den Ort. */
function announceGoal(state: GameState, city: City, events: GameEvent[]): void {
  events.push({ type: 'goalStarted', player: city.owner, cityId: city.id });
  state.players.forEach((_, p) => {
    if (p === city.owner) return;
    markExplored(state, p, withinRange(state.map, city.pos, 1));
    const r = relation(state, p, city.owner)!;
    if (r.met) return;
    r.met = true;
    events.push({ type: 'met', a: r.a, b: r.b });
  });
}
