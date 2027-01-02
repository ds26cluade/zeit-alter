import { COMFORT, suggestBase, suggestBuild, suggestResearch, suggestRoute } from '../ai/advisor';
import { BUILDINGS, BUILD_IDS, PROJECTS, buildDef, isBuilding, isUnit, isWonder } from '../data/buildings';
import type { BuildId } from '../data/buildings';
import { CIVS } from '../data/civs';
import { WORKS } from '../data/improvements';
import type { WayId, WorkId } from '../data/improvements';
import { LENGTHS } from '../data/lengths';
import type { LengthId } from '../data/lengths';
import { ERAS, TECHS, TECH_IDS } from '../data/techs';
import type { TechId } from '../data/techs';
import { RESOURCES } from '../data/terrain';
import { UNITS } from '../data/units';
import { buildCost, buildObstacle, cityYields, playerIncome, turnsToBuild } from '../engine/city';
import { HANGAR, isAir, planesAt, rebaseOptions } from '../engine/air';
import { distance } from '../engine/hex';
import { cityStrength, harborShips } from '../engine/combat';
import { isShip, needsEscort } from '../engine/sea';
import { SHAFT_GOLD } from '../engine/shafts';
import { garrisonOf, guards, settlersFor, shaftSites, withHelper } from '../engine/orders';
import { FEAST_MOOD, FEAST_PERCENT, FEAST_POP, UNREST_PERCENT, hasGarrison, mood, moodParts } from '../engine/mood';
import type { MoodReason } from '../engine/mood';
import { canResearch, researchPrice, techCost, turnsToResearch } from '../engine/research';
import { openSites, roadPlans } from '../engine/roads';
import type { Road } from '../engine/roads';
import { BARRACKS_ROOM, atWar, cityAt, hasRoom, helpersOf, needsOrders, roomFor, wonderCity } from '../engine/state';
import type { City, GameState, Unit } from '../engine/state';
import { ESCORT_GOLD, ROUTE_COST, canTrade, escortOf, isSeaRoute, routeOf, routeOptions, routeYield } from '../engine/trade';
import { QUEUE_MAX, queueObstacle } from '../engine/queue';
import { successors } from '../engine/upgrade';
import type { RouteOption } from '../engine/trade';
import { openWorks, workTurns } from '../engine/worker';
import { $, dialog, el } from './dom';
import { rounds, signed } from './format';
import { peopleOf } from './peoples';

export interface Option {
  name: string;
  right: string;
  detail: string;
  tip?: boolean;
  current?: boolean;
  done?: boolean;
  disabled?: boolean;
  /** Nur zum Lesen, ohne Wirkung beim Tippen. */
  info?: boolean;
  pick: () => void;
}

function optionButton(o: Option): HTMLButtonElement {
  const b = el('button', '', `option${o.current ? ' current' : ''}${o.done ? ' done' : ''}${o.info ? ' info' : ''}`);
  if (o.tip) b.append(el('span', 'Vorschlag', 'tip'));
  b.append(document.createTextNode(o.name), el('span', o.right), el('span', o.detail, 'detail'));
  b.disabled = !!o.disabled || !!o.done || !!o.info;
  b.addEventListener('click', () => {
    dialog('chooser').close();
    o.pick();
  });
  return b;
}

