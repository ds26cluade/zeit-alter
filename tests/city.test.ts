import { describe, expect, test } from 'vitest';
import type { BuildId } from '../src/data/buildings';
import { assignCitizens, buildOptions, buyPrice, cityYields, growthCost, playerIncome, workableTiles } from '../src/engine/city';
import { applyCommand } from '../src/engine/commands';
import { distance } from '../src/engine/hex';
import { newGame } from '../src/engine/newGame';
import { possibleWorks } from '../src/engine/state';
import type { City, GameState } from '../src/engine/state';
import { addUnit } from '../src/engine/units';
import { parseSave } from '../src/engine/validate';
import { must } from './autoplay';

/** Hauptstadt mitten in offenem Grasland, damit Erträge vorhersagbar sind. */
function capital(): GameState {
  const s = newGame(1);
  const settler = s.units.find((u) => u.type === 'settler')!;
  settler.pos = 13 * 40 + 20;
  s.units = [settler];
  s.map.tiles = s.map.tiles.map(() => ({ terrain: 'grass' as const }));
  return must(s, { type: 'foundCity', unitId: settler.id });
}
const only = (s: GameState): City => s.cities[0]!;
const end = (s: GameState) => must(s, { type: 'endTurn' });
const refuse = (s: GameState, cmd: Parameters<typeof applyCommand>[2]) => {
  const r = applyCommand(s, 0, cmd);
  return r.ok ? null : r.reason;
};

describe('Gründung', () => {
  test('erste Stadt erhält Palast und sieben Felder, der Siedler verschwindet', () => {
    const s = capital();
    expect(only(s)).toMatchObject({ name: 'Rom', pop: 1, buildings: ['palace'] });
    expect(s.units).toHaveLength(0);
    expect(s.map.tiles.filter((t) => t.city === only(s).id)).toHaveLength(7);
  });

  test('Mindestabstand 3', () => {
    const s = capital();
    const near = addUnit(s, 'settler', 0, only(s).pos + 2);
    const far = addUnit(s, 'settler', 0, only(s).pos + 3);
    expect(refuse(s, { type: 'foundCity', unitId: near.id })).toMatch(/nah/);
    const next = must(s, { type: 'foundCity', unitId: far.id });
    expect(next.cities[1]).toMatchObject({ name: 'Ostia', buildings: [] });
  });
});

describe('Wirtschaft', () => {
  test('Erträge der Hauptstadt', () => {
    // Stadtfeld 2/1, ein Grasland 2, Palast +3 Produktion, +3 Gold, +2 Forschung, 1 Einwohner forscht mit.
    expect(cityYields(capital(), only(capital()))).toEqual({ food: 4, surplus: 2, production: 4, gold: 3, science: 3 });
  });

  test('Wachstum nach dem Füllen des Speichers', () => {
    let s = capital();
    const turns = growthCost(1) / 2;
    for (let k = 0; k < turns - 1; k++) s = end(s);
    expect(only(s).pop).toBe(1);
    s = end(s);
    expect(only(s)).toMatchObject({ pop: 2, food: 0 });
  });

  test('Hunger kostet Einwohner, aber nie den letzten', () => {
    const s = capital();
    s.map.tiles = s.map.tiles.map((t) => ({ ...t, terrain: 'desert' as const }));
    only(s).pop = 3;
    let n = s;
    for (let k = 0; k < 8; k++) n = end(n);
    expect(only(n).pop).toBe(1);
  });

  test('Bauauftrag wird fertig, Überschuss bleibt', () => {
    let s = must(capital(), { type: 'setBuild', cityId: only(capital()).id, item: 'scout' });
    for (let k = 0; k < 4; k++) s = end(s);
    expect(s.units.map((u) => u.type)).toEqual(['scout']);
    expect(only(s)).toMatchObject({ build: null, production: 1 });
  });

  test('Siedler braucht zwei Einwohner und kostet einen', () => {
    let s = capital();
    expect(refuse(s, { type: 'setBuild', cityId: only(s).id, item: 'settler' })).toMatch(/2 Einwohner/);
    only(s).pop = 2;
    only(s).production = 40;
    s = end(must(s, { type: 'setBuild', cityId: only(s).id, item: 'settler' }));
    expect(only(s).pop).toBe(1);
    expect(s.units.map((u) => u.type)).toEqual(['settler']);
  });

  test('Handel endet mit der nächsten Technologie', () => {
    let s = capital();
    s.players[0]!.science = 20;
    s = must(must(s, { type: 'setBuild', cityId: only(s).id, item: 'trade' }), { type: 'setResearch', tech: 'toepferei' });
    expect(cityYields(s, only(s))).toMatchObject({ production: 0, gold: 5 });
    expect(only(end(s)).build).toBeNull();
  });

  test('Kaufen kostet 3 Gold je fehlender Produktion', () => {
    let s = capital();
    s.players[0]!.gold = 50;
    s = must(s, { type: 'setBuild', cityId: only(s).id, item: 'scout' });
    expect(buyPrice(s, only(s))).toBe(45);
    s = must(s, { type: 'buy', cityId: only(s).id });
    expect(s.players[0]!.gold).toBe(5);
    expect(refuse(s, { type: 'buy', cityId: only(s).id })).toMatch(/nicht kaufen/);
    expect(end(s).units).toHaveLength(1);
  });

  test('Unterhalt steigt je Stadt, fehlendes Gold bremst die Forschung', () => {
    const s = capital();
    const base = playerIncome(s, 0);
    for (let k = 1; k < 4; k++) s.cities.push({ ...only(s), id: 100 + k, pos: 40 * k + 5, buildings: [] });
    s.players[0]!.gold = 0;
    const now = playerIncome(s, 0);
    expect(now.gold).toBe(base.gold - 6);
    // Drei Städte ohne Umland: je ein Gelehrter mit 3 Forschung, abzüglich 3 fehlendem Gold.
    expect(now.science).toBe(base.science + 9 - 3);
    expect(end(s).players[0]!.gold).toBe(0);
  });

  test('Einheiten mit Vorkommen erst, wenn es im Gebiet liegt', () => {
    const s = capital();
    s.players[0]!.techs.push('tierzucht', 'reiten');
    const can = (id: BuildId) => buildOptions(s, only(s)).includes(id);
    expect(can('horseman')).toBe(false);
    s.map.tiles[only(s).pos + 1]!.resource = 'horses';
    expect(can('horseman')).toBe(true);
  });
});

