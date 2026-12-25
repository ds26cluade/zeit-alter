import { expect, test } from 'vitest';
import { suggestBuild, suggestResearch } from '../src/ai/advisor';
import { BUILD_IDS, buildDef } from '../src/data/buildings';
import { ERAS, TECHS, TECH_IDS } from '../src/data/techs';
import { LENGTHS } from '../src/data/lengths';
import type { LengthId } from '../src/data/lengths';
import type { TechId } from '../src/data/techs';
import { UNITS } from '../src/data/units';
import type { UnitTypeId } from '../src/data/units';
import { buildObstacle } from '../src/engine/city';
import { cityStrength } from '../src/engine/combat';
import { applyCommand } from '../src/engine/commands';
import type { Command, GameEvent } from '../src/engine/commands';
import { newGame } from '../src/engine/newGame';
import { canResearch, researchOptions } from '../src/engine/research';
import { lastTurn } from '../src/engine/state';
import type { GameState } from '../src/engine/state';
import { addUnit } from '../src/engine/units';
import { successors, upgradeAllOption, upgradeObstacle, upgradeOption } from '../src/engine/upgrade';
import { parseSave } from '../src/engine/validate';

const early = TECH_IDS.filter((t) => TECHS[t].era < 3);
const run = (s: GameState, cmd: Command, player = 0): { state: GameState; events: GameEvent[] } => {
  const r = applyCommand(s, player, cmd);
  if (!r.ok) throw new Error(r.reason);
  return r;
};
/** Partie mit gegründeter Hauptstadt und den genannten Technologien. */
function founded(length: LengthId, techs: TechId[], rivals = 0): GameState {
  const s = newGame(9, { civ: 'greece', rivals, length });
  const settler = s.units.find((u) => u.owner === 0 && u.type === 'settler')!;
  const { state } = run(s, { type: 'foundCity', unitId: settler.id });
  state.players[0]!.techs = [...techs];
  state.players[0]!.gold = 500;
  return state;
}
const put = (s: GameState, type: UnitTypeId, pos = s.cities[0]!.pos) => {
  s.units = s.units.filter((u) => u.pos !== pos);
  return addUnit(s, type, 0, pos);
};

test('jede Technologie ist erreichbar, jede bringt etwas, und Voraussetzungen stammen nie aus späteren Zeitaltern', () => {
  const known = new Set<TechId>(['ackerbau']);
  for (let k = 0; k < TECH_IDS.length; k++) for (const t of TECH_IDS) if (TECHS[t].needs.every((n) => known.has(n))) known.add(t);
  expect(known.size).toBe(TECH_IDS.length);
  for (const t of TECH_IDS) {
    for (const n of TECHS[t].needs) expect(TECHS[n].era).toBeLessThanOrEqual(TECHS[t].era);
    if (TECHS[t].era >= 3) expect(BUILD_IDS.some((b) => buildDef(b).tech === t), t).toBe(true);
  }
  expect(new Set(TECH_IDS.map((t) => TECHS[t].era)).size).toBe(ERAS.length);
});

const industrial = TECH_IDS.filter((t) => TECHS[t].era < 5);

test('kurze Partien enden im Mittelalter, lange und epische führen weiter', () => {
  const [short, long] = [founded('short', early), founded('long', early)];
  expect(researchOptions(short, 0)).toEqual([]);
  expect(canResearch(short, 0, 'buchdruck')).toBe(false);
  expect(suggestResearch(short, 0)).toBeNull();
  expect(researchOptions(long, 0)).toEqual(['buchdruck', 'schiesspulver', 'bankwesen', 'hochseefahrt']);
  expect(suggestResearch(long, 0)).toBe('buchdruck');
  expect(researchOptions(founded('long', industrial), 0)).toEqual([]);
  const epic = founded('epic', industrial);
  expect(researchOptions(epic, 0)).toEqual(['massenproduktion', 'chemie', 'rundfunk', 'verbrennungsmotor']);
  expect(suggestResearch(epic, 0)).toBe('massenproduktion');
  expect([short, long, epic].map(lastTurn)).toEqual([150, 220, 300]);
});