export function show(title: string, note: string, groups: { heading?: string; options: Option[] }[], facts: [string, string][] = []): void {
  $('chooser-title').textContent = title;
  $('chooser-note').textContent = note;
  const list = el('dl', '', 'facts');
  for (const [label, value] of facts) list.append(el('dt', label), el('dd', value));
  $('chooser-list').replaceChildren(
    ...(facts.length ? [list] : []),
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
  if (id === 'settler') return 'Gründet eine Stadt oder hilft in einer mit, kostet 1 Einwohner';
  if (id === 'worker') return 'Verbessert die Felder um deine Städte';
  if (id === 'pioneer') return 'Baut Straßen, Tunnel, Bergminen und Festungen und erkundet';
  const u = UNITS[id];
  const bonus = id === 'spearman' ? ', +10 gegen Reiter' : u.siege ? ', +10 gegen Städte' : '';
  if (u.air) return `Reichweite ${u.air}, Angriff ${u.ranged}, Luftkampf ${u.strength}${u.intercepts ? ', fängt Flugzeuge ab' : bonus}`;
  return `Stärke ${u.strength}${u.ranged ? `, Fernkampf ${u.ranged}` : ''}, Bewegung ${u.moves}${bonus}`;
}

const AUTO = 'wählt sie Gebäude, Arbeiter und Truppen selbst';

/** Bauliste der Stadt: geplante Aufträge ordnen, neue anhängen oder die Stadt selbst entscheiden lassen. */
export function chooseQueue(state: GameState, city: City, act: { set: (items: BuildId[]) => void; auto: (on: boolean, all?: true) => void; back: () => void }): void {
  const queue = city.queue ?? [];
  const full = queue.length >= QUEUE_MAX;
  const { production } = cityYields(state, { ...city, build: null });
  let missing = (city.build && Number.isFinite(buildCost(state, city, city.build)) ? buildCost(state, city, city.build) : 0) - city.production;
  const planned = queue.map((id, k): Option => {
    missing += buildCost(state, city, id);
    return {
      name: `${k + 1}. ${buildDef(id).name}`, right: `etwa ${rounds(Math.max(1, Math.ceil(missing / production)))}`, detail: 'Vorziehen oder entfernen',
      pick: () => show(buildDef(id).name, `Nummer ${k + 1} auf der Bauliste von ${city.name}.`, [{ options: [
        ...(k ? [{ name: 'Als Nächstes bauen', right: '', detail: 'Rückt an die Spitze der Liste', pick: () => act.set([id, ...queue.filter((_, j) => j !== k)]) }] : []),
        { name: 'Von der Liste nehmen', right: '', detail: 'Der laufende Auftrag bleibt', pick: () => act.set(queue.filter((_, j) => j !== k)) },
        { name: 'Zurück zur Liste', right: '', detail: 'Ohne Änderung', pick: act.back },
      ] }]),
    };
  });
  const others = state.cities.filter((c) => c.owner === city.owner && !c.auto).length;
  const add = offers(state, { ...city, production: 0 }, (id) => act.set([...queue, id]), (id) => (full ? 'Liste voll' : queueObstacle(state, city, id)))
    .map((g) => ({ ...g, options: g.options.filter((o) => o.right !== 'schon eingeplant' && o.right !== 'nur als laufender Auftrag') }));
  show(`Bauliste von ${city.name}`, `${city.build ? `Im Bau: ${buildDef(city.build).name}. ` : ''}Danach geht es der Reihe nach weiter, was gerade nicht geht, wartet.`, [
    { heading: queue.length ? `Geplant (${queue.length} von ${QUEUE_MAX})` : '', options: planned },
    { options: [
      { name: 'Stadt baut selbst', right: city.auto ? 'an' : 'aus', current: !!city.auto, detail: `Nach der Liste ${AUTO}`, pick: () => act.auto(!city.auto) },
      ...(others > 1 || (others === 1 && city.auto) ? [{ name: 'Alle Städte bauen selbst', right: '', detail: 'Schaltet es in jeder deiner Städte ein', pick: () => act.auto(true, true) }] : []),
    ] },
    { heading: 'Hinzufügen', options: add[0]!.options },
    { heading: 'Weltwunder hinzufügen', options: add[1]!.options },
    { heading: 'Militär hinzufügen', options: add[2]!.options },
  ]);
}

/** Alles, was zur Wahl steht, getrennt nach Zivilem und Militär. Unerforschtes und Vorhandenes fehlt, andere Hindernisse werden erklärt. */
function offers(state: GameState, city: City, pick: (id: BuildId) => void, obstacleOf: (id: BuildId) => string | null, tip?: BuildId): { options: Option[] }[] {
  const player = state.players[city.owner]!;
  // Gibt es eine modernere Fassung, fehlt die alte in der Liste.
  const outdated = (id: BuildId) => isUnit(id) && successors(id).some((s) => !buildObstacle(state, city, s));
  const offered = BUILD_IDS.filter((id) => {
    const { tech, only } = buildDef(id);
    return id !== tip && (!only || only.includes(state.length)) && (!outdated(id) || id === city.build) && (!tech || player.techs.includes(tech)) && !(isBuilding(id) && city.buildings.includes(id)) && !(isWonder(id) && wonderCity(state, id));
  });
  const military = (id: BuildId) => (isUnit(id) ? !UNITS[id].civil && id !== 'scout' : isBuilding(id) && !!BUILDINGS[id].military);
  const option = (id: BuildId) => buildOption(state, city, id, pick, obstacleOf(id));
  return [{ options: offered.filter((id) => !military(id) && !isWonder(id)).map(option) }, { options: offered.filter(isWonder).map(option) }, { options: offered.filter(military).map(option) }];
}

function buildOption(state: GameState, city: City, id: BuildId, pick: (id: BuildId) => void, obstacle: string | null, tip = false): Option {
  const turns = turnsToBuild(state, city, id);
  return {
    name: buildDef(id).name, right: obstacle ?? (turns === null ? 'laufend' : rounds(turns)), detail: buildDetail(id),
    tip, current: id === city.build, disabled: obstacle !== null, pick: () => pick(id),
  };
}

/** Laufender Auftrag. `auto` überlässt der Stadt die Wahl. */
export function chooseBuild(state: GameState, city: City, pick: (id: BuildId) => void, auto: () => void): void {
  const tip = suggestBuild(state, city);
  const [peaceful, wonders, military] = offers(state, city, pick, (id) => buildObstacle(state, city, id), tip);
  show(`${city.name} baut`, `${cityYields(state, { ...city, build: null }).production} Produktion pro Runde, ${city.production} angesammelt`, [
    { options: [
      buildOption(state, city, tip, pick, null, true),
      ...(city.auto || city.build ? [] : [{ name: 'Stadt baut selbst', right: '', detail: `Ab jetzt ${AUTO}`, pick: auto }]),
    ] },
    { heading: 'Weitere Möglichkeiten', options: peaceful!.options },
    { heading: 'Weltwunder, nur einmal auf der Welt', options: wonders!.options },
    { heading: 'Militär', options: military!.options },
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

const MOOD_REASONS: Record<MoodReason, string> = {
  base: 'Grundwert', palace: 'Palast', buildings: 'Gebäude', garrison: 'Besatzung', trade: 'Handelsweg', grace: 'Gewöhnung aus früheren Runden', wonder: 'Weltwunder',
  people: 'Einwohner', war: 'Langer Krieg', conquest: 'Frisch erobert', agitation: 'Aufwiegler',
};

/** Hauptgrund für Unruhe, als Satz für Meldungen. */
export function unrestCause(state: GameState, city: City): string {
  const parts = new Map(moodParts(state, city));
  if (parts.has('conquest')) return 'Die Einwohner nehmen die Eroberung übel, das legt sich mit der Zeit';
  if (parts.has('agitation')) return 'Fremde Spione wiegeln die Einwohner auf';
  if (parts.has('war')) return 'Die Einwohner sind den Krieg leid';
  return parts.has('garrison') ? 'Die Stadt ist zu groß für ihre Versorgung' : 'Die Besatzung fehlt';
}

export const moodValue = (value: number): string => (value === 0 ? '0' : signed(value));

/** Kurzfassung für die Leiste der Stadt. */
export function moodText(value: number, pop: number): string {
  if (value < 0) return `Unruhe, ${signed(UNREST_PERCENT)} %`;
  if (value === 0) return 'Stadt wächst nicht';
  return value >= FEAST_MOOD && pop >= FEAST_POP ? `Fest, ${signed(FEAST_PERCENT)} %` : 'Stadt darf wachsen';
}

/** Gründe für die Zufriedenheit und alles, was sie jetzt heben würde. */
export function showMood(state: GameState, city: City, act: { build: (id: BuildId) => void; trade: () => void; peoples: () => void; guard: () => void }): void {
  const value = mood(state, city);
  const parts = moodParts(state, city);
  const has = (reason: MoodReason) => parts.some(([r]) => r === reason);
  const helps: Option[] = COMFORT.filter((id) => !city.buildings.includes(id)).flatMap((id) => {
    const { name, tech } = BUILDINGS[id];
    // Gebäude späterer Zeitalter gibt es in kurzen Partien nicht.
    if (tech && TECHS[tech].era >= LENGTHS[state.length].eras) return [];
    const missing = buildObstacle(state, city, id) !== null;
    return [{
      name, right: signed(BUILDINGS[id].mood!), current: city.build === id, disabled: missing,
      detail: missing ? `braucht die Technologie „${TECHS[tech!].name}“` : city.build === id ? `im Bau, noch ${rounds(turnsToBuild(state, city, id)!)}` : `bauen, dauert ${rounds(turnsToBuild(state, city, id)!)}`,
      pick: () => act.build(id),
    }];
  });
  if (!hasGarrison(state, city)) helps.push({ name: 'Besatzung', right: '+1', detail: 'Kampfeinheit in die Stadt holen', pick: act.guard });
  if (!has('trade')) {
    const ready = canTrade(city) && routeOptions(state, city).length > 0;
    helps.push({
      name: 'Handelsweg', right: '+1', disabled: !ready, pick: act.trade,
      detail: ready ? `eröffnen, kostet ${ROUTE_COST} Gold` : routeOf(state, city) ? 'wird gerade geplündert' : canTrade(city) ? 'zurzeit kein Partner erreichbar' : 'braucht Markt oder Hafen, oder eine Stadt handelt hierher',
    });
  }
  if (has('war')) helps.push({ name: 'Frieden schließen', right: signed(-parts.find(([r]) => r === 'war')![1]), detail: 'Völker ansehen', pick: act.peoples });
  show(`Zufriedenheit in ${city.name}: ${moodValue(value)}`, value < 0 ? `Es herrscht Unruhe: Die Stadt wächst nicht und bringt ${-UNREST_PERCENT} % weniger.`
    : value === 0 ? 'Die Stadt wächst erst weiter, wenn die Zufriedenheit steigt.'
    : `Die Stadt kann wachsen. Ab ${signed(FEAST_MOOD)} und ${FEAST_POP} Einwohnern bringt sie ${FEAST_PERCENT} % mehr.`, [{ heading: 'Was hilft', options: helps }], parts.map(([r, n]) => [MOOD_REASONS[r], signed(n)]));
}

/** Was ein mithelfender Siedler in dieser Stadt ändert. */
export function helperEffect(state: GameState, city: City, unit: Unit): string {
  const next = withHelper(state, city, unit);
  return next.surplus < 0 ? '+1 Einwohner, die Stadt hungert dann' : next.mood < 0 ? '+1 Einwohner, macht die Stadt unruhig'
    : next.mood === 0 ? '+1 Einwohner, dann wächst sie nicht weiter' : '+1 Einwohner, solange er bleibt';
}

/** Einheiten, die eine Stadt ohne Besatzung bewachen könnten. */
export function chooseGuard(state: GameState, city: City, status: (u: Unit) => string, act: { station: (unitId: number) => void; select: (unitId: number) => void; build: () => void; barracks: () => void }): void {
  const strength = (u: Unit) => `Stärke ${UNITS[u.type].strength}, Leben ${u.hp}`;
  const inside = (u: Unit, detail: string): Option => ({ name: UNITS[u.type].name, right: 'auswählen', detail: `${detail}${status(u)}`, pick: () => act.select(u.id) });
  const present = garrisonOf(state, city).sort((a, b) => Number(needsOrders(b)) - Number(needsOrders(a)) || UNITS[b.type].strength - UNITS[a.type].strength || a.id - b.id)
    .map((u) => inside(u, `${strength(u)} · `));
  // Kundschafter, Arbeiter und Pioniere sind sonst nur durch wiederholtes Tippen zu erreichen.
  const settledIds = new Set(helpersOf(state, city).map((u) => u.id));
  const others = state.units.filter((u) => u.pos === city.pos && u.owner === city.owner && !needsEscort(u.type) && !isAir(u.type) && !isShip(u.type) && !settledIds.has(u.id)).map((u) => inside(u, ''));
  const ships = harborShips(state, city).map((u): Option => ({ name: UNITS[u.type].name, right: 'auswählen', detail: `${strength(u)}, ${u.pos === city.pos ? 'im Hafen' : 'vor der Stadt'}`, pick: () => act.select(u.id) }));
  const options = guards(state, city).slice(0, 8).map(({ unit, rounds: n }, k): Option => ({
    name: UNITS[unit.type].name,
    right: rounds(n),
    detail: strength(unit),
    tip: k === 0 && !present.length,
    pick: () => act.station(unit.id),
  }));
  const settled = helpersOf(state, city).map((u): Option => ({ name: UNITS[u.type].name, right: 'auswählen', detail: 'hilft als Einwohner mit', pick: () => act.select(u.id) }));
  const settlers = settlersFor(state, city).slice(0, 4).map(({ unit, rounds: n }): Option => ({
    name: UNITS[unit.type].name, right: n ? rounds(n) : 'schon da', detail: helperEffect(state, city, unit), pick: () => act.station(unit.id),
  }));
  const full = !hasRoom(state, city.owner, city.pos, [{ type: 'warrior' }]);
  const inWork = city.build === 'barracks';
  const turns = turnsToBuild(state, city, 'barracks');
  const barracks: Option[] = city.buildings.includes('barracks') || buildObstacle(state, city, 'barracks') ? [] : [{
    name: inWork ? 'Kaserne ist im Bau' : 'Kaserne bauen', right: turns === null ? '' : rounds(turns), detail: `Platz für ${BARRACKS_ROOM} Kampfeinheiten`, tip: full && !inWork, pick: inWork ? act.build : act.barracks,
  }];
  // Kundschafter zählen nicht als Besatzung, belegen aber einen Platz.
  const note = full
    ? `Die Stadt ist voll. ${barracks.length ? `Mit einer Kaserne haben ${BARRACKS_ROOM} Kampfeinheiten Platz.` : 'Zieh erst eine Kampfeinheit oder einen Kundschafter heraus, wenn du tauschen möchtest.'}`
    : present.length ? `${present.length} von ${roomFor(state, city.pos, 'fighter')} Plätzen sind belegt. Tippe auf eine Einheit, um ihr Befehle zu geben.`
    : `Kampfeinheiten machen die Stadt stärker, die erste hebt auch die Zufriedenheit um 1. Platz ist für ${roomFor(state, city.pos, 'fighter')}. Sie ziehen selbst hin und verschanzen sich.`;
  show(`Besatzung für ${city.name}`, `Stadtstärke ${cityStrength(state, city)}. ${note}`, [
    ...(present.length ? [{ heading: 'In der Stadt', options: present }] : []),
    ...(others.length ? [{ heading: 'Außerdem hier', options: others }] : []),
    ...(ships.length ? [{ heading: 'Schiffe an der Stadt', options: ships }] : []),
    ...(options.length ? [{ heading: present.length ? 'Verstärkung holen' : 'Einheit holen', options }] : []),
    ...(settled.length + settlers.length ? [{ heading: 'Siedler als Einwohner', options: [...settled, ...settlers] }] : []),
    { options: [...barracks, { name: 'Neue Einheit ausbilden', right: '', detail: options.length || full ? 'Bauauftrag ändern' : 'Zurzeit ist keine andere Kampfeinheit frei', pick: act.build }] },
  ]);
}

const ROAD_HEADINGS: Record<WayId, string> = { road: 'Neue Straßen', rail: 'Eisenbahn', motorway: 'Autobahn' };

/** Vorgeschlagene Straßen in der Reihenfolge, in der ein Pionier sie von selbst bauen würde. */
export function chooseRoad(state: GameState, unit: Unit, pick: (road: Road) => void): void {
  const options = roadPlans(state, unit.owner).map((plan, k): Option & { way: WayId } => {
    const from = cityAt(state, plan.from)?.name ?? '';
    const n = openSites(state, unit, plan)?.length ?? 0;
    const people = peopleOf(state, plan.city.owner);
    const way = WORKS[plan.way ?? 'road'];
    const text = {
      link: { name: `${from} – ${plan.city.name}`, detail: 'verbindet deine Städte' },
      front: { name: `Grenze vor ${plan.city.name}`, detail: atWar(state, unit.owner, plan.city.owner) ? `Krieg: Truppen kommen schneller zu den ${people}` : `für Truppen, Richtung ${people}` },
      shortcut: { name: `${from} – ${plan.city.name}`, detail: 'Abkürzung, spart einen weiten Umweg' },
      upgrade: { name: `${from} – ${plan.city.name}`, detail: way.effect },
    }[plan.kind];
    return { ...text, way: plan.way ?? 'road', right: n === 1 ? '1 Feld' : `${n} Felder`, tip: k === 0, pick: () => pick(plan) };
  });
  show('Straßenplan', 'Tippe auf eine Strecke, dann baut der Pionier sie. Mit „Straßen bauen“ baut er alle der Reihe nach. Straßen darf jeder benutzen, auch ein Feind.',
    (['road', 'rail', 'motorway'] as const).map((way) => ({ heading: ROAD_HEADINGS[way], options: options.filter((o) => o.way === way).slice(0, 8) })));
}

/** Was eine Bergmine diesen Städten bringt. */
export function shaftEffect(cities: City[]): string {
  const names = cities.map((c) => c.name);
  return `+${SHAFT_GOLD} Gold je Runde für ${names.length > 1 ? `${names.slice(0, -1).join(', ')} und ${names.at(-1)}` : names[0] ?? 'niemanden'}`;
}

/** Was ein Pionier außer langen Straßen baut. Auch was gerade nicht geht, steht mit dem Grund dabei. */
export function chooseWork(state: GameState, unit: Unit, act: { work: (kind: WorkId) => void; tunnel: () => void; shaft: (tile: number) => void }): void {
  const { techs } = state.players[unit.owner]!;
  const open = openWorks(state, unit);
  const missing = (kind: WorkId) => (techs.includes(WORKS[kind].tech) ? null : `Dafür fehlt noch „${TECHS[WORKS[kind].tech].name}“`);
  const option = (kind: WorkId, more: Partial<Option>): Option =>
    ({ name: WORKS[kind].name, right: rounds(workTurns(unit, kind)), detail: WORKS[kind].effect, pick: () => act.work(kind), ...more });
  const tunnel = missing('tunnel');
  const shafts = shaftSites(state, unit).slice(0, 3);
  show('Bauwerke', 'In einer Festung sind deine Truppen auch fern der Städte gut geschützt. Erobert sie der Feind, nützt sie ihm.', [
    // Eine Eisenbahn entsteht so schnell wie eine Straße.
    { heading: 'Auf diesem Feld', options: open.filter((k) => k !== 'shaft' && (k !== 'road' || !open.includes('rail'))).map((k) => option(k, {})) },
    ...(tunnel ? [] : [{ heading: 'Im Gebirge', options: [
      ...shafts.map((s) => option('shaft', { right: rounds(s.rounds), detail: shaftEffect(s.cities), pick: () => act.shaft(s.tile) })),
      option('tunnel', { detail: 'Weg durchs Gebirge. Danach auf ein Gebirge tippen', pick: act.tunnel }),
    ] }]),
    {
      heading: 'Hier nicht möglich',
      options: [
        ...(tunnel ? [option('tunnel', { detail: tunnel, disabled: true })] : []),
        ...(shafts.length ? [] : [option('shaft', { detail: missing('shaft') ?? `Geht ${WORKS.shaft.where}`, disabled: true })]),
        ...(['fort', 'plant', 'raze'] as const).filter((k) => !open.includes(k)).map((k) => option(k, { detail: missing(k) ?? `Geht ${WORKS[k].where}`, disabled: true })),
      ],
    },
  ]);
}

/** Städte, in die ein Flugzeug verlegt werden kann, die günstigste zuerst. */
export function chooseBase(state: GameState, unit: Unit, pick: (target: number) => void): void {
  const tip = suggestBase(state, unit)?.id;
  const far = (c: City) => distance(state.map, unit.pos, c.pos);
  const options = rebaseOptions(state, unit).sort((a, b) => Number(b.id === tip) - Number(a.id === tip) || far(a) - far(b)).map((c): Option => ({
    name: c.name,
    right: `${far(c)} Felder`,
    detail: `Flughafen: ${planesAt(state, c.pos).length} von ${HANGAR} Plätzen belegt`,
    tip: c.id === tip,
    pick: () => pick(c.pos),
  }));
  show(`${UNITS[unit.type].name} verlegen`, 'Das Flugzeug fliegt sofort hin und ist in der nächsten Runde wieder startklar.', [{ options }]);
}

/** Flugzeuge einer Stadt und was sie dafür bauen kann. */
export function chooseHangar(state: GameState, city: City, act: { select: (unitId: number) => void; build: (id: BuildId) => void }): void {
  const planes = planesAt(state, city.pos).map((u): Option => ({
    name: UNITS[u.type].name, right: u.moves > 0 ? 'startklar' : 'war in der Luft', detail: `Leben ${u.hp}, Reichweite ${UNITS[u.type].air}`, pick: () => act.select(u.id),
  }));
  const { techs } = state.players[city.owner]!;
  const wanted: BuildId[] = city.buildings.includes('airport')
    ? BUILD_IDS.filter((id) => isUnit(id) && isAir(id) && techs.includes(UNITS[id].tech!) && !successors(id).some((s) => techs.includes(UNITS[s].tech!)))
    : ['airport'];
  const build = wanted.map((id): Option => {
    const obstacle = buildObstacle(state, city, id);
    const turns = turnsToBuild(state, city, id);
    return {
      name: buildDef(id).name, right: obstacle ?? (turns === null ? '' : rounds(turns)), detail: buildDetail(id),
      current: id === city.build, disabled: obstacle !== null, pick: () => act.build(id),
    };
  });
  show(`Flugzeuge in ${city.name}`, `Ein Flughafen hat Platz für ${HANGAR} Flugzeuge. Der Besatzung nehmen sie keinen Platz weg. Fällt die Stadt, sind sie verloren.`, [
    { heading: 'Am Boden', options: planes },
    { heading: 'Bauen', options: build },
  ]);
}

/** Was eine Technologie bringt. */
export function unlocks(tech: TechId, length: LengthId): string {
  const names = [
    ...(tech === 'seefahrt' ? ['Fahrt übers Meer, für Kampfeinheiten mit Schiff'] : tech === 'navigation' ? ['schnellere Fahrt übers Meer'] : tech === 'satelliten' ? ['deckt die ganze Karte auf'] : []),
    ...BUILD_IDS.filter((id) => buildDef(id).tech === tech && (buildDef(id).only?.includes(length) ?? true)).map((id) => buildDef(id).name),
    ...Object.values(WORKS).filter((w) => w.tech === tech).map((w) => w.name),
    ...Object.values(RESOURCES).filter((r) => r.revealedBy === tech).map((r) => `${r.name} sichtbar`),
  ];
  return names.join(', ');
}

export function chooseResearch(state: GameState, player: number, pick: (tech: TechId) => void, buy: (tech: TechId, price: number) => void): void {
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
  const price = researchPrice(state, player);
  const offer: Option[] = [];
  if (p.research && price !== null) {
    const tech = p.research;
    const turns = turnsToResearch(p, tech, science);
    offer.push({
      name: `${TECHS[tech].name} kaufen`,
      right: `${price} Gold`,
      detail: price > p.gold ? `Dir fehlen noch ${price - p.gold} Gold` : `Schon nächste Runde erforscht${turns === null ? '' : ` statt in ${turns} Runden`}`,
      disabled: price > p.gold,
      pick: () => buy(tech, price),
    });
  }
  const rank = (t: TechId) => (p.techs.includes(t) ? 2 : canResearch(state, player, t) ? 0 : 1);
  const open = TECH_IDS.filter((t) => rank(t) === 0).sort((a, b) => Number(b === tip) - Number(a === tip));
  show('Forschung', `${science} pro Runde, ${p.science} angesammelt`, [
    { heading: 'Mit Gold beschleunigen', options: offer },
    { heading: 'Jetzt möglich', options: open.map(option) },
    ...ERAS.slice(0, LENGTHS[state.length].eras).map((era, k) => ({
      heading: `Später: ${era}`,
      options: TECH_IDS.filter((t) => TECHS[t].era === k && rank(t) === 1).map(option),
    })),
    { heading: 'Erforscht', options: TECH_IDS.filter((t) => rank(t) === 2).map(option) },
  ]);
}