describe('Einwohner', () => {
  test('festgelegte Felder haben Vorrang', () => {
    let s = capital();
    const tile = workableTiles(s, only(s))[4]!;
    s.map.tiles[tile]!.terrain = 'desert';
    expect(assignCitizens(s, only(s)).tiles).not.toContain(tile);
    s = must(s, { type: 'toggleTile', cityId: only(s).id, tile });
    expect(assignCitizens(s, only(s)).tiles).toEqual([tile]);
    s = must(s, { type: 'toggleTile', cityId: only(s).id, tile });
    expect(only(s).locked).toEqual([]);
  });

  test('jeder Schwerpunkt bringt mindestens so viel vom Gewünschten wie Ausgewogen', () => {
    const s = capital();
    const kinds = ['hill', 'plains', 'grass', 'coast', 'desert', 'hill'] as const;
    workableTiles(s, only(s)).forEach((i, k) => (s.map.tiles[i]!.terrain = kinds[k]!));
    for (let pop = 1; pop <= 6; pop++) {
      const at = (focus: City['focus']) => cityYields(s, { ...only(s), pop, focus });
      const base = at('balanced');
      expect(at('growth').food).toBeGreaterThanOrEqual(base.food);
      expect(at('production').production).toBeGreaterThanOrEqual(base.production);
      expect(at('gold').gold).toBeGreaterThanOrEqual(base.gold);
      expect(at('science').science).toBeGreaterThanOrEqual(base.science);
    }
  });
});

test('Grenzen wachsen bis Umkreis 3 und nicht weiter', () => {
  let s = capital();
  only(s).buildings.push('temple');
  for (let k = 0; k < 149; k++) s = end(s);
  const area = s.map.tiles.flatMap((t, i) => (t.city === only(s).id ? [i] : []));
  expect(area.length).toBeGreaterThan(19);
  expect(area.length).toBeLessThanOrEqual(37);
  expect(Math.max(...area.map((i) => distance(s.map, only(s).pos, i)))).toBe(3);
});

describe('Arbeiter', () => {
  const withWorker = () => {
    const s = capital();
    s.players[0]!.techs.push('bergbau', 'tierzucht', 'strassenbau');
    const worker = addUnit(s, 'worker', 0, only(s).pos + 1);
    return { s, id: worker.id, tile: worker.pos };
  };

  test('Bauernhof nach vier Runden', () => {
    const w = withWorker();
    let s = must(w.s, { type: 'work', unitId: w.id, kind: 'farm' });
    for (let k = 0; k < 3; k++) s = end(s);
    expect(s.map.tiles[w.tile]!.improvement).toBeUndefined();
    expect(end(s).map.tiles[w.tile]!.improvement).toBe('farm');
  });

  test('Roden bringt der Stadt 20 Produktion', () => {
    const w = withWorker();
    w.s.map.tiles[w.tile]!.forest = true;
    expect(possibleWorks(w.s, 0, w.tile)).toEqual(['clear', 'road']);
    let s = must(w.s, { type: 'work', unitId: w.id, kind: 'clear' });
    const perTurn = cityYields(s, only(s)).production;
    for (let k = 0; k < 3; k++) s = end(s);
    expect(s.map.tiles[w.tile]!.forest).toBeUndefined();
    expect(only(s).production).toBeGreaterThanOrEqual(20 + 3 * (perTurn - 1));
  });

  test('außerhalb des Gebiets nur Straßen', () => {
    const w = withWorker();
    expect(possibleWorks(w.s, 0, only(w.s).pos + 6)).toEqual(['road']);
  });

  test('Automatik verbessert das ganze Umland', () => {
    const w = withWorker();
    let s = must(w.s, { type: 'automate', unitId: w.id });
    for (let k = 0; k < 40; k++) s = end(s);
    expect(s.map.tiles.filter((t) => t.improvement).length).toBeGreaterThanOrEqual(6);
  });
});

describe('Dateien', () => {
  test('eigener Spielstand wird angenommen', () => {
    const s = capital();
    expect(parseSave(JSON.stringify(s))).toEqual(s);
  });

  test('beschädigte und fremde Dateien werden abgelehnt', () => {
    const broken = (change: (s: any) => void) => {
      const s = structuredClone(capital());
      change(s);
      return parseSave(JSON.stringify(s));
    };
    expect(parseSave('{')).toBeNull();
    expect(parseSave('null')).toBeNull();
    expect(parseSave('{"version":2}')).toBeNull();
    expect(broken((s) => (s.version = 1))).toBeNull();
    expect(broken((s) => s.map.tiles.pop())).toBeNull();
    expect(broken((s) => (s.map.tiles[5].terrain = 'lava'))).toBeNull();
    expect(broken((s) => (s.map.tiles[5].city = 999))).toBeNull();
    expect(broken((s) => (s.cities[0].pos = 99999))).toBeNull();
    expect(broken((s) => (s.cities[0].build = 'toString'))).toBeNull();
    expect(broken((s) => (s.players[0].gold = null))).toBeNull();
  });
});
