import { BUILDINGS, buildDef } from '../data/buildings';
import { UNITS } from '../data/units';
import { cityYields } from '../engine/city';
import { cityStrength, maxCityHp } from '../engine/combat';
import { mood } from '../engine/mood';
import { inhabitants, score } from '../engine/state';
import type { City, GameState } from '../engine/state';
import { show } from './choosers';
import type { Option } from './choosers';
import { signed } from './format';
import { peopleOf } from './peoples';

/** Alle Städte der Welt nach dem Ende der Partie, das stärkste Volk zuerst. */
export function showAllCities(state: GameState, player: number, current: number | null, pick: (city: City) => void): void {
  const groups = state.players
    .map((_, p) => ({ p, points: score(state, p).total, cities: state.cities.filter((c) => c.owner === p).sort((a, b) => inhabitants(state, b) - inhabitants(state, a) || a.id - b.id) }))
    .filter((g) => g.cities.length)
    .sort((a, b) => b.points - a.points || a.p - b.p);
  show('Städte der Welt', 'Tippe auf eine Stadt, dann springt die Karte zu ihr.', groups.map(({ p, points, cities }) => ({
    heading: `${peopleOf(state, p)}${p === player ? ' (du)' : ''}, ${points} Punkte`,
    options: cities.map((c): Option => ({
      name: c.name,
      right: `${inhabitants(state, c)} Einw.`,
      detail: [c.capitalOf === c.owner ? 'Hauptstadt' : '', `${c.buildings.length} Gebäude`, c.founder === c.owner ? '' : `gegründet von den ${peopleOf(state, c.founder).replace(/([^n])$/, '$1n')}`].filter(Boolean).join(', '),
      current: c.id === current,
      pick: () => pick(c),
    })),
  })));
}

/** Was in der Stadt steht, mit Erträgen, Gebäuden und Truppen. */
export function showCity(state: GameState, city: City): void {
  const y = cityYields(state, city);
  const troops = new Map<string, number>();
  for (const u of state.units) if (u.pos === city.pos && u.owner === city.owner) troops.set(UNITS[u.type].name, (troops.get(UNITS[u.type].name) ?? 0) + 1);
  show(`${city.name} der ${peopleOf(state, city.owner)}`, city.build ? `Zuletzt im Bau: ${buildDef(city.build).name}` : 'Zuletzt war nichts im Bau.', [
    { heading: `Gebäude (${city.buildings.length})`, options: city.buildings.map((b): Option => ({ name: BUILDINGS[b].name, right: '', detail: BUILDINGS[b].effect, info: true, pick: () => {} })) },
  ], [
    ['Einwohner', String(inhabitants(state, city))], ['Zufriedenheit', signed(mood(state, city))],
    ['Nahrung', signed(y.surplus)], ['Produktion', String(y.production)], ['Gold', String(y.gold)], ['Forschung', String(y.science)],
    ['Stadtstärke', String(cityStrength(state, city))], ['Leben', `${city.hp} von ${maxCityHp(city)}`],
    ['Truppen', [...troops].map(([name, n]) => (n > 1 ? `${n} × ${name}` : name)).join(', ') || 'keine'],
  ]);
}