test('jede Länge hat ihr eigenes Ziel', () => {
  const [short, long, epic] = [founded('short', TECH_IDS), founded('long', TECH_IDS), founded('epic', TECH_IDS)];
  const possible = (s: GameState) => (['observatory', 'exhibition', 'moonlanding', 'academy', 'powerplant'] as const).filter((id) => buildObstacle(s, s.cities[0]!, id) === null);
  expect(possible(short)).toEqual(['observatory']);
  expect(possible(long)).toEqual(['exhibition', 'academy']);
  expect(possible(epic)).toEqual(['moonlanding', 'academy', 'powerplant']);
  expect(suggestBuild(long, long.cities[0]!)).toBe('exhibition');
  expect(suggestBuild(epic, epic.cities[0]!)).toBe('moonlanding');
});

test('die Mondlandung gewinnt eine epische Partie', () => {
  const s = founded('epic', TECH_IDS, 1);
  const { state } = run(s, { type: 'setBuild', cityId: s.cities[0]!.id, item: 'moonlanding' });
  state.cities[0]!.production = 9000;
  expect(run(state, { type: 'endTurn' }).state.outcome).toEqual({ reason: 'science', player: 0 });
});

test('Satelliten decken die ganze Karte auf', () => {
  const s = founded('epic', TECH_IDS.filter((t) => !['satelliten', 'raumfahrt'].includes(t)));
  Object.assign(s.players[0]!, { research: 'satelliten', science: 99999 });
  expect(s.players[0]!.explored).toContain(0);
  expect(run(s, { type: 'endTurn' }).state.players[0]!.explored).not.toContain(0);
});

test('in jeder Partielänge bringt jede erreichbare spätere Technologie etwas', () => {
  for (const length of ['long', 'epic'] as const) for (const t of TECH_IDS.filter((x) => TECHS[x].era >= 3 && TECHS[x].era < LENGTHS[length].eras)) {
    expect(BUILD_IDS.some((b) => buildDef(b).tech === t && (buildDef(b).only?.includes(length) ?? true)), `${length} ${t}`).toBe(true);
  }
});

test('die Weltausstellung wird angekündigt und gewinnt die Partie', () => {
  const s = founded('long', TECH_IDS, 1);
  const r = run(s, { type: 'setBuild', cityId: s.cities[0]!.id, item: 'exhibition' });
  expect(r.events).toContainEqual({ type: 'goalStarted', player: 0, cityId: s.cities[0]!.id });
  const again = applyCommand(r.state, 0, { type: 'buy', cityId: s.cities[0]!.id });
  expect(again.ok).toBe(false);
  r.state.cities[0]!.production = 5000;
  expect(run(r.state, { type: 'endTurn' }).state.outcome).toEqual({ reason: 'science', player: 0 });
});

test('Modernisieren rüstet auf die beste verfügbare Fassung um und behält Leben und Erfahrung', () => {
  const s = founded('long', [...early, 'schiesspulver']);
  const u = put(s, 'warrior');
  Object.assign(u, { hp: 60, xp: 20, promotions: ['attack'] });
  const { price } = upgradeOption(s, u)!;
  expect(price).toBe(10 + 2 * (UNITS.musketeer.cost - UNITS.warrior.cost));
  const r = run(s, { type: 'upgrade', unitId: u.id });
  expect(r.state.units.find((x) => x.id === u.id)).toMatchObject({ type: 'musketeer', hp: 60, xp: 20, promotions: ['attack'], moves: 0 });
  expect(r.state.players[0]!.gold).toBe(500 - price);
  expect(r.events).toContainEqual({ type: 'upgraded', unitId: u.id, owner: 0, from: 'warrior', to: 'musketeer' });
});

test('Alle modernisieren kostet je Einheit und Zeitalter, auch für Einheiten in der Fremde und nach ihrem Zug', () => {
  const s = founded('long', [...early, 'schiesspulver']);
  s.units = [];
  s.players[0]!.gold = 1000;
  for (let n = 0; n < 4; n++) addUnit(s, 'spearman', 0, s.cities[0]!.pos);
  const far = put(s, 'warrior', s.map.tiles.findIndex((t) => t.terrain === 'grass' && t.city === undefined));
  Object.assign(far, { moves: 0, hp: 40, xp: 20, promotions: ['attack'] });
  const foreign = addUnit(s, 'warrior', 0, s.cities[0]!.pos);
  foreign.owner = 1;
  const settler = addUnit(s, 'settler', 0, s.cities[0]!.pos);
  // Musketiere gehören zur Renaissance, dem dritten Zeitalter nach der Antike.
  expect(upgradeAllOption(s, 0)).toMatchObject({ price: 5 * 75, single: 4 * 130 + 150 });
  const r = run(s, { type: 'upgradeAll' });
  const type = (id: number) => r.state.units.find((u) => u.id === id)!.type;
  expect(r.state.players[0]!.gold).toBe(625);
  expect(r.state.units.find((u) => u.id === far.id)).toMatchObject({ type: 'musketeer', hp: 40, xp: 20, promotions: ['attack'], moves: 0 });
  expect([type(foreign.id), type(settler.id)]).toEqual(['warrior', 'settler']);
  expect(r.events.filter((e) => e.type === 'upgraded')).toHaveLength(5);
  const again = applyCommand(r.state, 0, { type: 'upgradeAll' });
  expect(!again.ok && again.reason).toMatch(/neuesten Stand/);
  s.players[0]!.gold = 374;
  const poor = applyCommand(s, 0, { type: 'upgradeAll' });
  expect(!poor.ok && poor.reason).toMatch(/Gold/);
});

