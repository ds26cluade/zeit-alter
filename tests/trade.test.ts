import { expect, test } from 'vitest';
import type { UnitTypeId } from '../src/data/units';
import { suggestEscort, suggestRaid, suggestRoute } from '../src/ai/advisor';
import { cityYields } from '../src/engine/city';
import { applyCommand } from '../src/engine/commands';
import type { Command, GameEvent } from '../src/engine/commands';
import { newGame } from '../src/engine/newGame';
import { SAVE_VERSION } from '../src/engine/state';
import type { GameState } from '../src/engine/state';
import { ESCORT_GOLD, ROUTE_COST, raiderOf, routeOptions, routeYield, tradeGold } from '../src/engine/trade';
import { addUnit } from '../src/engine/units';
import { parseSave } from '../src/engine/validate';

const W = 24;
const at = (row: number, col: number) => row * W + col;

/** Drei Städte in Zeile 3: Rom (Spalte 3) und Zweitstadt (7) an Land, Ägypten (17) jenseits einer Meerenge (Spalten 10 bis 13). Gebirge trennt die Rückseite. */
function world({ sail = true, met = true }: { sail?: boolean; met?: boolean } = {}): GameState {
  const tiles = Array.from({ length: W * 7 }, (_, i) => ({ terrain: i % W === 0 ? ('mountain' as const) : i % W >= 10 && i % W <= 13 ? ('coast' as const) : ('grass' as const) }));
  const s: GameState = {
    version: SAVE_VERSION, difficulty: 'normal', world: 'islands', length: 'short', seed: 0, rng: 5, turn: 30, nextId: 1, units: [], cities: [], routes: [], spies: [], offers: [], humans: [0], outcome: null,
    map: { width: W, height: 7, tiles },
    relations: [{ a: 0, b: 1, met, war: false, since: 20, truce: 0 }],
    players: (['rome', 'egypt'] as const).map((civ) => ({
      civ, techs: sail ? ['toepferei', 'seefahrt'] : [], research: null, science: 0, gold: 100, founded: 0, explored: tiles.map(() => 1),
    })),
  };
  for (const [owner, col] of [[0, 3], [0, 7], [1, 17]] as const) {
    const u = addUnit(s, 'settler', owner, at(3, col));
    Object.assign(s, run(s, { type: 'foundCity', unitId: u.id }, owner).state);
  }
  for (const c of s.cities) c.buildings.push('market');
  return s;
}
function run(s: GameState, cmd: Command, player = 0): { state: GameState; events: GameEvent[] } {
  const r = applyCommand(s, player, cmd);
  if (!r.ok) throw new Error(r.reason);
  return r;
}
const put = (s: GameState, type: UnitTypeId, owner: number, pos: number) => addUnit(s, type, owner, pos);
/** Rom handelt mit der ägyptischen Stadt. */
const trading = () => {
  const s = world();
  return run(s, { type: 'openRoute', cityId: s.cities[0]!.id, to: s.cities[2]!.id }).state;
};

test('ein Handelsweg kostet einmal Gold und bringt beiden Städten jede Runde etwas', () => {
  const before = world();
  const s = trading();
  expect(s.players[0]!.gold).toBe(100 - ROUTE_COST);
  // 14 Felder: 1 Grundertrag, 2 für die Strecke, 2 für den fremden Partner.
  expect(routeYield(s, s.routes[0]!)).toEqual({ gold: 5, partner: 2 });
  expect(tradeGold(s, s.cities[0]!)).toBe(5);
  expect(tradeGold(s, s.cities[2]!)).toBe(2);
  expect(cityYields(s, s.cities[0]!).gold).toBeGreaterThan(cityYields(before, before.cities[0]!).gold);
});

test('Partner sind bekannte Städte in Reichweite, fremde und ferne lohnen mehr', () => {
  const s = world();
  const [rome, second, egypt] = s.cities as [typeof s.cities[0], typeof s.cities[0], typeof s.cities[0]];
  expect(routeOptions(s, rome!).map((o) => o.to.id)).toEqual([egypt!.id, second!.id]);
  // Ohne Seefahrt, Bekanntschaft oder Kenntnis des Weges bleibt nur die eigene Stadt.
  for (const other of [world({ sail: false }), world({ met: false })]) expect(routeOptions(other, other.cities[0]!).map((o) => o.to.id)).toEqual([second!.id]);
  s.players[0]!.explored = s.players[0]!.explored.map((_, i) => (i % W < 11 ? 1 : 0));
  expect(routeOptions(s, rome!).map((o) => o.to.id)).toEqual([second!.id]);
});

test('vorgeschlagen wird nur ein Weg, der sich bald bezahlt macht', () => {
  const s = world();
  expect(suggestRoute(s, s.cities[0]!)?.to.id).toBe(s.cities[2]!.id);
  // Nur 4 Felder bis zur eigenen Nachbarstadt: möglich, aber kein Vorschlag.
  const near = world({ sail: false });
  expect(routeOptions(near, near.cities[0]!)).toHaveLength(1);
  expect(suggestRoute(near, near.cities[0]!)).toBeNull();
  s.turn = 145;
  expect(suggestRoute(s, s.cities[0]!)).toBeNull();
});

