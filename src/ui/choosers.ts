import { suggestBuild, suggestResearch, suggestRoute } from '../ai/advisor';
import { BUILDINGS, BUILD_IDS, PROJECTS, buildDef, isBuilding, isUnit } from '../data/buildings';
import type { BuildId } from '../data/buildings';
import { CIVS } from '../data/civs';
import { WORKS } from '../data/improvements';
import { LENGTHS } from '../data/lengths';
import type { LengthId } from '../data/lengths';
import { ERAS, TECHS, TECH_IDS } from '../data/techs';
import type { TechId } from '../data/techs';
import { RESOURCES } from '../data/terrain';
import { UNITS } from '../data/units';
import { buildObstacle, cityYields, playerIncome, turnsToBuild } from '../engine/city';
import { canResearch, techCost, turnsToResearch } from '../engine/research';
import type { City, GameState } from '../engine/state';
import { ESCORT_GOLD, ROUTE_COST, escortOf, isSeaRoute, routeOf, routeOptions, routeYield } from '../engine/trade';
import { successors } from '../engine/upgrade';
import type { RouteOption } from '../engine/trade';
import { $, dialog, el } from './dom';
import { rounds } from './format';

interface Option {
  name: string;
  right: string;
  detail: string;
  tip?: boolean;
  current?: boolean;
  done?: boolean;
  disabled?: boolean;
  pick: () => void;
}

function optionButton(o: Option): HTMLButtonElement {
  const b = el('button', '', `option${o.current ? ' current' : ''}${o.done ? ' done' : ''}`);
  if (o.tip) b.append(el('span', 'Vorschlag', 'tip'));
  b.append(document.createTextNode(o.name), el('span', o.right), el('span', o.detail, 'detail'));
  b.disabled = !!o.disabled || !!o.done;
  b.addEventListener('click', () => {
    dialog('chooser').close();
    o.pick();
  });
  return b;
}

function show(title: string, note: string, groups: { heading?: string; options: Option[] }[]): void {
  $('chooser-title').textContent = title;
  $('chooser-note').textContent = note;
  $('chooser-list').replaceChildren(
    ...groups.filter((g) => g.options.length).flatMap((g) => [
      ...(g.heading ? [el('h3', g.heading)] : []),
      ...g.options.map(optionButton),
    ]),
  );
  dialog('chooser').showModal();
  $('chooser-list').scrollTop = 0;
}

function buildDetail(id: BuildId): string {
  if (isBuilding(id)) return BUILDINGS[id].effect;
  if (!isUnit(id)) return PROJECTS[id].effect;
  if (id === 'settler') return 'Gründet eine Stadt, kostet 1 Einwohner';
  if (id === 'worker') return 'Verbessert Felder und baut Straßen';
  const u = UNITS[id];
  const bonus = id === 'spearman' ? ', +10 gegen Reiter' : u.siege ? ', +10 gegen Städte' : '';
  return `Stärke ${u.strength}${u.ranged ? `, Fernkampf ${u.ranged}` : ''}, Bewegung ${u.moves}${bonus}`;
}

export function chooseBuild(state: GameState, city: City, pick: (id: BuildId) => void): void {
  const tip = suggestBuild(state, city);
  const player = state.players[city.owner]!;
  // Gibt es eine modernere Fassung, fehlt die alte in der Liste.
  const outdated = (id: BuildId) => isUnit(id) && successors(id).some((s) => !buildObstacle(state, city, s));
  const option = (id: BuildId): Option => {
    const obstacle = buildObstacle(state, city, id);
    const turns = turnsToBuild(state, city, id);
    return {
      name: buildDef(id).name,
      right: obstacle ?? (turns === null ? 'laufend' : rounds(turns)),
      detail: buildDetail(id),
      tip: id === tip,
      current: id === city.build,
      disabled: obstacle !== null,
      pick: () => pick(id),
    };
  };
  // Unerforschtes und Vorhandenes fehlt in der Liste, andere Hindernisse werden erklärt.
  const offered = BUILD_IDS.filter((id) => {
    const { tech, only } = buildDef(id);
    return id !== tip && (!only || only === state.length) && (!outdated(id) || id === city.build) && (!tech || player.techs.includes(tech)) && !(isBuilding(id) && city.buildings.includes(id));
  });
  const military = (id: BuildId) => (isUnit(id) ? !UNITS[id].civil && id !== 'scout' : isBuilding(id) && !!BUILDINGS[id].military);
  const peaceful = offered.filter((id) => !military(id));
  show(`${city.name} baut`, `${cityYields(state, { ...city, build: null }).production} Produktion pro Runde, ${city.production} angesammelt`, [
    { options: [option(tip)] },
    { heading: 'Weitere Möglichkeiten', options: peaceful.map(option) },
    { heading: 'Militär', options: offered.filter(military).map(option) },
  ]);
}

