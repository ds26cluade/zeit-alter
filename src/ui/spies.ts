import { suggestMission } from '../ai/advisor';
import { BUILDINGS, buildDef } from '../data/buildings';
import { MISSIONS, MISSION_IDS } from '../data/missions';
import type { MissionId } from '../data/missions';
import { TECHS } from '../data/techs';
import { SPY_TRAVEL, caughtPercent, missionChance, spiesOf, spyObstacle, stealable } from '../engine/spies';
import { buildCost, buildObstacle, turnsToBuild } from '../engine/city';
import { inhabitants } from '../engine/state';
import type { City, GameState, Spy } from '../engine/state';
import { show } from './choosers';
import type { Option } from './choosers';
import { rounds } from './format';
import { peopleOf, relationText } from './peoples';

export interface SpyActions {
  send: (spyId: number, cityId: number, mission: MissionId) => void;
  recall: (spyId: number) => void;
  /** Geheimdienst in der Stadt in Auftrag geben. */
  protect: (cityId: number) => void;
}

const cityOf = (state: GameState, spy: Spy): City | undefined => state.cities.find((c) => c.id === spy.city);

/** Was der Spion gerade tut, in einer Zeile. */
export function spyStatus(state: GameState, spy: Spy): string {
  const city = cityOf(state, spy);
  if (!city || !spy.mission) return 'zu Hause, schützt vor fremden Spionen';
  if (!spy.arrived) return `reist nach ${city.name}, noch ${rounds(spy.left)}`;
  return spy.mission === 'watch' ? `beobachtet ${city.name}` : `${city.name}: ${MISSIONS[spy.mission].name}, noch ${rounds(spy.left)}`;
}

/** Alle eigenen Spione und die Abwehr. Gibt es nur einen und noch keinen Geheimdienst, geht es gleich zur Auswahl der Stadt. */
export function showSpies(state: GameState, player: number, act: SpyActions): void {
  const own = spiesOf(state, player);
  const cities = state.cities.filter((c) => c.owner === player);
  const defence = state.players[player]!.techs.includes(BUILDINGS.agency.tech!) && cities.length > 0;
  if (own.length === 1 && !defence) {
    chooseTarget(state, own[0]!, act);
    return;
  }
  show('Spione', own.length ? 'Wen möchtest du einsetzen?' : 'Du hast noch keine Spione. Mit „Mathematik“ bilden deine Städte sie aus.', [{
    options: own.map((spy, k) => ({ name: `Spion ${k + 1}`, right: '', detail: spyStatus(state, spy), pick: () => chooseTarget(state, spy, act) })),
  }, {
    heading: 'Abwehr',
    options: defence ? [{
      name: 'Geheimdienst', right: `${cities.filter((c) => c.buildings.includes('agency')).length} von ${cities.length}`, detail: 'Schützt Städte vor fremden Spionen. Stadt auswählen',
      pick: () => chooseProtection(state, cities, act),
    }] : [],
  }]);
}

/** Städte, die einen Geheimdienst bekommen können, die Hauptstadt und große zuerst. */
function chooseProtection(state: GameState, cities: City[], act: SpyActions): void {
  const capital = (c: City) => Number(c.buildings.includes('palace'));
  const has = (c: City) => c.buildings.includes('agency');
  const options = [...cities].sort((a, b) => Number(has(a)) - Number(has(b)) || capital(b) - capital(a) || inhabitants(state, b) - inhabitants(state, a) || a.id - b.id).map((c): Option => {
    const turns = turnsToBuild(state, c, 'agency');
    const inWork = c.build === 'agency';
    return {
      name: c.name, right: has(c) ? 'geschützt' : turns === null ? '' : rounds(turns), current: inWork, done: has(c), disabled: !has(c) && (inWork || buildObstacle(state, c, 'agency') !== null),
      detail: has(c) ? 'Der Geheimdienst arbeitet hier schon' : inWork ? 'Geheimdienst ist im Bau' : `${buildCost(state, c, 'agency')} Produktion${c.build ? `, baut gerade: ${buildDef(c.build).name}` : ''}`,
      pick: () => act.protect(c.id),
    };
  });
  show('Wo soll ein Geheimdienst arbeiten?', `Fremden Spionen gelingt dort viel weniger, und wer scheitert, fliegt fast immer auf. Er kostet ${BUILDINGS.agency.upkeep} Gold je Runde, und jeder weitere wird teurer.`, [{ options }]);
}

