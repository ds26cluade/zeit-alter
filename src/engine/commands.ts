import { buildDef } from '../data/buildings';
import type { BuildId } from '../data/buildings';
import { ROMAN_CITIES } from '../data/cityNames';
import type { WorkId } from '../data/improvements';
import type { TechId } from '../data/techs';
import { CITY_SIGHT, buildObstacle, buyPrice, foundingObstacle, workableTiles } from './city';
import type { GameEvent } from './events';
import { withinRange } from './hex';
import { findPath } from './path';
import { canResearch } from './research';
import { possibleWorks } from './state';
import type { City, Focus, GameState, Unit } from './state';
import { startNextTurn } from './turn';
import { march } from './units';
import { markExplored, reveal } from './visibility';
import { runAuto, startWork } from './worker';

export type { GameEvent } from './events';

type UnitCommand =
  | { type: 'moveUnit'; unitId: number; target: number }
  | { type: 'skipUnit'; unitId: number }
  | { type: 'restUnit'; unitId: number }
  /** Hebt Marsch, Ruhe, Arbeit und Automatik auf. */
  | { type: 'cancelOrder'; unitId: number }
  | { type: 'foundCity'; unitId: number }
  | { type: 'work'; unitId: number; kind: WorkId }
  | { type: 'automate'; unitId: number };

type CityCommand =
  | { type: 'setBuild'; cityId: number; item: BuildId }
  | { type: 'buy'; cityId: number }
  | { type: 'setFocus'; cityId: number; focus: Focus }
  | { type: 'toggleTile'; cityId: number; tile: number };

export type Command = UnitCommand | CityCommand | { type: 'setResearch'; tech: TechId } | { type: 'endTurn' };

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
  const reason = run(state, player, cmd, events);
  return reason === null ? { ok: true, state, events } : { ok: false, reason };
}

/** Führt den Befehl aus oder liefert den Grund der Ablehnung. */
function run(state: GameState, player: number, cmd: Command, events: GameEvent[]): string | null {
  if (cmd.type === 'endTurn') {
    startNextTurn(state, events);
    return null;
  }
  if (cmd.type === 'setResearch') {
    const p = state.players[player]!;
    if (!canResearch(p, cmd.tech)) return 'Dafür fehlen noch Voraussetzungen.';
    p.research = cmd.tech;
    return null;
  }
  if ('cityId' in cmd) {
    const city = state.cities.find((c) => c.id === cmd.cityId);
    return city?.owner === player ? runCity(state, city, cmd) : 'Diese Stadt gehört dir nicht.';
  }
  const unit = state.units.find((u) => u.id === cmd.unitId);
  return unit?.owner === player ? runUnit(state, unit, cmd, events) : 'Diese Einheit gehört dir nicht.';
}

function runUnit(state: GameState, unit: Unit, cmd: UnitCommand, events: GameEvent[]): string | null {
  switch (cmd.type) {
    case 'moveUnit':
      if (!state.map.tiles[cmd.target] || !findPath(state, unit, cmd.target)) return 'Dorthin führt kein Weg.';
      clearOrders(unit);
      unit.goto = cmd.target;
      march(state, unit, events);
      return null;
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
    case 'foundCity':
      return foundCity(state, unit, events);
    case 'work':
      if (unit.type !== 'worker') return 'Das können nur Arbeiter.';
      if (unit.moves <= 0) return 'Der Arbeiter ist für diese Runde erschöpft.';
      if (!possibleWorks(state, unit.owner, unit.pos).includes(cmd.kind)) return 'Das geht auf diesem Feld nicht.';
      clearOrders(unit);
      startWork(unit, cmd.kind);
      return null;
    case 'automate':
      if (unit.type !== 'worker') return 'Das können nur Arbeiter.';
      clearOrders(unit);
      unit.auto = true;
      runAuto(state, unit, events);
      return null;
  }
}

function clearOrders(unit: Unit): void {
  unit.goto = null;
  unit.skipped = unit.resting = unit.auto = false;
  unit.work = null;
}

function foundCity(state: GameState, unit: Unit, events: GameEvent[]): string | null {
  if (unit.type !== 'settler') return 'Nur Siedler gründen Städte.';
  if (unit.moves <= 0) return 'Der Siedler ist für diese Runde erschöpft.';
  const obstacle = foundingObstacle(state, unit.owner, unit.pos);
  if (obstacle) return obstacle;

  const player = state.players[unit.owner]!;
  const n = player.founded++;
  const round = Math.floor(n / ROMAN_CITIES.length);
  const city: City = {
    id: state.nextId++, owner: unit.owner, pos: unit.pos, pop: 1, food: 0, production: 0,
    name: ROMAN_CITIES[n % ROMAN_CITIES.length]! + (round ? ` ${round + 1}` : ''),
    build: null, buildings: state.cities.some((c) => c.owner === unit.owner) ? [] : ['palace'],
    focus: 'balanced', locked: [], border: 0, claimed: 0,
  };
  state.cities.push(city);
  const center = state.map.tiles[unit.pos]!;
  delete center.forest;
  delete center.improvement;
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

function runCity(state: GameState, city: City, cmd: CityCommand): string | null {
  switch (cmd.type) {
    case 'setBuild': {
      const obstacle = buildObstacle(state, city, cmd.item);
      if (obstacle) return `Nicht möglich: ${obstacle}.`;
      city.build = cmd.item;
      return null;
    }
    case 'buy': {
      const price = buyPrice(city);
      const player = state.players[city.owner]!;
      if (price === null) return 'Das lässt sich nicht kaufen.';
      if (player.gold < price) return 'Dafür reicht das Gold nicht.';
      player.gold -= price;
      city.production = buildDef(city.build!).cost;
      return null;
    }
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
      city.locked = [...city.locked, cmd.tile].slice(-city.pop);
      return null;
    }
  }
}