/** Partner für einen neuen Handelsweg oder der bestehende Weg der Stadt. */
export function chooseRoute(state: GameState, city: City, act: { open: (to: number) => void; close: () => void }): void {
  const route = routeOf(state, city);
  const { gold } = state.players[city.owner]!;
  if (route) {
    const to = state.cities.find((c) => c.id === route.to)!;
    const sea = isSeaRoute(state, route.path);
    show(`${city.name} handelt mit ${to.name}`, `${routeYield(state, route).gold} Gold je Runde, ${route.path.length} Felder${sea ? ' übers Meer' : ''}${sea && !escortOf(state, route) ? `. Ein Schiff auf dem Weg bringt ${ESCORT_GOLD} Gold mehr.` : ''}`, [
      { options: [{ name: 'Handelsweg auflösen', right: '', detail: `Danach ist ein anderer Partner möglich, ein neuer Weg kostet wieder ${ROUTE_COST} Gold`, pick: act.close }] },
    ]);
    return;
  }
  const options = routeOptions(state, city);
  const tip = suggestRoute(state, city)?.to.id;
  const option = (o: RouteOption): Option => {
    const foreign = o.to.owner !== city.owner;
    return {
      name: foreign ? `${o.to.name} (${CIVS[state.players[o.to.owner]!.civ].people})` : o.to.name,
      right: `${o.gold} Gold`,
      detail: `${o.path.length} Felder${isSeaRoute(state, o.path) ? ' übers Meer' : ''}${o.partner ? `, ${o.to.name} erhält ${o.partner} Gold` : ''}`,
      tip: o.to.id === tip,
      disabled: gold < ROUTE_COST,
      pick: () => act.open(o.to.id),
    };
  };
  show(`Handelsweg für ${city.name}`, `Kostet einmalig ${ROUTE_COST} von ${gold} Gold und bringt danach jede Runde Gold.`, [{ options: options.slice(0, 8).map(option) }]);
}

/** Was eine Technologie bringt. */
export function unlocks(tech: TechId, length: LengthId): string {
  const names = [
    ...(tech === 'seefahrt' ? ['Fahrt übers Meer, für Kampfeinheiten mit Geleitschiff'] : tech === 'navigation' ? ['schnellere Fahrt übers Meer'] : []),
    ...BUILD_IDS.filter((id) => buildDef(id).tech === tech && (buildDef(id).only ?? length) === length).map((id) => buildDef(id).name),
    ...Object.values(WORKS).filter((w) => w.tech === tech).map((w) => w.name),
    ...Object.values(RESOURCES).filter((r) => r.revealedBy === tech).map((r) => `${r.name} sichtbar`),
  ];
  return names.join(', ');
}

export function chooseResearch(state: GameState, player: number, pick: (tech: TechId) => void): void {
  const p = state.players[player]!;
  const { science } = playerIncome(state, player);
  const tip = suggestResearch(state, player);
  const option = (tech: TechId): Option => {
    const done = p.techs.includes(tech);
    const open = canResearch(state, player, tech);
    const turns = turnsToResearch(p, tech, science);
    const missing = TECHS[tech].needs.filter((t) => !p.techs.includes(t)).map((t) => TECHS[t].name);
    return {
      name: TECHS[tech].name,
      right: done ? 'erforscht' : open ? (turns === null ? `Kosten ${techCost(p, tech)}` : rounds(turns)) : `braucht ${missing.join(', ')}`,
      detail: unlocks(tech, state.length),
      tip: tech === tip && !p.research,
      current: tech === p.research,
      done,
      disabled: !open,
      pick: () => pick(tech),
    };
  };
  const rank = (t: TechId) => (p.techs.includes(t) ? 2 : canResearch(state, player, t) ? 0 : 1);
  const open = TECH_IDS.filter((t) => rank(t) === 0).sort((a, b) => Number(b === tip) - Number(a === tip));
  show('Forschung', `${science} pro Runde, ${p.science} angesammelt`, [
    { heading: 'Jetzt möglich', options: open.map(option) },
    ...ERAS.slice(0, LENGTHS[state.length].eras).map((era, k) => ({
      heading: `Später: ${era}`,
      options: TECH_IDS.filter((t) => TECHS[t].era === k && rank(t) === 1).map(option),
    })),
    { heading: 'Erforscht', options: TECH_IDS.filter((t) => rank(t) === 2).map(option) },
  ]);
}