/** Alle freien Spione auf einmal: gemeinsam losschicken, zu Hause lassen oder einzeln einsetzen. */
export function chooseIdleSpies(state: GameState, free: Spy[], act: { all: () => void; one: (spy: Spy) => void }): void {
  const own = spiesOf(state, free[0]!.owner);
  show(`${free.length} Spione sind frei`, 'Später findest du sie jederzeit im Menü unter „Spione“.', [
    { options: [
      { name: 'Alle einsetzen', right: '', detail: 'Jeder sucht sich den Auftrag, der am meisten lohnt', tip: true, pick: act.all },
      { name: 'Alle lassen, wo sie sind', right: '', detail: 'Zu Hause schützen sie vor fremden Spionen', pick: () => {} },
    ] },
    { heading: 'Einzeln einsetzen', options: free.map((spy) => ({ name: `Spion ${own.indexOf(spy) + 1}`, right: '', detail: spyStatus(state, spy), pick: () => act.one(spy) })) },
  ]);
}

/** Fremde Städte, in die der Spion gehen kann, die empfohlene zuerst. */
export function chooseTarget(state: GameState, spy: Spy, act: SpyActions): void {
  const tip = suggestMission(state, spy);
  const cities = state.cities.filter((c) => !spyObstacle(state, spy.owner, c));
  const option = (c: City): Option => ({
    name: c.name,
    right: `${inhabitants(state, c)} Einw.`,
    detail: [c.capitalOf === c.owner ? 'Hauptstadt' : '', c.id === tip?.city.id ? `lohnt für: ${MISSIONS[tip.mission].name}` : '', c.id === spy.city ? 'hier ist er gerade' : ''].filter(Boolean).join(', ') || relationText(state, spy.owner, c.owner),
    tip: c.id === tip?.city.id,
    current: c.id === spy.city,
    pick: () => chooseMission(state, spy, c, act),
  });
  const home: Option[] = spy.city === null ? [{ name: 'Zu Hause lassen', right: '', detail: 'Dort schützt er dein Volk vor fremden Spionen', pick: () => {} }] : [{ name: 'Nach Hause rufen', right: '', detail: 'Dort schützt er dein Volk vor fremden Spionen', pick: () => act.recall(spy.id) }];
  const groups = [...new Set(cities.map((c) => c.owner))].map((p) => ({
    heading: `Städte der ${peopleOf(state, p)}`, options: cities.filter((c) => c.owner === p && c !== tip?.city).map(option),
  }));
  show('Wohin mit dem Spion?', cities.length ? `Zurzeit: ${spyStatus(state, spy)}. Eine Reise dauert ${rounds(SPY_TRAVEL)}.` : 'Du kennst noch keine fremde Stadt.', [
    { options: tip ? [option(tip.city)] : [] }, { options: home }, ...groups,
  ]);
}

/** Aufträge in dieser Stadt mit ihrer Erfolgschance. */
export function chooseMission(state: GameState, spy: Spy, city: City, act: SpyActions): void {
  const tip = suggestMission(state, spy, city);
  const there = spy.city === city.id && spy.arrived;
  const option = (id: MissionId): Option => {
    const { name, effect, rounds: time } = MISSIONS[id];
    const tech = id === 'research' ? stealable(state, spy.owner, city.owner) : null;
    const missing = id === 'research' && !tech;
    return {
      name,
      right: id === 'watch' ? 'ohne Gefahr' : `${missionChance(state, city, id)} %, ${rounds(time)}`,
      detail: missing ? `Die ${peopleOf(state, city.owner)} kennen nichts, was du brauchst` : tech ? `Zurzeit: ${TECHS[tech].name}` : effect,
      tip: id === tip?.mission,
      current: spy.city === city.id && spy.mission === id,
      disabled: missing,
      pick: () => act.send(spy.id, city.id, id),
    };
  };
  show(`Auftrag in ${city.name}`, `${there ? '' : `Die Reise dauert ${rounds(SPY_TRAVEL)}. `}Er wiederholt den Auftrag von selbst. ${city.buildings.includes('agency') ? `Hier arbeitet ein Geheimdienst: Scheitert er, fliegt er in ${caughtPercent(city)} % der Fälle auf.` : 'Scheitert er, fliegt er in der Hälfte der Fälle auf.'}`, [
    { options: MISSION_IDS.map(option).sort((a, b) => Number(!!b.tip) - Number(!!a.tip)) },
  ]);
}