test('ohne Markt oder Hafen, doppelt oder ohne Gold geht es nicht', () => {
  const s = world();
  const [rome, second, egypt] = s.cities.map((c) => c.id) as [number, number, number];
  const refuse = (state: GameState, cityId: number, to: number) => {
    const r = applyCommand(state, 0, { type: 'openRoute', cityId, to });
    return r.ok ? 'angenommen' : r.reason;
  };
  const poor = structuredClone(s);
  poor.players[0]!.gold = ROUTE_COST - 1;
  expect(refuse(poor, rome, egypt)).toMatch(/Gold/);
  const plain = structuredClone(s);
  plain.cities[0]!.buildings = ['palace'];
  expect(refuse(plain, rome, egypt)).toMatch(/Markt oder einen Hafen/);
  const once = run(s, { type: 'openRoute', cityId: rome, to: second }).state;
  expect(refuse(once, rome, egypt)).toMatch(/schon einen/);
  // Dieselbe Strecke zwischen eigenen Städten zählt nicht zweimal.
  expect(refuse(once, second, rome)).toMatch(/kein Handelsweg/);
  const closed = run(once, { type: 'closeRoute', cityId: rome }).state;
  expect(closed.routes).toEqual([]);
  expect(refuse(closed, rome, egypt)).toBe('angenommen');
});

test('ein Geleitschiff bringt Gold, der Vorschlag führt es auf den Seeweg', () => {
  let s = trading();
  const ship = put(s, 'galley', 0, at(0, 11));
  expect(routeYield(s, s.routes[0]!).gold).toBe(5);
  const post = suggestEscort(s, ship)!;
  expect(s.routes[0]!.path).toContain(post);
  s = run(s, { type: 'moveUnit', unitId: ship.id, target: post }).state;
  expect(routeYield(s, s.routes[0]!).gold).toBe(5 + ESCORT_GOLD);
  // Es bleibt dort, ein zweites wird nicht gebraucht.
  expect(suggestEscort(s, s.units[0]!)).toBe(post);
  expect(suggestEscort(s, put(s, 'galley', 0, at(6, 11)))).toBeNull();
});

test('Krieg beendet den Handel miteinander, nicht den innerhalb eines Volkes', () => {
  let s = trading();
  s = run(s, { type: 'openRoute', cityId: s.cities[1]!.id, to: s.cities[0]!.id }).state;
  const r = run(s, { type: 'declareWar', on: 1 });
  expect(r.state.routes.map((x) => x.city)).toEqual([s.cities[1]!.id]);
  expect(r.events).toContainEqual({ type: 'routeClosed', owner: 0, cityId: s.cities[0]!.id, to: s.cities[2]!.id, reason: 'war' });
});

test('auf einem feindlichen Handelsweg fließt das Gold an den Plünderer, bis er geht oder ein Geleitschiff kommt', () => {
  let s = world();
  s = run(s, { type: 'openRoute', cityId: s.cities[0]!.id, to: s.cities[1]!.id }).state;
  s = run(s, { type: 'declareWar', on: 1 }).state;
  const lane = s.routes[0]!.path[1]!;
  // Eine Kogge gäbe es hier nicht, der Weg führt nur über Land.
  const raider = put(s, 'warrior', 1, lane);
  // Hier geht es um die Plünderung, nicht darum, wohin das Computervolk ihn sonst schickte.
  raider.moves = 0;
  for (const c of s.cities) c.fired = true;
  const { gold, partner } = { gold: 1, partner: 0 };
  expect(raiderOf(s, s.routes[0]!)?.id).toBe(raider.id);
  expect(routeYield(s, s.routes[0]!)).toEqual({ gold: 0, partner: 0 });
  const free = structuredClone(s);
  free.units = [];
  expect(routeYield(free, free.routes[0]!)).toEqual({ gold, partner });
  const r = applyCommand(s, 0, { type: 'endTurn' });
  expect(r.ok && r.events.filter((e) => e.type === 'routeRaided')).toEqual([{ type: 'routeRaided', owner: 0, by: 1, cityId: s.cities[0]!.id, to: s.cities[1]!.id }]);
  expect(r.ok && r.state.routes).toHaveLength(1);
});

test('Geleitschiffe verhindern das Plündern', () => {
  const s = trading();
  s.relations[0]!.war = true;
  const [first, second] = s.routes[0]!.path.filter((i) => s.map.tiles[i]!.terrain === 'coast');
  const enemy = put(s, 'galley', 1, first!);
  expect(raiderOf(s, s.routes[0]!)?.id).toBe(enemy.id);
  expect(suggestRaid(s, enemy)).toBe(enemy.pos);
  put(s, 'cog', 0, second!);
  expect(raiderOf(s, s.routes[0]!)).toBeUndefined();
  expect(suggestRaid(s, enemy)).toBeNull();
});

test('mit einer eroberten Stadt endet auch ihr Handel', () => {
  const s = world();
  const open = run(s, { type: 'openRoute', cityId: s.cities[0]!.id, to: s.cities[1]!.id }).state;
  open.relations[0]!.war = true;
  open.cities[1]!.hp = 1;
  const u = put(open, 'swordsman', 1, at(3, 8));
  const r = run(open, { type: 'attack', unitId: u.id, target: open.cities[1]!.pos }, 1);
  expect(r.state.cities[1]!.owner).toBe(1);
  expect(r.state.routes).toEqual([]);
});

test('Spielstände bewahren Handelswege, ältere beginnen ohne', () => {
  const s = trading();
  // Die Testkarte ist kleiner als eine echte, deshalb prüft eine echte Partie das Laden.
  const real = newGame(9, { civ: 'greece', rivals: 2 });
  const { routes: _, ...old } = real;
  expect(parseSave(JSON.stringify({ ...old, version: 5 }))).toEqual(real);
  expect(parseSave(JSON.stringify({ ...real, routes: s.routes }))).toBeNull();
});