test('Alle modernisieren ist nie teurer als einzeln', () => {
  const s = founded('long', [...early, 'schiesspulver', 'waffentechnik']);
  s.units = [];
  // Schützen gehören zum vierten Zeitalter nach der Antike und kosten zusammen je 100 Gold.
  const [gun, bow] = ['musketeer', 'crossbow'].map((t) => addUnit(s, t as UnitTypeId, 0, s.cities[0]!.pos));
  for (const u of [gun!, bow!]) {
    s.units = [u];
    expect(upgradeAllOption(s, 0)!.price).toBeLessThanOrEqual(upgradeOption(s, u)!.price);
  }
  s.units = [gun!, bow!];
  expect(upgradeAllOption(s, 0)!.price).toBe(200);
});

test('Modernisieren braucht Technik, Vorkommen, Gold, eigenes Gebiet und volle Bewegung', () => {
  const s = founded('long', ['ackerbau']);
  s.map.tiles.forEach((t) => delete t.resource);
  const u = put(s, 'warrior');
  expect(upgradeOption(s, u)).toBeNull();
  // Schwertkämpfer brauchen Eisen im eigenen Gebiet.
  s.players[0]!.techs = [...early];
  expect(upgradeOption(s, u)).toBeNull();
  s.map.tiles[u.pos]!.resource = 'iron';
  expect(upgradeOption(s, u)?.to).toBe('swordsman');
  expect(upgradeObstacle(s, u)).toBeNull();
  u.moves = 1;
  expect(upgradeObstacle(s, u)).toMatch(/schon gehandelt/);
  u.moves = 2;
  const away = s.map.tiles.findIndex((t) => t.terrain === 'grass' && t.city === undefined);
  expect(upgradeObstacle(s, put(s, 'warrior', away))).toMatch(/eigenen Gebiet/);
  s.players[0]!.gold = 5;
  const poor = applyCommand(s, 0, { type: 'upgrade', unitId: u.id });
  expect(!poor.ok && poor.reason).toMatch(/Gold/);
});

test('spätere Fassungen sind immer stärker und teurer', () => {
  for (const id of Object.keys(UNITS) as UnitTypeId[]) {
    const might = (t: UnitTypeId) => Math.max(UNITS[t].strength, UNITS[t].ranged ?? 0);
    for (const next of successors(id)) {
      expect(might(next), `${id} zu ${next}`).toBeGreaterThan(might(id));
      expect(UNITS[next].cost).toBeGreaterThan(UNITS[id].cost);
      expect(!!UNITS[next].ship).toBe(!!UNITS[id].ship);
    }
  }
});

test('Städte halten mit den stärkeren Waffen Schritt', () => {
  const [old, modern] = [founded('long', early), founded('long', TECH_IDS)];
  for (const s of [old, modern]) s.units = [];
  expect(cityStrength(old, old.cities[0]!)).toBe(13 + early.length);
  expect(cityStrength(modern, modern.cities[0]!)).toBe(13 + early.length + 2 * (TECH_IDS.length - early.length));
});

test('Spielstände vor den neuen Zeitaltern laufen als kurze Partie weiter', () => {
  const now = newGame(9, { civ: 'greece', rivals: 2 });
  expect(now.length).toBe('short');
  const { length: _, ...old } = now;
  expect(parseSave(JSON.stringify({ ...old, version: 6 }))).toEqual(now);
  expect(parseSave(JSON.stringify({ ...now, length: 'endlos' }))).toBeNull();
});
