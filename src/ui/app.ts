import { suggestEscort, suggestMission, suggestRoute, suggestSite } from '../ai/advisor';
import { buildDef, isGoal, isWonder } from '../data/buildings';
import { LENGTHS } from '../data/lengths';
import { WORLDS } from '../data/worlds';
import { CIVS } from '../data/civs';
import type { CivId } from '../data/civs';
import { DIFFICULTIES } from '../data/difficulty';
import { WORKS } from '../data/improvements';
import type { WayId } from '../data/improvements';
import { TECHS } from '../data/techs';
import { FOREST, RESOURCES, TERRAIN } from '../data/terrain';
import { UNITS } from '../data/units';
import {
  assignCitizens, borderCost, buildObstacle, buyPrice, cityYields, foundingObstacle, nextClaim, playerIncome, turnsToBuild, turnsToGrow, workableTiles,
} from '../engine/city';
import { attackOptions, cityStrength, cityTargets, damageRange, defenderOf, maxCityHp, openPromotions, PROMOTIONS, targetAt } from '../engine/combat';
import type { CityShot, Forecast } from '../engine/combat';
import { applyCommand } from '../engine/commands';
import type { Command, GameEvent } from '../engine/commands';
import { isAlive } from '../engine/diplomacy';
import { distance, nearX, neighbors, toPixel, withinRange } from '../engine/hex';
import { mood } from '../engine/mood';
import { newGame } from '../engine/newGame';
import type { GameSetup } from '../engine/newGame';
import { HANGAR, isAir, planesAt, rebaseObstacle, rebaseOptions } from '../engine/air';
import { findPath, reachableTiles, roundsUntil } from '../engine/path';
import { SEA_PENALTY, canSail, cargoOf, crossesShore, fullMoves, isAfloat, isShip, isWater, needsEscort, shipUnder } from '../engine/sea';
import { landingObstacle, landingPlan, landingRoute } from '../engine/units';
import type { Landing } from '../engine/units';
import type { PathStep } from '../engine/path';
import { researchOptions, turnsToResearch } from '../engine/research';
import {
  allied, atWar, cityAt, exploredShare, knownResource, lastTurn, moveCost, needsOrders, playerYields, relation, score, tileOwner,
} from '../engine/state';
import { MISSIONS } from '../data/missions';
import { BARRACKS_ROOM, hasRoom, helpersOf, inhabitants, isHuman, isUndug, roomFor, slotOf, wayOf } from '../engine/state';
import type { City, Focus, GameState, PromotionId, Spy, Unit } from '../engine/state';
import { spiesOf, spyObstacle } from '../engine/spies';
import { ESCORT_GOLD, ROUTE_COST, canTrade, escortOf, raiderOf, routeOf, routeOptions, routeYield, tradesWith } from '../engine/trade';
import { upgradeAllOption, upgradeObstacle, upgradeOption } from '../engine/upgrade';
import { VOYAGE_GOLD, voyagePath } from '../engine/voyage';
import { visibleTiles } from '../engine/visibility';
import { Link } from '../online/link';
import type { Step } from '../online/link';
import type { Entry, RoomView } from '../online/protocol';
import { HAS_SERVER, createRoom, joinRoom, lookUp, socketUrl } from '../online/server';
import { dropSave, loadSave, loadSlot, saveSlot } from '../storage/saves';
import { Camera, HEX } from './camera';
import { chooseBase, chooseBuild, chooseGuard, chooseQueue, chooseHangar, chooseResearch, chooseRoad, chooseRoute, chooseWork, helperEffect, shaftEffect, moodText, moodValue, showMood, unlocks, unrestCause } from './choosers';
import { $, ask, button, dialog, el } from './dom';
import { decimal, people, rounds, signed, yearName } from './format';
import { attachGestures } from './gestures';
import { Hints } from './hints';
import { describeSetup, dropSeat, forgetInvitation, invitedTo, keepSeat, loadSeats, partnerText, renderPartner, showLobby, showRoom, showWaiting } from './online';
import type { Seat } from './online';
import { Overview } from './overview';
import { peopleOf, relationText, setupNewGame, showPeoples } from './peoples';
import { applyEvent, stageOf, worthShowing } from './playback';
import { draw, tileAt } from './renderer';
import type { Scene } from './renderer';
import { setupSaves } from './saveDialog';
import { showReview } from './review';
import { showWonders, wonderText } from './wonders';
import { chooseDeal, dealNews, offerText } from './deals';
import { showStack, showUnits } from './units';
import { showAllCities, showCity } from './epilogue';
import { chooseIdleSpies, chooseMission, chooseTarget, showSpies, spyStatus } from './spies';
import { isShaft, shaftCities } from '../engine/shafts';
import { canExplore, garrisonOf, shaftObstacle, shaftSites, shoreFor, suggestScouting } from '../engine/orders';
import { buildTime, missingRoads, nextRoad, openSites, roadObstacle, roadPath, roadPlans } from '../engine/roads';
import type { Road, RoadPlan } from '../engine/roads';
import { openWorks } from '../engine/worker';
import { getSetting, setSetting } from './settings';
import { play as playSound, setSound, setupSound, soundFor, soundOn } from './sound';

/** Volk, das an diesem Gerät gespielt wird. Allein ist es immer Volk 0, zu zweit der eigene Platz im Raum. */
let me = 0;
const STEP_MS = 170;
/** Fremde Schritte laufen schneller, damit die Züge der Gegner nicht aufhalten. */
const FOREIGN_STEP_MS = 90;
const COMBAT_MS = 750;
/** Unter diesem Maßstab sind einzelne Felder zu klein, um dort Befehle zu geben. */
const CLOSE = 0.6;
const DEFAULTS: GameSetup = { civ: 'rome', rivals: 2, difficulty: 'easy', world: 'continent', length: 'short' };
/** Zuletzt gelesene Neuigkeiten. */
const NEWS = HAS_SERVER ? '39' : '38';
/** Was ein Pionier gerade baut, für die Statuszeile. */
const ROAD_WORK = { link: 'verbindet deine Städte', front: 'baut eine Straße zur Grenze', shortcut: 'baut eine Abkürzung' };

const FOCUS_NAMES: Record<Focus, string> = {
  balanced: 'Ausgewogen', growth: 'Wachstum', production: 'Produktion', gold: 'Gold', science: 'Forschung',
};

const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
type Attack = { kind: 'unit'; tile: number; plan: Forecast } | { kind: 'city'; tile: number; plan: CityShot };

export async function startApp(): Promise<void> {
  const canvas = $<HTMLCanvasElement>('map');
  const ctx = canvas.getContext('2d', { alpha: false })!;

  const saved = await loadSlot('auto').catch(() => null);
  let game: GameState = saved ?? newGame(randomSeed(), DEFAULTS);
  /** Verbindung, Platz und letzte Übersicht der offenen Partie zu zweit. In der eigenen Partie sind alle `null`. */
  let link: Link | null = null;
  let seat: Seat | null = null;
  let room: RoomView | null = null;
  /** Ein Befehl ist zum Server unterwegs. */
  let sending = false;
  // Alle Karten sind gleich groß, eine Kamera genügt also für jede Partie.
  const camera = new Camera(game.map);
  // Höchstens eines davon ist gesetzt.
  let unitId: number | null = null;
  let cityId: number | null = null;
  let infoTile: number | null = null;
  /** Zeigt auch die Knöpfe, die sonst unter „Mehr“ stehen. */
  let unfolded = false;
  /** Vorgemerktes Ziel der gewählten Einheit. */
  /** Mit `land` gehen die Einheiten an Bord des gewählten Schiffs dort an Land. */
  let pending: { target: number; path: PathStep[]; land?: true } | null = null;
  /** Zuvor gewählte Einheit, die auf das gerade angetippte eigene Feld ziehen könnte. */
  let mover: { unitId: number; target: number; land?: true; dig?: true } | null = null;
  /** Stand vor dem letzten Zug, solange er sich zurücknehmen lässt. */
  let undoState: GameState | null = null;
  /** Vorgemerkter Angriff der gewählten Einheit oder Stadt. */
  let aim: Attack | null = null;
  /** Zwischenstand, während die Ereignisse einer Runde gezeigt werden. */
  let stage: GameState | null = null;
  let moving: Scene['moving'] = null;
  let hits: Scene['hits'] = [];
  let hitProgress = 0;
  let animating = false;
  let skipping = false;
  let cameraFlight = 0;
  let warnedAboutSaving = false;
  let scene: Scene;
  const hints = new Hints();
  let hintId: string | null = null;

  const unitById = (id: number | null): Unit | null => game.units.find((u) => u.id === id) ?? null;
  const cityById = (id: number | null): City | null => game.cities.find((c) => c.id === id) ?? null;
  /** Einheiten, die man in dieser Runde mit dem roten Knopf übergangen hat. Jede wird nur einmal vorgelegt. */
  const passed = new Set<number>();
  /** Städte, denen der rote Knopf schon einen Handelsweg vorgeschlagen hat. Auch das geschieht nur einmal. */
  const offeredTrade = new Set<number>();
  const waitingUnits = (): Unit[] => game.units.filter((u) => u.owner === me && needsOrders(u) && !passed.has(u.id));
  const promotable = (): Unit[] => game.units.filter((u) => u.owner === me && openPromotions(u) > 0);
  const idleCities = (): City[] => game.cities.filter((c) => c.owner === me && !c.build);
  /** Erste Stadt mit einem lohnenden, bezahlbaren Handelsweg, der noch nicht vorgeschlagen wurde. */
  const tradeCity = (): City | null => (game.players[me]!.gold < ROUTE_COST ? null
    : game.cities.find((c) => c.owner === me && !offeredTrade.has(c.id) && suggestRoute(game, c) !== null) ?? null);
  /** Spione, die der rote Knopf schon einmal vorgelegt hat. Das gilt auch nach einem Neustart, sonst fragt er jedes Mal von vorn. */
  const offeredSpies = new Set<number>();
  const idleSpies = (): Spy[] => spiesOf(game, me).filter((s) => !offeredSpies.has(s.id) && (s.city === null || (s.arrived && s.mission === 'watch')) && suggestMission(game, s) !== null);
  const rememberSpies = () => setSetting('spione', `${game.seed}:${[...offeredSpies].join(',')}`);
  function markSpies(offered: boolean, ...ids: number[]): void {
    for (const id of ids) if (offered) offeredSpies.add(id); else offeredSpies.delete(id);
    rememberSpies();
  }
  function recallOfferedSpies(): void {
    offeredSpies.clear();
    const [seed, ids] = (getSetting('spione') ?? '').split(':');
    if (seed === String(game.seed) && ids) for (const id of ids.split(',')) offeredSpies.add(Number(id));
  }
  /** Runde beendet, der Mitspieler zieht noch. */
  const isReady = (): boolean => !!link && !game.outcome && !!room?.seats[me]?.ready;
  /** Zu zweit geht die Partie nach der eigenen Niederlage weiter. */
  const isWatching = (): boolean => !!link && !game.outcome && !isAlive(game, me);
  const goalName = (): string => buildDef(LENGTHS[game.length].goal).name;
  const needsResearch = (): boolean => {
    const p = game.players[me]!;
    return game.cities.some((c) => c.owner === me) && !p.research && researchOptions(game, me).length > 0;
  };
  const at = (tile: number) => toPixel(game.map, tile, HEX);
  /** Lage eines Feldes neben einem Nachbarn, auch wenn die Nahtstelle der Karte dazwischenliegt. */
  const beside = (tile: number, by: { x: number }) => {
    const p = at(tile);
    return { x: nearX(game.map, HEX, p.x, by.x), y: p.y };
  };
  const overview = new Overview($<HTMLCanvasElement>('overview-map'), camera, {
    grab: () => {
      cancelAnimationFrame(cameraFlight);
      gestures?.stop();
    },
    change: () => redraw(),
  });
  let gestures: ReturnType<typeof attachGestures> | null = null;
  /** Blendet die Übersicht nach Wunsch ein. In der Stadtansicht würde sie Felder verdecken. */
  function showOverview(): void {
    const on = getSetting('uebersicht') !== 'aus';
    $('overview').hidden = cityId !== null;
    $('overview-map').hidden = !on;
    $('overview-toggle').setAttribute('aria-pressed', String(on));
    $('overview-toggle').setAttribute('aria-label', on ? 'Übersicht der Welt ausblenden' : 'Übersicht der Welt einblenden');
  }

  // ---------- Zeichnen ----------

  let frame = 0;
  function redraw(): void {
    frame ||= requestAnimationFrame(() => {
      frame = 0;
      Object.assign(scene, { moving, hits, hitProgress });
      draw(ctx, camera, canvas.width / camera.width, scene);
      overview.draw(scene);
    });
  }

  /** Angriffe, die der gewählten Einheit oder Stadt gerade offenstehen. */
  function attacks(): Map<number, Attack> {
    const out = new Map<number, Attack>();
    if (game.outcome || animating) return out;
    const unit = unitById(unitId);
    const city = cityById(cityId);
    if (unit) for (const [tile, plan] of attackOptions(game, unit)) out.set(tile, { kind: 'unit', tile, plan });
    if (city) for (const [tile, plan] of cityTargets(game, city)) out.set(tile, { kind: 'city', tile, plan });
    return out;
  }

  function updateScene(): void {
    const unit = unitById(unitId);
    const city = cityById(cityId);
    // Bei Flugzeugen zeigt die rote Linie die Reichweite ihrer Angriffe.
    const reachable = !unit || animating ? null : !isAir(unit.type) ? reachableTiles(game, unit)
      : unit.moves > 0 ? new Set(withinRange(game.map, unit.pos, UNITS[unit.type].air!)) : null;
    const settling = unit?.type === 'settler' && !animating;
    const state = stage ?? game;
    scene = {
      state, player: me, visible: game.outcome && !stage ? new Set(game.map.tiles.keys()) : visibleTiles(state, me), moving, infoTile, hits, hitProgress,
      selected: unit,
      reachable: reachable?.size ? reachable : null,
      path: animating || aim ? null : (pending?.path ?? orderPath(unit)),
      city: city && !animating ? { city, workable: workableTiles(game, city), worked: new Set(assignCitizens(game, city).tiles) } : null,
      site: settling ? suggestSite(game, me, unit.pos, unit) : null,
      landing: unit && !animating && !pending && !aim && !game.outcome ? landings(unit).map((l) => l.tile) : [],
      targets: new Set(attacks().keys()),
      aim: aim?.tile ?? null,
    };
  }

  /** Wer mit „Alle an Land“ wohin geht, vom Schiff aus oder von einer Einheit an Bord. */
  function landings(u: Unit): Landing[] {
    const ship = isShip(u.type) ? u : shipUnder(game, u);
    return ship && !ship.task ? landingPlan(game, ship) : [];
  }

  function orderPath(u: Unit | null): PathStep[] | null {
    if (!u) return null;
    return u.goto !== null ? findPath(game, u, u.goto) : u.task?.kind === 'circle' ? voyagePath(game, u) : u.task?.kind === 'land' ? landingRoute(game, u, u.task.tile) : roadSteps(u);
  }

  /** Straße, an der die Einheit baut, als Auftrag oder nach eigener Planung. */
  function roadOf(u: Unit): Road | RoadPlan | null {
    return u.task?.kind === 'road' ? u.task : u.auto && u.type === 'pioneer' ? nextRoad(game, me) : null;
  }

  /** Verbleibender Verlauf der Straße ab der Einheit. Nur das Ende trägt eine Zahl. */
  function roadSteps(u: Unit): PathStep[] | null {
    const road = roadOf(u);
    let path = road && roadPath(game, me, road);
    if (!road || !path) return null;
    const missing = missingRoads(game, me, path, road.way);
    if (!missing.length) return null;
    if (path.indexOf(u.pos) > path.indexOf(missing[0]!)) path = path.reverse();
    const tiles = path.slice(path.indexOf(u.pos) + 1);
    return tiles.length ? tiles.map((tile) => ({ tile, turn: buildTime(game, missing, road.way) - (u.moves > 0 ? 1 : 0) })) : null;
  }

  /** Knöpfe, mit denen ein Pionier bis zu diesem Feld baut. Kennt er die Eisenbahn, lohnt sich eine bloße Straße nicht mehr. */
  function roadAction(u: Unit, target: number): HTMLElement[] {
    if (u.type !== 'pioneer') return [];
    const { techs } = game.players[me]!;
    const dig = isUndug(game.map.tiles[target]!);
    const ways = (['rail', 'motorway'] as const).filter((w) => !(dig && w === 'motorway') && techs.includes(WORKS[w].tech));
    const choices = (ways.length ? ways : (['road'] as const)).map((way) => {
      const road: Road = { from: u.pos, to: target, way };
      return { way, road, obstacle: roadObstacle(game, u, road) };
    });
    const open = choices.filter((c) => !c.obstacle);
    // Geht gar nichts, genügt ein Knopf mit dem Grund.
    return (open.length ? open : choices.slice(-1)).map(({ way, road, obstacle }) => {
      const sites = obstacle ? [] : openSites(game, u, road)!;
      const tunnels = sites.some((i) => isUndug(game.map.tiles[i]!));
      return button(`${dig ? 'Tunnel' : WORKS[way].name} hierher bauen`, () => {
        select({ unit: u });
        void execute({ type: 'buildRoad', unitId: u.id, target, way });
      }, { className: 'wide strong', disabled: obstacle !== null, sub: obstacle ?? `${dig ? '' : `${tunnels ? 'samt Tunnel' : WORKS[way].effect}, `}dauert etwa ${rounds(buildTime(game, sites, way))}` });
    });
  }

  /** Knopf für eine Bergmine auf diesem Gebirge. */
  function shaftAction(u: Unit, target: number): HTMLElement[] {
    if (u.type !== 'pioneer' || game.map.tiles[target]!.terrain !== 'mountain' || isShaft(game.map.tiles[target]!) || !game.players[me]!.techs.includes(WORKS.shaft.tech)) return [];
    const obstacle = shaftObstacle(game, u, target);
    const site = obstacle ? undefined : shaftSites(game, u).find((s) => s.tile === target);
    return [button('Bergmine hierher bauen', () => {
      select({ unit: u });
      void execute({ type: 'dig', unitId: u.id, target });
    }, { className: 'wide strong', disabled: obstacle !== null, sub: obstacle ?? `${shaftEffect(shaftCities(game, target))}, dauert etwa ${rounds(site?.rounds ?? WORKS.shaft.turns)}` })];
  }

  function resize(): void {
    const { width, height } = canvas.getBoundingClientRect();
    const dpr = Math.min(3, window.devicePixelRatio || 1);
    camera.width = width;
    camera.height = height;
    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(height * dpr);
    updateInsets();
    camera.zoomAt(width / 2, height / 2, camera.zoom);
    redraw();
  }

  function updateInsets(): void {
    showOverview();
    const corner = $('overview').getBoundingClientRect();
    camera.cover = { x: corner.right, y: corner.bottom };
    const panel = $('panel').getBoundingClientRect();
    const beside = panel.width < camera.width * 0.8;
    document.documentElement.style.setProperty('--panel', `${window.innerHeight - panel.top}px`);
    const hint = beside ? 0 : $('hint').getBoundingClientRect().height;
    camera.insets = {
      top: $('top').getBoundingClientRect().height,
      left: 0,
      right: beside ? camera.width - panel.left : 0,
      bottom: beside ? 0 : camera.height - panel.top + hint,
    };
  }

  function flyTo(tile: number): void {
    cancelAnimationFrame(cameraFlight);
    if (reducedMotion.matches) {
      Object.assign(camera, camera.inView(at(tile)));
      camera.clamp();
      redraw();
      return;
    }
    const from = { x: camera.x, y: camera.y };
    const to = camera.inView(at(tile));
    const begin = performance.now();
    const tick = (t: number) => {
      const k = Math.min(1, Math.max(0, (t - begin) / 260));
      const e = 1 - (1 - k) ** 3;
      camera.x = from.x + (to.x - from.x) * e;
      camera.y = from.y + (to.y - from.y) * e;
      camera.clamp();
      redraw();
      if (k < 1) cameraFlight = requestAnimationFrame(tick);
    };
    cameraFlight = requestAnimationFrame(tick);
  }

  /** Springt zu der Einheit, um deren Befehle es gerade geht. Aus der Gesamtansicht geht es wieder näher heran. */
  function locate(): void {
    const unit = unitById(unitId ?? mover?.unitId ?? null);
    if (!unit) return;
    gestures?.stop();
    if (camera.zoom < CLOSE) {
      camera.zoom = Math.max(1, camera.minZoom);
      camera.centerOn(at(unit.pos));
    }
    flyTo(unit.pos);
  }

  // ---------- Auswahl ----------

  function select(target: { unit?: Unit; city?: City; tile?: number } | null, center = false): void {
    if ((target?.unit?.id ?? null) !== unitId || (target?.city?.id ?? null) !== cityId) unfolded = false;
    unitId = target?.unit?.id ?? null;
    cityId = target?.city?.id ?? null;
    infoTile = target?.tile ?? null;
    pending = null;
    aim = null;
    mover = null;
    refresh();
    const pos = target?.unit?.pos ?? target?.city?.pos;
    if (center && pos !== undefined && !camera.comfortable(at(pos))) flyTo(pos);
  }

  /** Nächste offene Entscheidung: erst Einheiten, dann Städte, dann Forschung. */
  function selectNext(): void {
    const unit = waitingUnits()[0];
    const city = idleCities()[0];
    if (unit) select({ unit }, true);
    else if (city) select({ city }, true);
    else select(null);
  }

  // ---------- Leiste ----------

  function describeTile(i: number): { title: string; text: string } {
    if (!game.players[me]!.explored[i]) return { title: 'Unbekanntes Gebiet', text: 'Schicke eine Einheit hin, um es aufzudecken.' };
    const t = game.map.tiles[i]!;
    const resource = knownResource(game.players[me]!, t);
    const y = playerYields(game.players[me]!, t);
    const owner = tileOwner(game, i);
    const parts = [
      y.food && `${y.food} Nahrung`,
      y.production && `${y.production} Produktion`,
      y.gold && `${y.gold} Gold`,
    ].filter(Boolean);
    const shaft = isShaft(t) ? shaftCities(game, i) : [];
    const cost = isWater(t) ? (canSail(game, me) ? 1 : null) : moveCost(t, game.players[me]!.civ);
    return {
      title: [
        TERRAIN[t.terrain].name, t.forest && FOREST.name, resource && RESOURCES[resource].name,
        t.improvement && WORKS[isShaft(t) ? 'shaft' : t.improvement].name, t.fort && WORKS.fort.name, t.tunnel && WORKS.tunnel.name, t.road && !(t.tunnel && !t.way) && !cityAt(game, i) && WORKS[wayOf(t)!].name,
      ].filter(Boolean).join(', '),
      text: `${parts.join(', ') || (shaft.length ? shaftEffect(shaft) : 'Kein Ertrag')} · ${cost === null ? (isWater(t) ? 'befahrbar mit Seefahrt' : 'nicht betretbar') : `Bewegung ${cost}`}${owner !== null && owner !== me ? ` · Gebiet der ${peopleOf(game, owner)}` : ''}`,
    };
  }

  /** Was die Einheit gerade tut. */
  function unitStatus(u: Unit): string {
    const goal = u.goto !== null || u.task?.kind === 'circle' || u.task?.kind === 'land' ? orderPath(u)?.at(-1) : null;
    const road = roadOf(u);
    const left = road ? (openSites(game, u, road)?.length ?? 0) : 0;
    const plan = road && 'city' in road && road.kind !== 'upgrade' ? ROAD_WORK[road.kind] : road && isUndug(game.map.tiles[road.to]!) ? 'baut einen Tunnel' : `baut eine ${WORKS[road?.way ?? 'road'].name}`;
    return u.task?.kind === 'shaft' ? (u.work ? `baut eine Bergmine, noch ${rounds(u.work.left)}` : 'geht zum Bau einer Bergmine')
      : u.work?.kind === 'tunnel' ? `gräbt einen Tunnel, noch ${rounds(u.work.left)}`
      : road ? `${plan}, noch ${left === 1 ? '1 Feld' : `${left} Felder`}`
      : u.type === 'settler' && u.task?.kind === 'station' ? (goal ? `zieht zum Mithelfen nach ${cityAt(game, u.goto!)?.name ?? ''}, noch ${rounds(roundsUntil(u, goal))}` : 'hilft als Einwohner mit')
      : u.task?.kind === 'station' && goal ? `zieht als Besatzung nach ${cityAt(game, u.goto!)?.name ?? ''}, noch ${rounds(roundsUntil(u, goal))}`
      : u.task?.kind === 'circle' ? `umrundet die Welt${goal ? `, noch ${rounds(roundsUntil(u, goal))}` : ''}`
      : u.task?.kind === 'land' ? `fährt zur Landung${goal ? `, noch ${rounds(roundsUntil(u, goal))}` : ''}`
      : u.task ? 'erkundet von selbst'
      : u.work ? `${WORKS[u.work.kind].name}, noch ${rounds(u.work.left)}`
      : goal ? `noch ${rounds(roundsUntil(u, goal))} bis zum Ziel`
      : u.auto ? 'arbeitet automatisch'
      : isAir(u.type) ? (u.moves <= 0 ? 'war in dieser Runde in der Luft' : `${u.resting ? 'in Bereitschaft' : 'startklar'}, Reichweite ${UNITS[u.type].air}`)
      : u.resting ? (shipUnder(game, u) ? 'an Bord' : UNITS[u.type].civil ? 'schläft' : isWater(game.map.tiles[u.pos]!) ? 'liegt vor Anker' : needsEscort(u.type) && cityAt(game, u.pos) ? 'bewacht die Stadt' : 'verschanzt')
      : u.skipped ? 'setzt diese Runde aus'
      : `Bewegung ${decimal(u.moves)} von ${fullMoves(game, u, u.pos)}`;
  }

  /** Eigene Stadt, neben der das Schiff auf dem Wasser liegt. */
  const portOf = (u: Unit): City | undefined =>
    (isShip(u.type) && !cityAt(game, u.pos) ? game.cities.find((c) => c.owner === u.owner && distance(game.map, c.pos, u.pos) === 1) : undefined);

  function describeUnit(u: Unit): { title: string; text: string } {
    const city = cityAt(game, u.pos);
    const lane = game.routes.find((r) => escortOf(game, r)?.id === u.id);
    const port = portOf(u);
    const place = city ? city.name : port ? `schützt ${port.name}${lane ? ` und einen Handelsweg, +${ESCORT_GOLD} Gold` : ''}` : lane ? `sichert Handelsweg, +${ESCORT_GOLD} Gold` : describeTile(u.pos).title;
    return { title: `${UNITS[u.type].name}${u.hp < 100 ? `, ${u.hp} Leben` : ''}`, text: `${unitStatus(u)} · ${place}` };
  }

  function describeCity(city: City): { title: string; text: string } {
    const grow = turnsToGrow(game, city);
    const { surplus } = cityYields(game, city);
    const growth = grow !== null ? `wächst in ${rounds(grow)}` : surplus < 0 ? 'hungert' : mood(game, city) < 0 ? 'Unruhe, wächst nicht' : 'wächst nicht';
    const border = Math.ceil((borderCost(city.claimed) - city.border) / (city.buildings.includes('temple') ? 2 : 1));
    const damaged = city.hp < maxCityHp(city) ? ` · Leben ${city.hp} von ${maxCityHp(city)}` : '';
    if (game.outcome) return { title: `${city.name}${city.owner === me ? '' : ` der ${peopleOf(game, city.owner)}`}, ${people(inhabitants(game, city))}`, text: `Stärke ${cityStrength(game, city)} · ${city.buildings.length} Gebäude` };
    const helpers = helpersOf(game, city).length;
    const helped = helpers ? ` · mit ${helpers === 1 ? '1 Siedler' : `${helpers} Siedlern`}` : '';
    return { title: `${city.name}, ${people(inhabitants(game, city))}`, text: (damaged ? growth + damaged : nextClaim(game, city) === null ? growth : `${growth} · Gebiet in ${Math.max(1, border)}`) + helped };
  }

  /** Fremde Einheit oder Stadt auf einem Feld, soweit man sie gerade sieht. */
  function foreignAt(tile: number): { owner: number; title: string; text: string } | null {
    if (!game.players[me]!.explored[tile]) return null;
    const city = cityAt(game, tile);
    if (city && city.owner !== me) {
      const works = city.build && isGoal(city.build) ? `baut die ${buildDef(city.build).name}`
        : spiesOf(game, me).some((s) => s.arrived && s.city === city.id) ? (city.build ? `baut: ${buildDef(city.build).name}` : 'baut nichts') : relationText(game, me, city.owner);
      const planes = scene.visible.has(tile) ? planesAt(game, tile).length : 0;
      return { owner: city.owner, title: `${city.name} der ${peopleOf(game, city.owner)}`, text: `Stärke ${cityStrength(game, city)} · Leben ${city.hp} · ${works}${planes ? ` · ${planes === 1 ? '1 Flugzeug' : `${planes} Flugzeuge`}` : ''}` };
    }
    const units = scene.visible.has(tile) ? game.units.filter((u) => u.pos === tile && u.owner !== me) : [];
    const u = defenderOf(game, units);
    if (!u) return null;
    const more = `${game.map.tiles[tile]!.fort ? ' · in einer Festung' : ''}${units.length > 1 ? ` · ${units.length - 1} weitere` : ''}`;
    const strength = UNITS[u.type].civil ? 'unbewaffnet' : `Stärke ${UNITS[u.type].strength - (isAfloat(game.map, u) ? SEA_PENALTY : 0)} · Leben ${u.hp}`;
    return { owner: u.owner, title: `${UNITS[u.type].name} der ${peopleOf(game, u.owner)}`, text: `${strength}${more} · ${relationText(game, me, u.owner)}` };
  }

  function describeAttack(a: Attack): { title: string; text: string } {
    const { target, dealt } = a.plan;
    const name = 'pop' in target ? target.name : UNITS[target.type].name;
    if (a.kind === 'unit' && a.plan.capture) return { title: `${name} erbeuten`, text: 'Zivile Einheiten wehren sich nicht' };
    const range = (mean: number) => damageRange(mean).join('–');
    const own = a.kind === 'unit' ? unitById(unitId)! : null;
    const back = a.kind === 'unit' && a.plan.taken > 0
      ? `Eigener Verlust ${range(a.plan.taken)} von ${own!.hp}` : 'Kein Gegenschaden';
    const { interceptor = null, duel = 0 } = a.kind === 'unit' ? a.plan : {};
    if (interceptor && own) return { title: `${name}: ${range(dealt)} von ${target.hp} Leben`, text: `Jäger fängt ab · Verlust ${range(duel + (a.kind === 'unit' ? a.plan.taken : 0))} von ${own.hp}` };
    const more = 'pop' in target ? 0 : game.units.filter((u) => u.pos === target.pos && u.id !== target.id && !UNITS[u.type].civil).length;
    const landing = own && !isShip(own.type) && isWater(game.map.tiles[(a as Extract<Attack, { kind: 'unit' }>).plan.from]!);
    return { title: `${name}: ${range(dealt)} von ${target.hp} Leben`, text: `${back}${more ? ` · dahinter ${more} weitere` : ''}${landing ? ' · vom Wasser aus schwächer' : ''}` };
  }

  /** Selten gebrauchter Knopf. Wird es eng, wandert er unter „Mehr“. */
  function minor(node: HTMLElement): HTMLElement {
    node.dataset.minor = '1';
    return node;
  }

  /** Hält die Leiste klein: Bei mehr als zwei Reihen stehen die seltenen Knöpfe unter „Mehr“. `needed` braucht der Hinweis gerade. */
  function fold(list: HTMLElement[], needed?: string): HTMLElement[] {
    const isMinor = (n: HTMLElement) => !!n.dataset.minor && !(needed && n.textContent!.startsWith(needed));
    const extra = list.filter(isMinor);
    const rows = list.reduce((sum, n) => sum + (n.classList.contains('wide') ? 1 : 0.5), 0);
    if (extra.length < 2 || rows <= 2) return list;
    const main = list.filter((n) => !isMinor(n));
    const toggle = (on: boolean) => () => {
      unfolded = on;
      refresh();
    };
    if (unfolded) return [...main, ...extra, button('Weniger', toggle(false))];
    const names = extra.map((n) => n.dataset.name ?? n.firstChild!.textContent!.replace(/:? [\d+−-].*$/, ''));
    const more = button('Mehr', toggle(true), { className: 'more', sub: names.join(', ') });
    // In der Stadt stehen Bauliste, Besatzung und „Mehr“ in einer Reihe, solange nichts Dringendes dazukommt.
    const trio = main.filter((n) => n.dataset.trio);
    if (trio.length === 2 && main.filter((n) => !/wide|build|buy/.test(n.className)).length === 2) for (const n of [...trio, more]) n.classList.add('third');
    return [...main, more];
  }

  function unitActions(u: Unit): HTMLElement[] {
    const out: HTMLElement[] = [];
    if (openPromotions(u) > 0) {
      for (const [id, p] of Object.entries(PROMOTIONS)) {
        if (u.promotions.includes(id as PromotionId)) continue;
        out.push(button(`★ ${p.name}`, () => void execute({ type: 'promote', unitId: u.id, promotion: id as PromotionId }), { sub: p.effect }));
      }
    }
    const crew = game.units.filter((o) => o.owner === me && o.pos === u.pos && o.id !== u.id && !isAir(o.type));
    if (crew.length && !pending && !isAir(u.type)) {
      const cargo = cargoOf(game, u);
      const plan = landings(u);
      const landed = plan.flatMap((l) => l.units).length;
      const ship = isShip(u.type) ? u : shipUnder(game, u);
      if (ship && plan.length) {
        const aboard = cargoOf(game, ship).length;
        const place = cityAt(game, plan[0]!.tile);
        out.push(button(landed < aboard ? `${landed} von ${aboard} an Land` : landed > 1 ? 'Alle an Land' : 'An Land', () => void execute({ type: 'land', unitId: ship.id }), {
          className: 'strong', sub: plan.length > 1 ? `auf ${plan.length} Felder` : place ? `nach ${place.name}` : `auf ${TERRAIN[game.map.tiles[plan[0]!.tile]!.terrain].name}`,
        }));
      }
      const ashore = neighbors(game.map, u.pos).some((i) => !isWater(game.map.tiles[i]!));
      out.push(button(cargo.length ? `An Bord: ${cargo.length}` : `Auf diesem Feld: ${crew.length + 1}`, () => openStack(u.pos), {
        className: plan.length ? '' : 'wide',
        sub: !cargo.length ? 'andere Einheit wählen' : plan.length || u.task || u.goto !== null ? 'anzeigen' : ashore ? (cargo.some((x) => x.moves > 0) ? 'hier kann niemand an Land' : 'an Land frühestens nächste Runde') : 'zum Landen ein Feld an der Küste antippen',
      }));
    }
    const command = (type: 'skipUnit' | 'restUnit' | 'cancelOrder' | 'foundCity' | 'automate' | 'explore' | 'circle') => () => void execute({ type, unitId: u.id });
    if (u.type === 'settler') {
      const obstacle = foundingObstacle(game, me, u.pos);
      const helping = u.task?.kind === 'station';
      // In einer Stadt lässt sich keine zweite gründen.
      if (!helping && !cityAt(game, u.pos)) out.push(button('Stadt gründen', command('foundCity'), {
        className: 'wide strong',
        disabled: obstacle !== null || u.moves <= 0,
        ...(obstacle ? { sub: obstacle } : scene.site === u.pos ? { sub: 'Guter Platz' } : {}),
      }));
      const { site } = scene;
      // In einer Stadt hilft er gleich dort mit, sonst in der nächsten, wenn es keinen guten Bauplatz mehr gibt.
      const here = cityAt(game, u.pos);
      if (!helping && u.goto === null && !pending && (here || site === null)) {
        const near = here ?? game.cities.filter((c) => c.owner === me).sort((a, b) => distance(game.map, a.pos, u.pos) - distance(game.map, b.pos, u.pos) || a.id - b.id).find((c) => findPath(game, u, c.pos));
        if (near) out.push(helpAction(u, near));
      }
      if (site !== null && site !== u.pos && u.goto === null && !pending) {
        out.push(button('Zum empfohlenen Platz ziehen', () => void execute({ type: 'moveUnit', unitId: u.id, target: site }), { className: 'wide' }));
      }
    }
    const post = isShip(u.type) && u.moves > 0 && u.goto === null && !pending ? suggestEscort(game, u) : null;
    if (post !== null && post !== u.pos) {
      out.push(button('Handelsweg sichern', () => void execute({ type: 'moveUnit', unitId: u.id, target: post }), { className: 'wide', sub: `Geleit bringt ${ESCORT_GOLD} Gold je Runde` }));
    }
    if (u.type === 'worker' && !u.work && !u.auto && u.moves > 0 && u.goto === null) {
      for (const kind of openWorks(game, u)) {
        const w = WORKS[kind];
        out.push(button(w.name, () => void execute({ type: 'work', unitId: u.id, kind }), { className: 'strong', sub: `${w.effect}, ${rounds(w.turns)}` }));
      }
      out.push(button('Automatisch', command('automate'), { sub: 'sucht sich Arbeit' }));
    }
    if (u.type === 'pioneer' && pending) out.push(...roadAction(u, pending.target), ...shaftAction(u, pending.target));
    if (isAir(u.type) && u.moves > 0) {
      const bases = rebaseOptions(game, u).length;
      out.push(button('Verlegen', () => openBases(u), { sub: bases ? 'andere Stadt' : 'kein freier Flughafen', disabled: !bases }));
    }
    const free = needsOrders(u) && !pending;
    const shore = !pending && u.moves > 0 && u.goto === null && !u.auto && !u.task && !shipUnder(game, u) ? shoreFor(game, u) : null;
    if (shore !== null) {
      const path = findPath(game, u, shore);
      if (path) {
        out.push(button('Zurück an Land', () => void execute({ type: 'moveUnit', unitId: u.id, target: shore }), {
          className: 'wide strong', sub: `${cityAt(game, shore) ? `nach ${cityAt(game, shore)!.name}` : 'zur nächsten Küste'}, ${rounds(roundsUntil(u, path.at(-1)!))}`,
        }));
      }
    }
    if (u.type === 'pioneer' && free) {
      const plans = roadPlans(game, me);
      const knows = (way: WayId) => game.players[me]!.techs.includes(WORKS[way].tech);
      out.push(button('Straßen bauen', command('automate'), { className: 'strong', disabled: !plans.length, sub: !plans.length ? 'alles fertig' : knows('motorway') ? 'samt Autobahn' : knows('rail') ? 'samt Eisenbahn' : 'von selbst' }));
      if (plans.length) out.push(minor(button('Straßenplan', () => openRoads(u), { sub: plans.length === 1 ? '1 Vorschlag' : `${plans.length} Vorschläge` })));
      if (u.moves > 0 && !isWater(game.map.tiles[u.pos]!)) out.push(button('Bauwerke', () => openWork(u), { sub: 'Bergmine, Tunnel' }));
    }
    if (canExplore(u) && free && suggestScouting(game, u) !== null) {
      out.push(button('Erkunden', command('explore'), { className: 'strong', sub: 'zieht selbst los' }));
    }
    const voyage = isShip(u.type) && free && !cargoOf(game, u).length && !game.units.some((x) => x.owner === me && x.task?.kind === 'circle') ? voyagePath(game, u) : null;
    if (voyage) {
      out.push(minor(button('Welt umrunden', command('circle'), { className: 'wide', sub: `Belohnung ${VOYAGE_GOLD} Gold, noch ${rounds(roundsUntil(u, voyage.at(-1)!))}` })));
    }
    const modern = upgradeOption(game, u);
    if (modern && !upgradeObstacle(game, u)) {
      out.push(button('Modernisieren', () => void execute({ type: 'upgrade', unitId: u.id }), {
        className: 'wide', sub: `${UNITS[modern.to].name}, Stärke ${UNITS[modern.to].ranged ?? UNITS[modern.to].strength}, für ${modern.price} Gold`, disabled: modern.price > game.players[me]!.gold,
      }));
    }
    const all = modern && upgradeAllOption(game, me);
    // Reicht das Gold nicht, steht der Preis nur in der Einheitenliste, sonst bliebe wenig Platz für die Karte.
    if (all && all.plans.length > 1 && all.price <= game.players[me]!.gold) {
      out.push(minor(button('Alle modernisieren', confirmUpgradeAll, { className: 'wide', sub: `${all.plans.length} Einheiten für ${all.price} Gold` })));
    }
    if (u.goto !== null || u.work || u.auto || u.task || u.resting) {
      const label = u.task?.kind === 'road' || u.task?.kind === 'shaft' ? 'Bau abbrechen' : u.task?.kind === 'station' ? (u.goto === null ? 'Mithilfe beenden' : 'Marsch abbrechen') : u.task?.kind === 'land' ? 'Fahrt abbrechen' : u.task ? 'Selbst steuern' : u.auto && u.type === 'pioneer' ? 'Selbst steuern' : u.work ? 'Arbeit abbrechen' : u.auto ? 'Selbst steuern' : u.goto !== null ? 'Marsch abbrechen' : 'Wecken';
      out.push(button(label, command('cancelOrder')));
    }
    if (needsOrders(u)) {
      const rest = button(isAir(u.type) ? 'Bereitschaft' : shipUnder(game, u) ? 'An Bord bleiben' : UNITS[u.type].civil ? 'Schlafen' : isWater(game.map.tiles[u.pos]!) ? 'Ankern' : needsEscort(u.type) && cityAt(game, u.pos) ? 'Stationieren' : 'Verschanzen', command('restUnit'), portOf(u) ? { sub: `schützt ${portOf(u)!.name}` } : {});
      out.push(UNITS[u.type].civil && !shipUnder(game, u) ? minor(rest) : rest);
      // Bei der letzten offenen Einheit übernimmt der große Knopf das Aussetzen.
      if (waitingUnits().length > 1 || pending) out.push(minor(button('Aussetzen', command('skipUnit'))));
    }
    return out;
  }

  /** Siedler als zusätzlichen Einwohner in eine eigene Stadt schicken. */
  function helpAction(u: Unit, city: City): HTMLElement {
    const path = city.pos === u.pos ? null : findPath(game, u, city.pos);
    return button(`In ${city.name} mithelfen`, () => {
      select({ unit: u });
      void execute({ type: 'station', unitId: u.id, target: city.pos });
    }, { className: 'wide', sub: `${path ? `Ankunft in ${rounds(roundsUntil(u, path.at(-1)!))}, ` : ''}${helperEffect(game, city, u)}` });
  }

  function cityActions(city: City): HTMLElement[] {
    const out: HTMLElement[] = [];
    const turns = city.build && turnsToBuild(game, city, city.build);
    const price = buyPrice(game, city);
    out.push(button(city.build ? `Baut: ${buildDef(city.build).name}` : 'Bauauftrag wählen', () => openBuild(city), {
      className: price === null ? 'wide strong' : 'strong build',
      sub: city.build ? (turns ? `noch ${rounds(turns)}${price === null ? ' · ändern' : ''}` : 'läuft bis zur nächsten Technologie · ändern') : 'Diese Stadt wartet auf dich',
    }));
    if (price !== null) {
      out.push(button('Kaufen', () => void execute({ type: 'buy', cityId: city.id }), {
        className: 'buy', sub: `${price} Gold`, disabled: price > game.players[me]!.gold,
      }));
    }
    const planned = city.queue?.length ?? 0;
    const queue = button('Bauliste', () => openQueue(city), { sub: planned ? `${planned} geplant${city.auto ? ', dann selbst' : ''}` : city.auto ? 'baut selbst' : 'planen' });
    // Die Truppen sind immer mit einem Tipp erreichbar.
    const guard = garrisonOf(game, city);
    const coming = game.units.find((u) => u.owner === me && u.task?.kind === 'station' && u.type !== 'settler' && u.goto === city.pos);
    const troops = button('Besatzung', () => (coming && !guard.length ? select({ unit: coming }, true) : openGuard(city)), {
      sub: guard.length ? `${guard.length} von ${roomFor(game, city.pos, 'fighter')}` : coming ? 'unterwegs' : 'keine',
    });
    queue.dataset.trio = troops.dataset.trio = '1';
    out.push(queue, troops);
    const value = mood(game, city);
    const calm = button(`Zufriedenheit ${moodValue(value)}`, () => openMood(city), { sub: moodText(value, inhabitants(game, city)) });
    out.push(value < 0 ? calm : minor(calm));
    if (game.players[me]!.techs.includes('luftfahrt')) {
      const planes = planesAt(game, city.pos);
      out.push(minor(button(`Flugzeuge${city.buildings.includes('airport') ? ` ${planes.length}/${HANGAR}` : ''}`, () => openHangar(city), {
        sub: planes.length ? 'ansehen, bauen' : city.buildings.includes('airport') ? 'Flugzeug bauen' : 'braucht Flughafen',
      })));
    }
    const route = routeOf(game, city);
    const partner = route && cityById(route.to);
    if (route && partner) {
      const raider = raiderOf(game, route);
      const trade = button(`Handel: ${partner.name}`, () => openRoutes(city), { sub: raider ? `geplündert von den ${dative(raider.owner)}` : `${routeYield(game, route).gold} Gold je Runde` });
      trade.dataset.name = 'Handel';
      out.push(raider ? trade : minor(trade));
    } else if (canTrade(city)) {
      const any = routeOptions(game, city).length > 0;
      out.push(minor(button('Handelsweg', () => openRoutes(city), { sub: any ? `kostet ${ROUTE_COST} Gold` : 'kein Partner erreichbar', disabled: !any })));
    }
    const focus = el('select');
    focus.setAttribute('aria-label', 'Schwerpunkt der Stadt');
    for (const [id, name] of Object.entries(FOCUS_NAMES)) focus.append(new Option(name, id, false, id === city.focus));
    focus.addEventListener('change', () => void execute({ type: 'setFocus', cityId: city.id, focus: focus.value as Focus }));
    const picker = el('div', '', 'picker');
    picker.append(focus, el('small', 'Schwerpunkt'));
    picker.dataset.name = 'Schwerpunkt';
    out.push(minor(picker));
    return out;
  }

  function renderYields(city: City | null): void {
    $('yields').hidden = !city;
    if (!city) return;
    const y = cityYields(game, city);
    const cells = [
      ['food', 'Nahrung', signed(y.surplus)], ['production', 'Produktion', String(y.production)],
      ['gold', 'Gold', String(y.gold)], ['science', 'Forschung', String(y.science)],
    ] as const;
    $('yields').replaceChildren(...cells.map(([kind, name, value]) => {
      const cell = el('div');
      const label = el('dt');
      label.append(el('i', '', kind), document.createTextNode(name === 'Produktion' ? 'Produkt.' : name));
      cell.append(label, el('dd', value));
      return cell;
    }));
  }

  function nextLabel(): string {
    if (game.outcome) return 'Ergebnis zeigen';
    if (isWatching()) return 'Partie zu zweit';
    if (isReady()) return 'Noch etwas ändern';
    if (aim) return aim.kind === 'city' ? 'Schießen' : aim.plan.taken || aim.plan.dealt ? 'Angreifen' : 'Erbeuten';
    if (pending) return !pending.land ? 'Hierher ziehen' : pending.path.length > 1 ? 'Hinfahren und landen' : 'An Land setzen';
    const units = waitingUnits();
    if (units.some((u) => u.id !== unitId)) return 'Nächste Einheit';
    if (units.length) return 'Einheit aussetzen';
    if (promotable().length) return 'Beförderung wählen';
    const city = idleCities()[0];
    if (city) return `Bauauftrag: ${city.name}`;
    if (needsResearch()) return 'Forschung wählen';
    const trader = tradeCity();
    if (trader) return `Handelsweg: ${trader.name}`;
    const free = idleSpies().length;
    return free > 1 ? 'Spione einsetzen' : free ? 'Spion einsetzen' : 'Runde beenden';
  }

  function refresh(): void {
    updateScene();
    const player = game.players[me]!;
    const income = playerIncome(game, me);
    $('turn').textContent = String(game.turn);
    $('year').textContent = yearName(game.turn);
    $('gold').textContent = String(player.gold);
    $('income').textContent = signed(income.gold);
    $('science').textContent = String(income.science);
    const left = player.research && turnsToResearch(player, player.research, income.science);
    $('research').textContent = player.research ? `${TECHS[player.research].name}${left ? ` (${left})` : ''}` : '';

    const unit = unitById(unitId);
    const city = cityById(cityId);
    let info = { title: 'Alles erledigt', text: 'Tippe auf ein Feld, um mehr zu erfahren.' };
    if (game.outcome) info = { title: 'Die Partie ist zu Ende', text: 'Tippe auf eine Stadt, um sie anzusehen.' };
    else if (isWatching()) info = { title: 'Dein Volk ist besiegt', text: 'Du kannst weiter zusehen, bis die Partie entschieden ist.' };
    else if (isReady()) info = { title: 'Runde beendet', text: waitingText() };
    const foreign = infoTile !== null ? foreignAt(infoTile) : null;
    if (aim) {
      info = describeAttack(aim);
    } else if (pending && unit) {
      info = describeTile(pending.target);
      const party = pending.land ? (landingPlan(game, unit, pending.target)[0]?.units ?? []) : [];
      const others = pending.land ? landingPlan(game, unit, pending.target).slice(1).flatMap((l) => l.units).length : 0;
      const steps = [unit.pos, ...pending.path.map((s) => s.tile)].filter((i) => game.players[me]!.explored[i]);
      const shore = steps.some((i, k) => k > 0 && crossesShore(game.map, unit.type, steps[k - 1]!, i));
      const far = pending.land && (pending.path.length > 1 || !party.length);
      info.text = far ? `Alle an Bord landen dort in ${rounds(roundsUntil(unit, pending.path.at(-1)!))}` : pending.land ? `${party.length === 1 ? `${UNITS[party[0]!.type].name} geht` : `${party.length} Einheiten gehen`} hier an Land${others ? `, ${others} daneben` : ''}` : `Ankunft in ${rounds(roundsUntil(unit, pending.path.at(-1)!))}${shore ? ' · setzt über' : ''}`;
    } else if (unit) info = describeUnit(unit);
    else if (city) info = describeCity(city);
    else if (infoTile !== null) info = foreign ?? describeTile(infoTile);
    $('info-title').textContent = info.title;
    $('info-text').textContent = info.text;
    const commanded = unit ?? (mover && unitById(mover.unitId));
    $('locate').hidden = !commanded;
    if (commanded) $('locate').setAttribute('aria-label', `Standort: Karte zu ${UNITS[commanded.type].name} bewegen`);
    renderYields(city);

    const actions: HTMLElement[] = [];
    if (isReady() && patience() === 0) actions.push(button('Ohne den Mitspieler weiter', goAlone, { className: 'wide strong', sub: 'er ist seit einem Tag nicht da' }));
    if (!game.outcome) {
      if (undoState) actions.push(button('Zurücknehmen', undo));
      const m = mover && unitById(mover.unitId);
      if (m) {
        const { target } = mover!;
        const { land } = mover!;
        const dig = mover!.dig;
        const aboard = !isShip(m.type) && isWater(game.map.tiles[target]!) && game.units.some((u) => u.owner === me && u.pos === target && isShip(u.type));
        if (!dig) actions.push(button(land ? 'Truppen hier an Land setzen' : `${UNITS[m.type].name} ${aboard ? 'an Bord bringen' : isAir(m.type) ? 'hierher verlegen' : 'hierher ziehen'}`, () => {
          select({ unit: m });
          void execute({ type: land ? 'land' : 'moveUnit', unitId: m.id, target });
        }, { className: 'wide strong' }));
        actions.push(...roadAction(m, target), ...shaftAction(m, target));
        const home = m.type === 'settler' ? cityAt(game, target) : undefined;
        if (home?.owner === me) actions.push(helpAction(m, home));
        if (needsEscort(m.type) && cityAt(game, target)?.owner === me) {
          actions.push(button(`${UNITS[m.type].name} hier stationieren`, () => {
            select({ unit: m });
            void execute({ type: 'station', unitId: m.id, target });
          }, { className: 'wide', sub: 'zieht hin und bewacht die Stadt' }));
        }
      }
      if (unit || city) actions.push(...fold(unit ? unitActions(unit) : cityActions(city!), currentHint()?.button));
      const there = infoTile !== null ? cityAt(game, infoTile) : undefined;
      if (foreign && there) actions.push(...spyAction(there));
      if (foreign && relation(game, me, foreign.owner)?.met) actions.push(button('Krieg, Frieden, Verträge', openPeoples, { className: 'wide' }));
    }
    if (game.outcome) {
      if (city) actions.push(button('Stadt ansehen', () => showCity(game, city), { className: 'wide strong', sub: 'Erträge, Gebäude, Truppen' }));
      actions.push(button('Alle Städte', openCities, { className: 'wide', sub: 'auch die der anderen Völker' }));
    }
    $('actions').replaceChildren(...actions);
    $('next').textContent = nextLabel();
    $('next').classList.toggle('calm', isReady() || isWatching());
    showHint();

    updateInsets();
    redraw();
  }

  const currentHint = () => (animating ? null : hints.pick({
    game, player: me, unit: unitById(unitId), city: cityById(cityId), pending: !!pending, targets: scene.targets.size, site: scene.site, next: nextLabel(),
  }));

  function showHint(): void {
    const hint = currentHint();
    hintId = hint?.id ?? null;
    $('hint').hidden = !hint;
    if (hint) $('hint-text').textContent = hint.text;
    for (const b of document.querySelectorAll<HTMLElement>('#actions button, #next')) {
      b.classList.toggle('hinted', !!hint?.button && b.textContent!.startsWith(hint.button));
    }
  }

  let toastTimer = 0;
  function toast(...lines: string[]): void {
    const node = $('toast');
    node.textContent = lines.join('\n');
    node.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = window.setTimeout(() => node.classList.remove('show'), 2200 + 900 * lines.length);
  }

  // ---------- Befehle ----------

  async function execute(cmd: Command): Promise<void> {
    if (animating || sending) return;
    if (link) {
      await request(cmd);
      return;
    }
    const before = game;
    const result = applyCommand(game, me, cmd);
    if (!result.ok) {
      toast(result.reason);
      return;
    }
    game = result.state;
    await carryOut(before, result.events, cmd);
  }

  /** Zeigt, was ein eigener Befehl oder das Rundenende bewirkt hat, und führt zur nächsten Aufgabe. */
  async function carryOut(before: GameState, events: GameEvent[], cmd: Command): Promise<void> {
    if (cmd.type === 'endTurn') passed.clear();
    hints.learn(cmd.type);
    pending = null;
    aim = null;
    mover = null;
    persist();

    freeSpies(events);
    // Zurücknehmen geht nur, solange der Zug nichts verraten hat.
    const harmless = (cmd.type === 'moveUnit' || cmd.type === 'land') && events.every((e) => e.type === 'arrived' || e.type === 'landed' || (e.type === 'step' && !e.revealed.length));
    undoState = harmless && !link ? before : null;
    await play(before, events);
    const sound = cmd.type === 'promote' ? 'promote'
      : soundFor(events, me, (id) => cityById(id)?.owner === me, game.outcome?.player === me);
    if (sound) playSound(sound);

    announce(report(before, events));

    const founded = events.find((e) => e.type === 'cityFounded');
    const fame = cmd.type === 'endTurn' ? [] : voyageNews(events);
    if (events.some((e) => e.type === 'gameOver')) finish();
    else if (cmd.type === 'endTurn') {
      selectNext();
      showNews(newsOf(before, events));
    } else if (founded) {
      select({ city: cityById(founded.cityId)! }, true);
    } else if ('unitId' in cmd && cmd.type !== 'cancelOrder' && !stillBusy(unitById(cmd.unitId)) && waitingUnits().length) {
      // Ist nichts mehr zu tun, bleibt die Auswahl stehen, damit man das Ergebnis sieht.
      selectNext();
    } else {
      refresh();
    }
    if (fame.length) openNews('Weltumrundung', ...fame.map((l) => el('li', l)));
  }

  function finish(): void {
    unveil();
    select(null);
    showResult();
  }

  function announce(news: string[]): void {
    if (news.length) toast(...(news.length > 5 ? [...news.slice(0, 4), `und ${news.length - 4} weitere Meldungen`] : news));
  }

  /** Spione, deren Auftrag erledigt ist, legt der rote Knopf wieder vor. */
  function freeSpies(events: GameEvent[]): void {
    for (const e of events) if (e.type === 'spyIdle' && e.owner === me) markSpies(false, e.spyId);
  }

  /** Wartet die Einheit noch auf etwas? Gefallene tun das nicht. */
  const stillBusy = (u: Unit | null): boolean => !!u && (needsOrders(u) || openPromotions(u) > 0);

  /** Ruhm für die erste Weltumrundung, der eigene wie der fremde. */
  function voyageNews(events: GameEvent[]): string[] {
    const e = events.find((x) => x.type === 'worldCircled');
    if (e?.type !== 'worldCircled') return [];
    if (e.owner === me) return [`Dein Schiff hat als erstes die Welt umrundet! Du bekommst ${VOYAGE_GOLD} Gold, und alle deine Schiffe ziehen von jetzt an ein Feld weiter.`];
    return [relation(game, me, e.owner)?.met ? `Die ${peopleOf(game, e.owner)} haben als Erste die Welt umrundet. Ihre Schiffe sind jetzt schneller.` : 'Ein unbekanntes Volk hat als erstes die Welt umrundet. Seine Schiffe sind jetzt schneller.'];
  }

  /** Wichtiges aus den Zügen der anderen, das man nicht verpassen darf. */
  function newsOf(before: GameState, events: GameEvent[]): string[] {
    const lines = voyageNews(events);
    for (const e of events) {
      if (e.type === 'warDeclared' && e.on === me) lines.push(e.ally === undefined ? `Die ${peopleOf(game, e.by)} erklären dir den Krieg!` : `Die ${peopleOf(game, e.by)} stehen ihren Verbündeten bei, den ${dative(e.ally)}. Auch mit ihnen herrscht jetzt Krieg.`);
      else if (e.type === 'warDeclared' && e.by === me && e.ally !== undefined) lines.push(`Die ${peopleOf(game, e.on)} greifen deine Verbündeten an, die ${peopleOf(game, e.ally)}. Du stehst ihnen bei und bist jetzt im Krieg.`);
      else if (e.type === 'pactEnded' && e.by !== null && e.by !== me && (e.a === me || e.b === me)) lines.push(`Die ${peopleOf(game, e.by)} kündigen ${e.kind === 'ally' ? 'euer Bündnis' : 'das Durchzugsrecht'}. Sei auf der Hut.`);
      else if (e.type === 'built' && isWonder(e.item) && cityById(e.cityId)?.owner === me) lines.push(wonderText.mine(e.item, cityById(e.cityId)!.name));
      else if (e.type === 'wonderLost' && cityById(e.cityId)?.owner === me) lines.push(wonderText.lost(e.item, cityById(e.cityId)!.name, peopleOf(game, cityById(e.to)!.owner)));
      else if (e.type === 'cityCaptured' && e.from === me) lines.push(`Die ${peopleOf(game, e.by)} haben ${before.cities.find((c) => c.id === e.cityId)?.name ?? 'eine Stadt'} erobert.`);
      else if (e.type === 'goalStarted' && e.player !== me) {
        lines.push(`Die ${peopleOf(game, e.player)} bauen in ${cityById(e.cityId)!.name} die ${goalName()}. Wird sie fertig, haben sie gewonnen. Du kannst es verhindern, indem du die Stadt eroberst.`);
      }
    }
    return lines;
  }

  function showNews(lines: string[], title = 'Nachrichten'): void {
    const offers = game.offers.filter((o) => o.to === me).map((o) => {
      const p = o.by;
      if (o.deal) {
        const item = el('li', offerText(game, o));
        const reply = (label: string, accept: boolean) => button(label, () => {
          dialog('news').close();
          void execute({ type: 'answer', with: p, accept });
        });
        const yes = reply(o.deal.kind === 'tribute' ? 'Zahlen' : 'Annehmen', true);
        yes.disabled = -(o.price ?? 0) > game.players[me]!.gold;
        item.append(yes, reply('Ablehnen', false));
        return item;
      }
      const item = el('li', `Die ${peopleOf(game, p)} bieten dir Frieden an.`);
      item.append(button('Annehmen', () => {
        dialog('news').close();
        void execute({ type: 'makePeace', with: p });
      }));
      return item;
    });
    if (!lines.length && !offers.length) return;
    openNews(title, ...lines.map((l) => el('li', l)), ...offers);
  }

  function openNews(title: string, ...items: HTMLElement[]): void {
    if (dialog('news').open) {
      $('news-list').append(...items);
      return;
    }
    $('news-title').textContent = title;
    $('news-list').replaceChildren(...items);
    dialog('news').showModal();
  }

  const dative = (player: number): string => peopleOf(game, player).replace(/([^n])$/, '$1n');

  const spyResult = (mission: keyof typeof MISSIONS, amount: number): string => ({
    research: 'Technologie gestohlen', gold: `${amount} Gold gestohlen`, sabotage: `${amount} Produktion zerstört`, unrest: 'Unruhe gestiftet', watch: 'beobachtet',
  })[mission];

  /** Meldungen in Worten. */
  function report(before: GameState, events: GameEvent[]): string[] {
    const name = (id: number) => cityById(id)?.name ?? '';
    const mine = (id: number) => cityById(id)?.owner === me;
    const met = (p: number) => p === me || !!relation(game, me, p)?.met;
    const out: string[] = [];
    const upgrades = events.filter((e) => e.type === 'upgraded' && e.owner === me);
    for (const e of events) {
      if (e.type === 'built' && mine(e.cityId)) out.push(`${name(e.cityId)}: ${buildDef(e.item).name} fertig${cityById(e.cityId)!.build ? `, jetzt ${buildDef(cityById(e.cityId)!.build!).name}` : ''}`);
      else if (e.type === 'built' && isWonder(e.item)) {
        const { owner } = cityById(e.cityId)!;
        out.push(met(owner) ? `Die ${peopleOf(game, owner)} vollenden ein Weltwunder: ${buildDef(e.item).name}` : `Ein fernes Volk vollendet ein Weltwunder: ${buildDef(e.item).name}`);
      } else if (e.type === 'techDone' && e.player === me) out.push(`${TECHS[e.tech].name} erforscht${unlocks(e.tech, game.length) ? `: ${unlocks(e.tech, game.length)}` : ''}`);
      else if (e.type === 'cityStarved' && mine(e.cityId)) out.push(e.unitId === undefined ? `${name(e.cityId)} hungert und verliert einen Einwohner` : `${name(e.cityId)} hungert, ein Siedler hilft dort nicht mehr mit`);
      else if (e.type === 'unrest' && mine(e.cityId)) out.push(`Unruhe in ${name(e.cityId)}: ${unrestCause(game, cityById(e.cityId)!)}`);
      else if (e.type === 'calm' && mine(e.cityId)) out.push(`In ${name(e.cityId)} ist wieder Ruhe`);
      else if (e.type === 'spyArrived' && e.owner === me) out.push(`Dein Spion ist in ${name(e.cityId)} angekommen`);
      else if (e.type === 'spyIdle' && e.owner === me) out.push(`In ${name(e.cityId)} gibt es nichts mehr zu stehlen, dein Spion beobachtet nur noch`);
      else if (e.type === 'spyDone' && e.owner === me) out.push(`${name(e.cityId)}: ${spyResult(e.mission, e.amount)}`);
      else if (e.type === 'spyDone' && e.on === me) out.push(`Fremde Spione in ${name(e.cityId)}: ${spyResult(e.mission, e.amount)}${buildObstacle(game, cityById(e.cityId)!, 'agency') ? '' : '. Ein Geheimdienst würde schützen'}`);
      else if (e.type === 'spyFailed' && e.owner === me) out.push(e.caught ? `Dein Spion in ${name(e.cityId)} ist aufgeflogen` : `${name(e.cityId)}: Dein Spion scheitert und versucht es erneut`);
      else if (e.type === 'spyFailed' && e.on === me && e.caught) out.push(`Du enttarnst in ${name(e.cityId)} einen Spion der ${peopleOf(game, e.owner)}`);
      else if (e.type === 'cityFounded' && mine(e.cityId)) out.push(`${name(e.cityId)} gegründet`);
      else if (e.type === 'workDone' && unitById(e.unitId)?.owner === me && !unitById(e.unitId)!.auto && !unitById(e.unitId)!.task && !events.some((x) => x.type === 'roadDone' && x.unitId === e.unitId)) out.push(e.kind === 'shaft' ? `Die Bergmine ist fertig: ${shaftEffect(shaftCities(game, e.tile))}` : `${WORKS[e.kind].name}: Arbeit beendet`);
      else if (e.type === 'roadDone' && e.owner === me) out.push(`${game.map.tiles[e.tile]!.tunnel ? 'Der Tunnel' : `Die ${WORKS[e.way].name}`}${cityAt(game, e.tile) ? ` nach ${cityAt(game, e.tile)!.name}` : ''} ist fertig`);
      else if (e.type === 'roadsDone' && e.owner === me) out.push(`Dein Pionier hat alle wichtigen Straßen gebaut${unitById(e.unitId)?.goto != null ? ' und kehrt an Land zurück' : ''}`);
      else if (e.type === 'explored' && e.owner === me) out.push(`${UNITS[unitById(e.unitId)!.type].name}: Hier gibt es nichts mehr zu entdecken${unitById(e.unitId)!.goto !== null ? ', die Einheit kehrt an Land zurück' : ''}`);
      else if (e.type === 'landed' && e.owner === me) out.push(e.count === 1 ? 'Eine Einheit ist an Land gegangen' : `${e.count} Einheiten sind an Land gegangen`);
      else if (e.type === 'orderBlocked' && e.owner === me) out.push(e.reason === 'enemy' ? 'Feind in Sicht, eine Einheit hält an' : 'Der Weg ist versperrt, eine Einheit wartet auf neue Befehle');
      else if (e.type === 'unitLost' && e.owner === me) out.push(`Verloren: ${UNITS[e.unit].name}, besiegt von den ${dative(e.by)}`);
      else if (e.type === 'unitLost' && e.by === me) out.push(`Besiegt: ${UNITS[e.unit].name} der ${peopleOf(game, e.owner)}`);
      else if (e.type === 'unitCaptured' && e.from === me) out.push(`Die ${peopleOf(game, e.by)} erbeuten: ${UNITS[e.unit].name}`);
      else if (e.type === 'unitCaptured' && e.by === me) out.push(`Erbeutet: ${UNITS[e.unit].name}${e.unit === 'settler' ? ' (wird zum Arbeiter)' : ''}`);
      else if (e.type === 'cityCaptured' && e.by === me) out.push(`${name(e.cityId)} ist erobert!`);
      else if (e.type === 'routeOpened' && mine(e.cityId)) out.push(`Handelsweg eröffnet: ${name(e.cityId)} – ${name(e.to)}`);
      else if (e.type === 'routeOpened' && mine(e.to)) out.push(`Die ${peopleOf(game, cityById(e.cityId)!.owner)} handeln jetzt mit ${name(e.to)}`);
      else if (e.type === 'routeClosed' && e.owner === me) out.push(`Handelsweg ${name(e.cityId)} – ${name(e.to)} ist beendet`);
      else if (e.type === 'routeRaided' && e.owner === me) out.push(`Die ${peopleOf(game, e.by)} plündern den Handelsweg ${name(e.cityId)} – ${name(e.to)}`);
      else if (e.type === 'routeRaided' && e.by === me) out.push(`Du plünderst den Handelsweg ${name(e.cityId)} – ${name(e.to)}`);
      else if (e.type === 'upgraded' && e.owner === me && upgrades.length > 1) {
        if (e === upgrades[0]) out.push(`${upgrades.length} Einheiten modernisiert`);
      } else if (e.type === 'upgraded' && e.owner === me) out.push(`Modernisiert: ${UNITS[e.from].name} wird ${UNITS[e.to].name}`);
      else if (e.type === 'met' && (e.a === me || e.b === me)) out.push(`Du begegnest den ${dative(e.a === me ? e.b : e.a)}`);
      else if (e.type === 'peaceMade' && met(e.a) && met(e.b)) {
        out.push(e.a === me || e.b === me ? `Frieden mit den ${dative(e.a === me ? e.b : e.a)}` : `Frieden zwischen ${dative(e.a)} und ${dative(e.b)}`);
      } else if (e.type === 'dealMade' && met(e.by) && met(e.to)) {
        const line = dealNews(game, me, e);
        if (line) out.push(line);
      } else if (e.type === 'pactEnded' && (e.a === me || e.b === me) && (e.by === null || e.by === me)) {
        const other = e.a === me ? e.b : e.a;
        out.push(`${e.kind === 'ally' ? 'Das Bündnis' : 'Das Durchzugsrecht'} mit den ${dative(other)} ist ${e.by === null ? 'abgelaufen' : 'gekündigt'}`);
      } else if (e.type === 'warDeclared' && e.on !== me && !(e.by === me && e.ally !== undefined) && met(e.by) && met(e.on)) {
        out.push(e.by === me ? `Krieg gegen die ${peopleOf(game, e.on)}` : `Krieg zwischen ${dative(e.by)} und ${dative(e.on)}`);
      } else if (e.type === 'eliminated' && e.player !== me && met(e.player)) out.push(`Die ${peopleOf(game, e.player)} sind ausgelöscht`);
    }
    // Bei eigenen Angriffen auch das Ergebnis nennen, die Zahlen auf der Karte verschwinden schnell.
    const own = events.find((e) => e.type === 'combat' && !e.intercepted);
    if (own?.type === 'combat' && own.attacker.owner === me && !events.some((e) => e.type === 'turnStarted')) {
      const { defender } = own;
      const target = defender.city !== undefined ? name(defender.city) : UNITS[before.units.find((u) => u.id === defender.unit)!.type].name;
      if (defender.hp > 0) out.unshift(`${target} verliert ${own.dealt} Leben, es bleiben ${defender.hp}`);
      else if (defender.city !== undefined && !events.some((e) => e.type === 'cityCaptured')) out.unshift(`${target} ist sturmreif. Jetzt kann ein Nahkämpfer die Stadt einnehmen`);
    }
    const duel = events.find((e) => e.type === 'combat' && e.intercepted && e.attacker.owner === me);
    if (duel?.type === 'combat') out.unshift(`Abgefangen: ${UNITS[before.units.find((u) => u.id === duel.attacker.unit)!.type].name} verliert ${duel.taken} Leben, der Jäger ${duel.dealt}`);
    if (exploredShare(before, me) < 1 && exploredShare(game, me) === 1) out.push('Das ganze Land ist erkundet!');
    return out;
  }

  function persist(): void {
    if (seat && link) keepSeat(Object.assign(seat, { turn: game.turn }));
    (seat && link ? saveSlot(`raum-${seat.code}`, link.game!, link.seq) : saveSlot('auto', game)).catch(() => {
      if (warnedAboutSaving) return;
      warnedAboutSaving = true;
      toast('Speichern ist in diesem Browser nicht möglich. Die Partie geht beim Schließen verloren.');
    });
  }

  function undo(): void {
    if (animating || !undoState) return;
    const unit = unitById(unitId);
    game = undoState;
    undoState = null;
    persist();
    const same = unit && unitById(unit.id);
    if (same) select({ unit: same }, true);
    else selectNext();
  }

  /** Zeigt Züge und Kämpfe nacheinander. Ein Tipp auf die Karte überspringt den Rest. */
  async function play(before: GameState, events: GameEvent[]): Promise<void> {
    if (reducedMotion.matches || document.hidden) return;
    const show = stageOf(before, me);
    let visible = visibleTiles(show, me);
    if (!events.some((e) => worthShowing(show, me, e, visible))) return;
    animating = true;
    skipping = false;
    stage = show;
    $('panel').inert = true;
    $('hint').hidden = true;
    try {
      for (const e of events) {
        if (e.type === 'warDeclared') show.relations = game.relations;
        const watch = !skipping && worthShowing(show, me, e, visible);
        if (watch) {
          updateScene();
          if (e.type === 'step') await showStep(e);
          else if (e.type === 'combat') await showCombat(show, e);
        }
        applyEvent(show, me, e);
        if ((e.type === 'step' && e.owner === me) || e.type === 'cityCaptured' || e.type === 'unitLost') visible = visibleTiles(show, me);
      }
    } catch (error) {
      // Der Zug ist längst gerechnet und gespeichert. Ein Fehler beim Zeigen darf das Spiel nicht anhalten.
      console.error(error);
    } finally {
      animating = false;
      stage = null;
      moving = null;
      hits = [];
      $('panel').inert = false;
    }
  }

  function tween(ms: number, frameAt: (f: number) => void): Promise<void> {
    return new Promise((done) => {
      const begin = performance.now();
      const tick = (now: number) => {
        const f = skipping ? 1 : Math.min(1, Math.max(0, (now - begin) / ms));
        frameAt(f);
        redraw();
        if (f < 1) requestAnimationFrame(tick);
        else done();
      };
      requestAnimationFrame(tick);
    });
  }

  async function showStep(e: Extract<GameEvent, { type: 'step' }>): Promise<void> {
    const own = e.owner === me;
    const a = at(e.from);
    const b = beside(e.to, a);
    if (own && !camera.comfortable(b)) flyTo(e.to);
    if (own) playSound('step');
    // Fremde Einheiten, die ins Blickfeld treten, stehen dafür schon auf dem Zielfeld.
    const u = stage!.units.find((x) => x.id === e.unitId);
    if (u && !own && !scene.visible.has(u.pos)) u.pos = e.to;
    await tween(own ? STEP_MS : FOREIGN_STEP_MS, (f) => {
      const k = f * f * (3 - 2 * f);
      moving = { unitId: e.unitId, cargo: e.cargo ?? [], x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k };
    });
    moving = null;
  }

  async function showCombat(show: GameState, e: Extract<GameEvent, { type: 'combat' }>): Promise<void> {
    const involved = e.attacker.owner === me || e.defender.owner === me;
    if (involved && !camera.comfortable(at(e.to))) flyTo(e.to);
    const a = at(e.from);
    const b = beside(e.to, a);
    const id = e.attacker.unit;
    hits = [{ tile: e.to, text: `−${e.dealt}` }, ...(e.taken ? [{ tile: e.from, text: `−${e.taken}` }] : [])];
    const ranged = id === undefined || UNITS[show.units.find((x) => x.id === id)!.type].ranged !== undefined;
    const attacker = id === undefined ? undefined : show.units.find((x) => x.id === id);
    const cargo = attacker ? cargoOf(show, attacker).map((u) => u.id) : [];
    let struck = false;
    const plane = id !== undefined && UNITS[show.units.find((x) => x.id === id)!.type].air !== undefined;
    const reach = plane ? 0.9 : 0.35;
    const impact = plane ? 0.4 : 0.2;
    await tween((involved ? COMBAT_MS : COMBAT_MS / 2) * (plane ? 1.7 : 1), (f) => {
      // Kurzer Vorstoß, dann die Schadenszahlen. Flugzeuge fliegen bis zum Ziel und zurück.
      const lunge = f < 2 * impact ? Math.sin((f / (2 * impact)) * Math.PI) * reach : 0;
      moving = id !== undefined && lunge ? { unitId: id, cargo, x: a.x + (b.x - a.x) * lunge, y: a.y + (b.y - a.y) * lunge } : null;
      if (f >= impact && !struck) {
        struck = true;
        if (!skipping) playSound(ranged ? 'shot' : 'strike');
        applyEvent(show, me, e);
      }
      hitProgress = f;
    });
    hits = [];
    moving = null;
  }

  // ---------- Eingaben ----------

  function onTap(x: number, y: number): void {
    if (animating) {
      skipping = true;
      return;
    }
    const tile = tileAt(game, camera, x, y);
    if (tile < 0) return;
    if (aim?.tile === tile) {
      strike(aim);
      return;
    }
    const target = attacks().get(tile);
    if (target) {
      aim = target;
      pending = null;
      mover = null;
      refresh();
      return;
    }
    const unit = unitById(unitId);
    if (unit && pending?.target === tile) {
      go(unit);
      return;
    }

    const city = cityById(cityId);
    if (city && !game.outcome && workableTiles(game, city).includes(tile)) {
      void execute({ type: 'toggleTile', cityId: city.id, tile });
      return;
    }

    // Eigenes auf dem Feld auswählen, wiederholtes Tippen wechselt zwischen Stadt und Einheiten.
    const here = cityAt(game, tile);
    const choices: { unit?: Unit; city?: City }[] = [
      ...(here && (here.owner === me || game.outcome) ? [{ city: here }] : []),
      // Wer auf Befehle wartet, kommt zuerst dran, danach die Kampfeinheiten.
      ...game.units.filter((u) => u.owner === me && u.pos === tile)
        .sort((a, b) => Number(needsOrders(b)) - Number(needsOrders(a)) || Number(needsEscort(b.type)) - Number(needsEscort(a.type)) || a.id - b.id).map((u) => ({ unit: u })),
    ];
    if (choices.length) {
      const k = choices.findIndex((c) => (c.unit ? c.unit.id === unitId : c.city!.id === cityId));
      if (k >= 0 && choices.length === 1) {
        select({ tile });
        return;
      }
      // In einer Stadt mit vielen Truppen wäre Durchblättern mühsam: Von jeder Einheit führt ein Tipp zur Stadt, von der Stadt zur Liste.
      if (here?.owner === me && !game.outcome && k >= 0 && choices.filter((c) => c.unit && !isAir(c.unit.type)).length > 1) {
        if (k === 0) openGuard(here);
        else select({ city: here });
        return;
      }
      const canJoin = k < 0 && unit && unit.moves > 0 && (isAir(unit.type) ? here !== undefined && !rebaseObstacle(game, unit, here) : findPath(game, unit, tile) !== null);
      // In einen fernen Hafen läuft das Schiff ein, dort steigen ohnehin alle aus.
      const canLand = k < 0 && unit && (!canJoin || distance(game.map, unit.pos, tile) === 1) && landingObstacle(game, unit, tile) === null;
      const full = k < 0 && unit && !canJoin && !canLand && unit.moves > 0 && !isAir(unit.type) && !hasRoom(game, me, tile, [unit, ...cargoOf(game, unit)]);
      select(choices[(k + 1) % choices.length]!);
      if (full) {
        const cramped = here?.owner === me && !here.buildings.includes('barracks') && slotOf(unit!.type) === 'fighter';
        toast(`Dort ist kein Platz mehr: ${cramped ? `In die Stadt passen drei Kampfeinheiten, mit einer Kaserne ${BARRACKS_ROOM}` : `Auf ein Feld passen ${roomFor(game, tile, 'fighter')} Kampfeinheiten, 3 zivile und ein Schiff`}.`);
      }
      if (canLand) {
        mover = { unitId: unit.id, target: tile, land: true };
        refresh();
      } else if (canJoin) {
        mover = { unitId: unit.id, target: tile };
        refresh();
      }
      return;
    }

    aim = null;
    const path = unit && !game.outcome ? findPath(game, unit, tile) : null;
    const cargo = unit && !game.outcome ? cargoOf(game, unit) : [];
    const noLanding = cargo.length ? landingObstacle(game, unit!, tile) : null;
    if (path) {
      pending = { target: tile, path };
      refresh();
    } else if (cargo.length && noLanding === null) {
      pending = { target: tile, path: landingRoute(game, unit!, tile)!, land: true };
      refresh();
    } else {
      const owner = tileOwner(game, tile);
      const barred = unit && owner !== null && owner !== me && !atWar(game, me, owner) && game.players[me]!.explored[tile];
      const enemy = unit && targetAt(game, me, tile) && scene.visible.has(tile);
      select({ tile });
      if (unit?.type === 'pioneer' && game.players[me]!.explored[tile] && isUndug(game.map.tiles[tile]!)) {
        mover = { unitId: unit.id, target: tile, dig: true };
        hints.finish('tunnel');
        refresh();
        return;
      }
      if (barred) toast(`Im Frieden ist das Gebiet der ${peopleOf(game, owner)} gesperrt.`);
      else if (unit && isAir(unit.type)) toast(enemy ? 'Außerhalb der Reichweite. Verlege das Flugzeug in eine nähere Stadt.' : 'Flugzeuge greifen rot markierte Ziele an. In andere Städte kommen sie mit „Verlegen“.');
      else if (unit && !isShip(unit.type) && !canSail(game, me) && game.players[me]!.explored[tile] && isWater(game.map.tiles[tile]!)) {
        toast('Aufs Wasser geht es erst mit der Technologie „Seefahrt“.');
      } else if (noLanding && game.players[me]!.explored[tile] && !isWater(game.map.tiles[tile]!)) {
        toast(noLanding);
      } else if (unit && isShip(unit.type) && game.players[me]!.explored[tile] && !isWater(game.map.tiles[tile]!)) {
        toast('Schiffe fahren nur auf Wasser und in eigene Städte.');
      } else if (unit && needsEscort(unit.type) && canSail(game, me) && findPath(game, unit, tile, false)) {
        toast('Übers Meer brauchen Kampfeinheiten ein Schiff. Lege eines ans Ufer und bringe sie an Bord.');
      } else if (enemy && !UNITS[unit.type].civil) toast('Dieses Ziel ist noch zu weit weg. Zieh zuerst näher heran.');
    }
  }

  /** Führt den vorgemerkten Weg oder Landgang aus. */
  function go(unit: Unit): void {
    if (pending) void execute({ type: pending.land ? 'land' : 'moveUnit', unitId: unit.id, target: pending.target });
  }

  function strike(a: Attack): void {
    if (a.kind === 'unit') void execute({ type: 'attack', unitId: unitId!, target: a.tile });
    else void execute({ type: 'cityAttack', cityId: cityId!, target: a.tile });
  }

  function openPeoples(): void {
    showPeoples(game, me, {
      declareWar: (on) => ask(`Krieg gegen die ${peopleOf(game, on)}?`, `${isHuman(game, on) ? 'Frieden gibt es erst wieder, wenn ihr beide zustimmt.' : 'Sie werden dich angreifen, sobald sie können. Frieden gibt es frühestens nach sechs Runden.'}${game.routes.some(tradesWith(game, me, on)) ? ' Eure Handelswege enden sofort.' : ''}`, 'Krieg erklären',
        () => void execute({ type: 'declareWar', on })),
      makePeace: (other) => void execute({ type: 'makePeace', with: other }),
      negotiate: openDeals,
    });
  }

  function openDeals(other: number): void {
    chooseDeal(game, me, other, {
      propose: (deal) => void execute({ type: 'propose', with: other, deal }),
      answer: (accept) => void execute({ type: 'answer', with: other, accept }),
      end: () => ask('Vertrag kündigen?', `Durchzug${allied(game, me, other) ? ' und Bündnis mit' : ' bei'} den ${dative(other)} enden sofort. Krieg ist frühestens in fünf Runden möglich.`, 'Kündigen', () => void execute({ type: 'endPact', with: other })),
    });
  }

  function openBuild(city: City): void {
    chooseBuild(game, city, (item) => void execute({ type: 'setBuild', cityId: city.id, item }), () => void execute({ type: 'autoBuild', cityId: city.id, on: true }));
  }

  function openQueue(city: City): void {
    // Das Fenster kommt nach jeder Änderung wieder, so lassen sich mehrere Aufträge nacheinander planen.
    const again = () => {
      const now = cityById(city.id);
      if (now?.owner === me && !animating && !game.outcome) openQueue(now);
    };
    const change = (cmd: Command) => void execute(cmd).then(again);
    chooseQueue(game, city, {
      set: (items) => change({ type: 'setQueue', cityId: city.id, items }),
      auto: (on, all) => change({ type: 'autoBuild', cityId: city.id, on, ...(all ? { all } : {}) }),
      back: again,
    });
  }

  function openMood(city: City): void {
    hints.finish('zufriedenheit');
    showHint();
    showMood(game, city, {
      build: (item) => void execute({ type: 'setBuild', cityId: city.id, item }),
      trade: () => openRoutes(city),
      peoples: openPeoples,
      guard: () => openGuard(city),
    });
  }

  function openGuard(city: City): void {
    chooseGuard(game, city, unitStatus, {
      station: (unitId) => void execute({ type: 'station', unitId, target: city.pos }),
      select: (id) => select({ unit: unitById(id)! }),
      build: () => openBuild(city),
      barracks: () => void execute({ type: 'setBuild', cityId: city.id, item: 'barracks' }),
    });
  }

  /** Alle eigenen Einheiten auf einem Feld. */
  function openStack(tile: number): void {
    showStack(game, me, tile, unitId, unitStatus, (u) => select({ unit: u }));
  }

  /** Liste aller Einheiten. Zur gewählten springt die Karte immer, damit man sie sofort sieht. */
  /** Fragt vor der großen Ausgabe nach und zeigt, was aus den Einheiten wird. */
  function confirmUpgradeAll(): void {
    const all = upgradeAllOption(game, me);
    if (!all || animating) return;
    const kinds = new Map<string, number>();
    for (const { unit, to } of all.plans) {
      const change = `${UNITS[unit.type].name} → ${UNITS[to].name}`;
      kinds.set(change, (kinds.get(change) ?? 0) + 1);
    }
    const changes = [...kinds].map(([change, n]) => (n > 1 ? `${n} × ${change}` : change)).join(', ');
    ask('Alle modernisieren?', `${changes}. Das kostet ${all.price} Gold${all.price < all.single ? ` statt einzeln ${all.single}` : ''}. Danach ziehen diese Einheiten erst in der nächsten Runde wieder.`,
      `Für ${all.price} Gold modernisieren`, () => void execute({ type: 'upgradeAll' }));
  }

  function openUnits(): void {
    if (animating) return;
    hints.finish('einheiten');
    showUnits(game, me, unitId, unitStatus, (u) => {
      select({ unit: u });
      flyTo(u.pos);
    }, confirmUpgradeAll);
  }

  function openRoads(u: Unit): void {
    chooseRoad(game, u, (road) => void execute({ type: 'buildRoad', unitId: u.id, from: road.from, target: road.to, ...(road.direct ? { direct: true } : {}), ...(road.way ? { way: road.way } : {}) }));
  }

  function openWork(u: Unit): void {
    hints.finish('tunnel');
    showHint();
    chooseWork(game, u, {
      work: (kind) => void execute({ type: 'work', unitId: u.id, kind }),
      tunnel: () => toast('Tippe auf das Gebirge, durch das der Weg führen soll.'),
      shaft: (target) => void execute({ type: 'dig', unitId: u.id, target }),
    });
  }

  function openBases(u: Unit): void {
    chooseBase(game, u, (target) => void execute({ type: 'moveUnit', unitId: u.id, target }));
  }

  function openHangar(city: City): void {
    chooseHangar(game, city, { select: (id) => select({ unit: unitById(id)! }), build: (item) => void execute({ type: 'setBuild', cityId: city.id, item }) });
  }

  const spyActions = {
    send: (spyId: number, city: number, mission: keyof typeof MISSIONS) => {
      markSpies(true, spyId);
      void execute({ type: 'sendSpy', spyId, cityId: city, mission });
    },
    recall: (spyId: number) => {
      markSpies(true, spyId);
      void execute({ type: 'recallSpy', spyId });
    },
    protect: (id: number) => {
      select({ city: cityById(id)! }, true);
      void execute({ type: 'setBuild', cityId: id, item: 'agency' });
    },
  };

  /** Legt alle freien Spione auf einmal vor. Wer das Fenster schließt, lässt sie, wo sie sind, und wird nicht noch einmal gefragt. */
  function offerSpies(): void {
    const free = idleSpies();
    const ids = free.map((s) => s.id);
    markSpies(true, ...ids);
    refresh();
    if (free.length === 1) {
      chooseTarget(game, free[0]!, spyActions);
      return;
    }
    chooseIdleSpies(game, free, {
      all: async () => {
        for (const id of ids) {
          const spy = game.spies.find((s) => s.id === id);
          const plan = spy && suggestMission(game, spy);
          if (plan) await execute({ type: 'sendSpy', spyId: id, cityId: plan.city.id, mission: plan.mission });
        }
        toast(`${ids.length} Spione sind unterwegs`);
      },
      one: (spy) => {
        // Die übrigen legt der rote Knopf danach wieder vor.
        markSpies(false, ...ids.filter((id) => id !== spy.id));
        refresh();
        chooseTarget(game, spy, spyActions);
      },
    });
  }

  /** Knopf an einer fremden Stadt: ihr Spion oder der nächste freie. */
  function spyAction(city: City): HTMLElement[] {
    const own = spiesOf(game, me);
    if (!own.length || spyObstacle(game, me, city)) return [];
    const here = own.find((s) => s.city === city.id);
    const free = here ?? own.find((s) => s.city === null) ?? own.find((s) => s.mission === 'watch');
    if (!free) return [button('Spion schicken', () => showSpies(game, me, spyActions), { className: 'wide', sub: 'alle sind im Einsatz' })];
    return [button(here ? 'Spion' : 'Spion schicken', () => chooseMission(game, free, city, spyActions), { className: 'wide', sub: here ? spyStatus(game, here) : 'Auftrag wählen' })];
  }

  function openRoutes(city: City): void {
    chooseRoute(game, city, {
      open: (to) => void execute({ type: 'openRoute', cityId: city.id, to }),
      close: () => void execute({ type: 'closeRoute', cityId: city.id }),
    });
    // Schließt man die Auswahl ohne Entscheidung, geht es mit dem nächsten Punkt weiter.
    dialog('chooser').addEventListener('close', refresh, { once: true });
  }

  function openResearch(): void {
    chooseResearch(game, me, (tech) => void execute({ type: 'setResearch', tech }), (tech, price) => {
      ask(`${TECHS[tech].name} kaufen?`, `Das kostet ${price} von deinen ${game.players[me]!.gold} Gold. Die Technologie ist dann schon nächste Runde erforscht.`,
        `Für ${price} Gold kaufen`, () => void execute({ type: 'buyResearch' }));
    });
  }

  function onNext(): void {
    if (animating || sending) return;
    if (isWatching()) {
      openRoom();
      return;
    }
    if (isReady()) {
      // Ein versehentlicher Doppeltipp auf „Runde beenden“ soll sie nicht gleich wieder öffnen.
      if (performance.now() - readyAt > 800) setReady(false);
      return;
    }
    if (aim) {
      strike(aim);
      return;
    }
    if (game.outcome) {
      showResult();
      return;
    }
    const unit = unitById(unitId);
    if (unit && pending) {
      go(unit);
      return;
    }
    const units = waitingUnits();
    const current = units.find((u) => u.id === unitId);
    if (current) {
      if (units.length === 1) {
        void execute({ type: 'skipUnit', unitId: current.id });
        return;
      }
      passed.add(current.id);
    }
    const waiting = units.find((u) => u !== current);
    if (waiting) {
      select({ unit: waiting }, true);
      return;
    }
    const promoted = promotable()[0];
    if (promoted) {
      select({ unit: promoted }, true);
      return;
    }
    const city = idleCities()[0];
    if (city) {
      select({ city }, true);
      openBuild(city);
    } else if (needsResearch()) {
      openResearch();
    } else if (tradeCity()) {
      const trader = tradeCity()!;
      select({ city: trader }, true);
      openRoutes(trader);
      offeredTrade.add(trader.id);
    } else if (idleSpies().length) {
      offerSpies();
    } else {
      void execute({ type: 'endTurn' });
    }
  }

  /** Nach dem Ende gibt es nichts mehr zu verbergen: Die ganze Welt liegt offen. */
  function unveil(): void {
    if (!game.outcome) return;
    game = { ...game, players: game.players.map((p, i) => (i === me ? { ...p, explored: p.explored.map(() => 1) } : p)) };
  }

  function openCities(): void {
    showAllCities(game, me, cityId, (c) => {
      select({ city: c });
      flyTo(c.pos);
    });
  }

  function showResult(): void {
    const { reason, player: winner } = game.outcome!;
    const won = winner === me;
    const solo = game.players.length === 1;
    const they = `Die ${peopleOf(game, winner)}`;
    const when = `im Jahr ${yearName(game.turn)} (Runde ${game.turn})`;
    const end = `im Jahr ${yearName(game.turn)} nach ${lastTurn(game)} Runden`;
    const [title, text] = {
      science: won ? ['Sieg durch Wissenschaft!', `Du hast die ${goalName()} ${when} vollendet.`]
        : ['Niederlage', `${they} haben ${when} die ${goalName()} vollendet.`],
      conquest: won ? ['Sieg durch Eroberung!', `Im Jahr ${yearName(game.turn)}, in Runde ${game.turn}, gehören dir alle Hauptstädte.`]
        : ['Niederlage', `${they} haben ${when} alle Hauptstädte erobert.`],
      eliminated: ['Niederlage', `${they} haben ${when} deine letzte Stadt erobert.`],
      time: solo ? ['Die Zeit ist um', `So steht dein Reich ${end} da.`]
        : won ? ['Sieg nach Punkten!', `Dein Reich ist ${end} das größte.`]
        : ['Niederlage nach Punkten', `${they} haben ${end} das größte Reich.`],
    }[reason] as [string, string];
    $('result-new').textContent = link ? 'Partie abschließen' : 'Neue Partie';
    $('result-title').textContent = title;
    $('result-text').textContent = text;
    const s = score(game, me);
    const ranking = game.players
      .map((_, p) => ({ p, n: isAlive(game, p) ? score(game, p).total : 0 }))
      .sort((a, b) => b.n - a.n || a.p - b.p);
    const rows: [string, number, string][] = [
      ['Einwohner', s.people, ''], ['Städte', s.cities, ''], ['Technologien', s.techs, ''], ['Gebiet', s.land, ''], ['Weltwunder', s.wonders, ''], ['Punkte', s.total, 'total'],
      ...(solo ? [] : ranking.map(({ p, n }, k): [string, number, string] => [`${k + 1}. ${peopleOf(game, p)}${p === me ? ' (du)' : ''}`, n, k ? '' : 'total'])),
    ];
    $('result-score').replaceChildren(...rows.flatMap(([label, n, cls]) => [el('dt', label, cls), el('dd', String(n), cls)]));
    if (!dialog('result').open) dialog('result').showModal();
  }

  // ---------- Partie zu zweit ----------

  /** Raum, der noch auf den zweiten Menschen wartet. Er bleibt verbunden, während man allein spielt. */
  let lounge: Link | null = null;
  /** Raum, für den gerade ein Volk gewählt wird. */
  let joining = '';
  /** Ab dann darf die Runde ohne den Mitspieler enden. */
  let patienceEnds: number | null = null;
  /** Runde der letzten Übersicht, um ein neues Rundenende von einer Störung zu unterscheiden. */
  let roomTurn = 0;
  let withdrawing = false;
  /** Zeitpunkt, zu dem man die Runde beendet hat. */
  let readyAt = 0;
  /** Meldungen aus Zügen, die während der eigenen Abwesenheit geschehen sind. */
  let missed: { news: string[]; lines: string[]; turn: number } | null = null;

  const patience = (): number | null => (patienceEnds === null ? null : Math.max(0, patienceEnds - Date.now()));

  function waitingText(): string {
    if (!link!.online) return 'Keine Verbindung zum Server. Das Spiel versucht es von selbst weiter.';
    const wait = patience();
    const partner = room!.seats[1 - me];
    const later = wait && partner && !partner.online ? ` In ${Math.ceil(wait / 3600_000)} Std. kannst du ohne sie weiterspielen.` : '';
    return `${partnerText(room!)}${later || ' Danach geht es weiter.'}`;
  }

  /** Schickt einen eigenen Befehl an den Server. Gezeigt wird er, wenn die Bestätigung kommt. */
  async function request(cmd: Command): Promise<void> {
    if (cmd.type === 'revealMap') return;
    if (cmd.type === 'endTurn') {
      setReady(true);
      return;
    }
    sending = true;
    const reason = await link!.command(cmd).finally(() => (sending = false));
    if (reason !== null) toast(reason);
  }

  function setReady(on: boolean): void {
    withdrawing = !on;
    if (on) readyAt = performance.now();
    if (!link!.tell({ t: 'ready', on })) toast('Keine Verbindung zum Server. Versuche es gleich noch einmal.');
    else if (on) select(null);
  }

  function goAlone(): void {
    ask('Ohne den Mitspieler weiter?', 'Die Runde endet jetzt. Seine Einheiten bleiben stehen, seine Städte arbeiten weiter.', 'Runde beenden', () => {
      if (!link?.tell({ t: 'force' })) toast('Keine Verbindung zum Server.');
    });
  }

  /** Ein bestätigter Befehl, der eigene oder ein fremder. */
  async function follow({ before, game: now, events, entry, rest, late }: Step): Promise<void> {
    game = now;
    const round = entry.cmd.type === 'endTurn';
    if (round) for (const id of ['chooser', 'confirm']) dialog(id).close();
    if (late) {
      catchUp(before, events, entry, rest);
      return;
    }
    if (round || entry.by === me) {
      await carryOut(before, events, entry.cmd);
      return;
    }
    persist();
    await play(before, events);
    const sound = soundFor(events, me, (id) => cityById(id)?.owner === me, game.outcome?.player === me);
    if (sound && events.some((e) => e.type === 'combat' || e.type === 'warDeclared')) playSound(sound);
    if (game.outcome) {
      finish();
      return;
    }
    keepSelection(before);
    announce(report(before, events));
    const news = [...farewell(entry.by, entry.cmd), ...newsOf(before, events)];
    if (news.length || (entry.cmd.type === 'makePeace' && entry.cmd.with === me)) showNews(news);
  }

  const farewell = (by: number, cmd: Command): string[] =>
    (cmd.type === 'retire' ? [`Dein Mitspieler hat die Partie verlassen. Der Computer führt die ${peopleOf(game, by)} weiter.`] : []);

  /** Sammelt, was in Abwesenheit geschah, und zeigt es am Ende auf einmal. */
  function catchUp(before: GameState, events: GameEvent[], { by, cmd }: Entry, rest: number): void {
    missed ??= { news: [], lines: [], turn: before.turn };
    freeSpies(events);
    if (by !== me || cmd.type === 'endTurn') {
      missed.news.push(...farewell(by, cmd), ...newsOf(before, events));
      missed.lines.push(...report(before, events));
    }
    if (rest) return;
    const { news, lines, turn } = missed;
    missed = null;
    persist();
    if (game.outcome) {
      finish();
      return;
    }
    if (game.turn === turn) keepSelection(before);
    else {
      passed.clear();
      selectNext();
      toast(`Runde ${game.turn} hat begonnen`);
    }
    showNews([...news, ...lines.slice(-8)], 'Während du weg warst');
  }

  /** Behält die Auswahl, solange es sie noch gibt. Vorgemerkte Ziele bleiben, wenn die Einheit noch am selben Ort steht. */
  function keepSelection(before: GameState): void {
    const unit = unitById(unitId);
    const city = cityById(cityId);
    const was = before.units.find((u) => u.id === unitId);
    if ((unitId !== null && unit?.owner !== me) || (cityId !== null && city?.owner !== me)) {
      select(null);
      return;
    }
    if (unit?.pos !== was?.pos) pending = null;
    if (mover && unitById(mover.unitId)?.owner !== me) mover = null;
    if (aim) aim = attacks().get(aim.tile) ?? null;
    refresh();
  }

  function showView(view: RoomView): void {
    const last = room;
    room = view;
    patienceEnds = view.patience === null ? null : Date.now() + view.patience;
    if (last?.seats[me]?.ready && !view.seats[me]!.ready && roomTurn === game.turn && !withdrawing && !game.outcome) toast('Dein Mitspieler greift dich an. Deine Runde ist wieder offen.');
    roomTurn = game.turn;
    withdrawing = false;
    showConnection();
  }

  function showConnection(): void {
    renderPartner(seat, room, !!link?.online);
    if (!animating) refresh();
  }

  /** Verbindet mit einem Raum. Ohne bekannten Stand wartet er noch auf den Beginn der Partie. */
  function connect(to: Seat, known: { state: GameState; seq?: number } | null, eager = false): Link {
    let view: RoomView | null = null;
    const self: Link = new Link(to, known && known.seq !== undefined ? { seq: known.seq, game: known.state } : null, {
      state: (now) => {
        const fresh = link !== self;
        if (!fresh) {
          const before = game;
          game = now;
          persist();
          unveil();
          if (before.turn !== now.turn) passed.clear();
          pending = null;
          if (now.outcome && !before.outcome) finish();
          else keepSelection(before);
          return;
        }
        to.other = now.players[1 - to.place]!.civ;
        keepSeat(to);
        saveSlot(`raum-${to.code}`, now, self.seq).catch(() => undefined);
        if (eager || dialog('online').open) enter(to, self, view);
        else if (dialog('confirm').open) toast('Dein Mitspieler ist da. Du findest die Partie im Menü unter „Zu zweit spielen“.');
        else ask('Dein Mitspieler ist da!', `Die ${CIVS[to.other].people} sind deinem Raum beigetreten. Deine eigene Partie ist gespeichert, du kannst jederzeit zurück.`, 'Partie beginnen', () => enter(to, self, view));
      },
      step: async (step) => {
        if (link === self) await follow(step);
        else saveSlot(`raum-${to.code}`, step.game, self.seq).catch(() => undefined);
      },
      room: (now) => {
        view = now;
        if (link === self) showView(now);
      },
      connected: () => {
        if (link === self) showConnection();
      },
      gone: () => {
        forget(to);
        if (link !== self) {
          if (lounge === self) lounge = null;
          return;
        }
        void home().then(() => openNews('Partie beendet', el('li', 'Diese gemeinsame Partie gibt es nicht mehr.')));
      },
      outdated: () => openNews('Neue Version nötig', el('li', 'Der Server spielt schon nach neueren Regeln. Schließe das Spiel ganz und öffne es dann wieder.')),
    }, (code) => new WebSocket(socketUrl(code)));
    return self;
  }

  /** Wechselt in eine Partie zu zweit. */
  function enter(to: Seat, by: Link, view: RoomView | null = null): void {
    if (link !== by) link?.close();
    if (lounge === by) lounge = null;
    link = by;
    seat = to;
    room = view;
    me = to.place;
    missed = null;
    patienceEnds = view?.patience == null ? null : Date.now() + view.patience;
    setSetting('tisch', to.code);
    for (const d of document.querySelectorAll('dialog')) d.close();
    begin(by.game!);
    roomTurn = game.turn;
    renderPartner(seat, room, by.online);
    if (game.outcome) showResult();
  }

  /** Zurück zur Partie für sich allein. */
  async function home(): Promise<void> {
    link?.close();
    link = seat = room = null;
    me = 0;
    sending = false;
    setSetting('tisch', '');
    renderPartner(null, null, false);
    for (const d of document.querySelectorAll('dialog')) d.close();
    const own = await loadSlot('auto').catch(() => null);
    begin(own ?? newGame(randomSeed(), DEFAULTS));
    if (!own) openSetup(DEFAULTS, 'first');
  }

  function forget(gone: Seat): void {
    dropSeat(gone.code);
    dropSave(`raum-${gone.code}`).catch(() => undefined);
  }

  function leaveSeat(from: Seat): void {
    const by = seat?.code === from.code ? link : lounge?.ticket.code === from.code ? lounge : null;
    // Ist die Partie entschieden, braucht der Server den Abschied nicht mehr.
    if (!by || (!by.tell({ t: 'leave' }) && !(by === link && game.outcome))) {
      toast('Dafür brauchst du eine Verbindung zum Server. Versuche es gleich noch einmal.');
      return;
    }
    by.close();
    forget(from);
    if (by === lounge) lounge = null;
    else void home();
  }

  const lobby = {
    host: () => openSetup({ ...DEFAULTS, civ: game.players[me]!.civ, rivals: 1 }, 'host'),
    join: async (code: string) => {
      const mine = loadSeats().find((s) => s.code === code);
      if (mine) {
        dialog('online').close();
        openSeat(mine);
        return;
      }
      const info = await lookUp(code);
      if (!info.open) throw new Error('In diesem Raum spielen schon zwei.');
      joining = code;
      dialog('online').close();
      openSetup({ ...info.setup, civ: game.players[me]!.civ }, { guest: info.setup, summary: describeSetup(info.setup) });
    },
    open: (to: Seat) => openSeat(to),
    leave: leaveSeat,
    home: () => void home(),
  };

  const openLobby = (code = '') => showLobby(seat?.code ?? null, lobby, code);
  const openRoom = () => seat && showRoom(seat, room, !!link?.online, !!game.outcome, lobby);

  function openSeat(to: Seat): void {
    if (seat?.code === to.code) return;
    void loadSave(`raum-${to.code}`).catch(() => null).then((known) => {
      if (known) enter(to, connect(to, known));
      else wait(to);
    });
  }

  /** Hält den Raum offen und zeigt den Code. */
  function wait(to: Seat, eager = false): void {
    if (lounge?.ticket.code !== to.code) {
      lounge?.close();
      lounge = connect(to, null, eager);
    }
    if (!eager) showWaiting(to, lobby);
  }

  async function host(options: GameSetup): Promise<void> {
    toast('Raum wird eröffnet …');
    try {
      const ticket = await createRoom(options);
      const to: Seat = { ...ticket, civ: options.civ, place: 0 };
      keepSeat(to);
      wait(to);
    } catch (error) {
      toast((error as Error).message);
    }
  }

  async function joinAs(civ: CivId): Promise<void> {
    toast('Du trittst bei …');
    try {
      const to: Seat = { ...(await joinRoom(joining, civ)), civ, place: 1 };
      keepSeat(to);
      wait(to, true);
    } catch (error) {
      toast((error as Error).message);
    }
  }

  /** Sieht beim Start nach, ob inzwischen jemand einem wartenden Raum beigetreten ist. */
  async function checkWaiting(): Promise<void> {
    const open = loadSeats().find((s) => !s.other);
    if (open && !lounge) lounge = connect(open, null);
  }

  function acceptInvitation(): void {
    const code = HAS_SERVER ? invitedTo() : null;
    if (!code) return;
    forgetInvitation();
    openLobby(code);
  }

  function begin(state: GameState): void {
    // Wer den Stand einer gemeinsamen Partie allein lädt, spielt gegen den Computer weiter.
    game = !link && (state.humans.length !== 1 || state.humans[0] !== 0) ? { ...state, humans: [0] } : state;
    unveil();
    undoState = null;
    hints.restart();
    passed.clear();
    offeredTrade.clear();
    recallOfferedSpies();
    cancelAnimationFrame(cameraFlight);
    camera.zoom = Math.max(1, camera.minZoom);
    persist();
    selectNext();
    const own = [...game.cities, ...game.units].find((x) => x.owner === me) ?? game.cities[0]!;
    const focus = unitById(unitId)?.pos ?? cityById(cityId)?.pos ?? own.pos;
    camera.centerOn(at(focus));
    redraw();
  }

  // ---------- Verdrahtung ----------

  const click = (id: string, fn: () => void) => $(id).addEventListener('click', fn);
  for (const b of document.querySelectorAll<HTMLElement>('[data-close]')) {
    b.addEventListener('click', () => b.closest('dialog')!.close());
  }
  const fromMenu = (id: string, fn: () => void) => click(id, () => {
    dialog('menu').close();
    fn();
  });
  const openSaves = setupSaves(() => game, begin, toast);
  const openSetup = setupNewGame((options, mode) => {
    if (mode === 'host') void host(options);
    else if (typeof mode === 'object') void joinAs(options.civ);
    else begin(newGame(randomSeed(), options));
  });
  const chooseNewGame = () => openSetup({
    civ: game.players[me]!.civ, rivals: game.players.length > 1 ? game.players.length - 1 : DEFAULTS.rivals, difficulty: game.difficulty, world: game.world, length: game.length,
  });

  const labelToggles = () => {
    $('sound-toggle').textContent = soundOn() ? 'Töne: an' : 'Töne: aus';
    $('hints-toggle').textContent = hints.on ? 'Hinweise: an' : 'Hinweise: aus';
  };
  click('sound-toggle', () => {
    setSound(!soundOn());
    labelToggles();
  });
  click('hints-toggle', () => {
    hints.toggle(!hints.on);
    labelToggles();
    refresh();
  });
  click('units-find', openUnits);
  click('locate', locate);
  click('overview-toggle', () => {
    setSetting('uebersicht', getSetting('uebersicht') === 'aus' ? 'an' : 'aus');
    updateInsets();
    redraw();
  });
  click('hint-close', () => {
    if (hintId) hints.finish(hintId);
    refresh();
  });
  click('next', onNext);
  click('research-open', () => {
    if (!animating && !game.outcome) openResearch();
  });
  let taps: number[] = [];
  document.querySelector('#top .round')!.addEventListener('click', () => {
    const now = performance.now();
    taps = [...taps.filter((t) => now - t < 3000), now];
    if (taps.length < 7) return;
    taps = [];
    void execute({ type: 'revealMap' });
  });
  click('menu-open', () => {
    if (animating) return;
    $('standing').textContent = `${yearName(game.turn)} · Runde ${game.turn} von ${lastTurn(game)} · ${score(game, me).total} Punkte · ${WORLDS[game.world].name}, ${LENGTHS[game.length].name.toLowerCase()} · ${Math.floor(exploredShare(game, me) * 100)} % erkundet${game.players.length > 1 ? ` · ${DIFFICULTIES[game.difficulty].name}` : ''}`;
    labelToggles();
    $('spies-open').hidden = !!game.outcome || !spiesOf(game, me).length;
    $('online-open').hidden = !HAS_SERVER;
    $('saves-open').hidden = $('new-game').hidden = !!link;
    $('seed').textContent = String(game.seed);
    dialog('menu').showModal();
  });
  fromMenu('show-all', () => {
    cancelAnimationFrame(cameraFlight);
    if (cityId !== null) select(null);
    camera.showAll();
    redraw();
  });
  fromMenu('saves-open', openSaves);
  fromMenu('online-open', () => (link ? openRoom() : openLobby()));
  click('partner', openRoom);
  fromMenu('help-open', () => {
    $('solo').hidden = game.players.length > 1;
    $('help-online').hidden = !HAS_SERVER;
    dialog('help').showModal();
  });
  fromMenu('peoples-open', openPeoples);
  fromMenu('units-open', openUnits);
  fromMenu('wonders-open', () => showWonders(game, me, (c) => {
    select(c.owner === me || game.outcome ? { city: c } : { tile: c.pos });
    flyTo(c.pos);
  }));
  fromMenu('spies-open', () => showSpies(game, me, spyActions));
  fromMenu('new-game', () => {
    if (game.outcome || game.turn === 1) chooseNewGame();
    else ask('Neue Partie beginnen?', 'Die laufende Partie geht dabei verloren, wenn du sie nicht vorher sicherst.', 'Neue Partie', chooseNewGame);
  });
  click('result-new', () => {
    dialog('result').close();
    if (seat) leaveSeat(seat);
    else chooseNewGame();
  });

  click('result-review', () => showReview(game, me));
  click('result-cities', () => {
    dialog('result').close();
    openCities();
  });

  // `standalone` gibt es nur in Safari auf iOS: false heißt, die Seite läuft noch im Browser.
for (const p of document.querySelectorAll<HTMLElement>('.install')) p.hidden = (navigator as { standalone?: boolean }).standalone !== false;

  setupSound();
  updateScene();
  window.addEventListener('resize', resize);
  resize();
  // Eine offene Partie zu zweit geht dort weiter, wo dieses Gerät sie zuletzt gesehen hat.
  const table = HAS_SERVER ? loadSeats().find((s) => s.code === getSetting('tisch')) : undefined;
  const known = table && (await loadSave(`raum-${table.code}`).catch(() => null));
  if (table && known) enter(table, connect(table, known));
  else begin(game);
  gestures = attachGestures(canvas, camera, { change: redraw, tap: onTap, grab: () => cancelAnimationFrame(cameraFlight) });
  // Bittet den Browser, Spielstände nicht bei Speichermangel zu löschen.
  void navigator.storage?.persist?.().catch(() => false);

  // Wer noch keine Partie hat, wählt zuerst Volk und Gegner. Alles Weitere erklären die Hinweise.
  const wake = () => {
    if (document.visibilityState !== 'visible') return;
    link?.wake();
    lounge?.wake();
    if (link && !animating) refresh();
  };
  document.addEventListener('visibilitychange', wake);
  window.addEventListener('online', wake);
  window.addEventListener('hashchange', acceptInvitation);
  if (HAS_SERVER && !link) void checkWaiting();

  if (HAS_SERVER && invitedTo()) acceptInvitation();
  else if (!saved && !link) openSetup(DEFAULTS, 'first');
  else if (getSetting('neues') !== NEWS) {
    // Wer aus einer Fassung vor den Hinweisen kommt, braucht die Einführung nicht mehr von selbst.
    if (getSetting('neues') === null) hints.toggle(false);
    // Wer in früheren Fassungen auf dem Meer liegen geblieben ist, meldet sich wieder.
    if (Number(getSetting('neues')) < 24) for (const u of game.units) if (u.owner === me && u.resting && !shipUnder(game, u) && shoreFor(game, u) !== null) u.resting = false;
    refresh();
    openNews('Neu in dieser Fassung', ...[
      ...(HAS_SERVER ? ['Zu zweit spielen: Eröffne im Menü eine Partie und schicke den Raumcode an jemanden mit einem zweiten Gerät. Ihr zieht gleichzeitig in derselben Welt, gegeneinander oder in Frieden, auch zu verschiedenen Tageszeiten. Deine eigene Partie bleibt daneben erhalten.'] : []),
      ...(Number(getSetting('neues')) >= 38 ? [] : ['Truppen in der Stadt: Der Knopf „Besatzung“ steht wieder direkt in der Stadt, nicht mehr unter „Mehr“. Er zeigt jetzt alle Einheiten, die dort stehen, und ein Tipp wählt eine aus. Noch schneller: Tippe zweimal auf die Stadt.']),
      ...(Number(getSetting('neues')) >= 37 ? [] : ['Rückblick: Ist eine Partie zu Ende, siehst du die Punkte aller Völker als Kurve, wer wann vorn lag und die wichtigsten Ereignisse. Laufende Partien zeichnen ab jetzt mit.']),
      ...(Number(getSetting('neues')) >= 36 ? [] : ['Klügere Gegner: Computervölker befestigen ihre Grenzen, bringen mehr Geschütze mit und stimmen ihre Angriffe aufeinander ab. Auf „Leicht“ bleiben sie unbedacht, auf „Schwer“ kommen größere Heere.']),
      ...(Number(getSetting('neues')) >= 35 ? [] : ['Weltwunder: Zwölf besondere Bauwerke gibt es auf der Welt nur je einmal. Wer eines zuerst vollendet, bekommt einen Vorteil für sein ganzes Reich und 15 Punkte. Du findest sie beim Bauauftrag und im Menü unter „Weltwunder“.']),
      ...(Number(getSetting('neues')) >= 34 ? [] : ['Verträge: Im Menü unter „Völker“ kannst du jetzt verhandeln. Es gibt Durchzugsrecht, Bündnisse, Technologien gegen Gold oder im Tausch, Tribut und einen erkauften Frieden.',
        'Auch andere Völker machen dir Angebote. Manche drohen: Wer dann keinen Tribut zahlt, hat in der nächsten Runde Krieg.']),
      ...(Number(getSetting('neues')) >= 33 ? [] : ['Bauliste: Jede Stadt merkt sich jetzt bis zu fünf weitere Aufträge. Dort schaltest du auch ein, dass sie selbst entscheidet, was sie baut, auf Wunsch gleich in allen Städten.',
        'Aufgeräumt: Seltener gebrauchte Knöpfe stehen jetzt unter „Mehr“, zum Beispiel Zufriedenheit und Handel.']),
      ...(Number(getSetting('neues')) >= 32 ? [] : ['Bergminen: Ab „Ingenieurwesen“ bauen Pioniere auch Minen ins Gebirge deines Gebiets. Jede deiner Städte höchstens 3 Felder davon bekommt dann 2 Gold je Runde. Wähle einen Pionier und tippe auf ein Gebirge oder auf „Bauwerke“.']),
      ...(Number(getSetting('neues')) >= 31 ? [] : ['Siedler helfen mit: Stationiere einen Siedler in einer deiner Städte, dann zählt er dort als Einwohner. Er bearbeitet ein Feld, braucht aber auch Nahrung. Du kannst ihn jederzeit wieder losschicken.']),
      ...(Number(getSetting('neues')) >= 30 ? [] : ['Pioniere können mehr: Ab „Ingenieurwesen“ graben sie Tunnel, durch die alle übers Gebirge kommen. Wähle einen Pionier und tippe auf ein Gebirge. Unter „Bauwerke“ findest du auch Festungen für deine Truppen, das Aufforsten und den Abriss von Straßen.']),
      ...(Number(getSetting('neues')) >= 29 ? [] : ['Schiffe schützen Städte: Eigene Schiffe direkt neben einer Stadt machen sie jetzt genauso stärker wie Truppen darin. Du findest sie in der Stadt unter „Besatzung“. Der Gegner kann sie aber vorher versenken.']),
      ...(Number(getSetting('neues')) >= 28 ? [] : ['Forschung kaufen: Tippe oben auf die Forschung. Mit genug Gold bezahlst du den Rest der laufenden Technologie, dann ist sie schon nächste Runde erforscht. Das ist teurer als ein Bauauftrag, lohnt sich also vor allem kurz vor dem Ziel.']),
      ...(Number(getSetting('neues')) >= 27 ? [] : ['Geheimdienst: Mit „Bildung“ baust du ihn in deinen Städten. Fremde Spione scheitern dort meist und fliegen fast immer auf. Er kostet 4 Gold je Runde, und jeder weitere wird teurer. Du findest ihn auch im Menü unter „Spione“.',
      'Nach dem Ende: Ist eine Partie vorbei, liegt die ganze Welt offen. Dann kannst du auch die Städte der anderen Völker ansehen.']),
      ...(Number(getSetting('neues')) >= 26 ? [] : ['Spione: Der rote Knopf legt freie Spione jetzt alle zusammen in einem Fenster vor und fragt danach nicht noch einmal. Mit „Alle einsetzen“ sucht sich jeder selbst den besten Auftrag.',
      'Alle modernisieren kostet jetzt mehr: Der Preis richtet sich nach der Zahl der Einheiten und nach dem Zeitalter, höchstens 25 Gold je Einheit in der Klassik und 25 mehr in jedem weiteren.']),
      ...(Number(getSetting('neues')) >= 25 ? [] : ['Kaserne: In einer Stadt mit Kaserne haben jetzt 20 Kampfeinheiten Platz statt drei. Du findest sie in der Stadt unter „Besatzung“.',
      'Alle modernisieren: Mit einem Knopf rüstest du alle veralteten Einheiten auf einmal um. Tippe auf eine veraltete Einheit oder auf „Einheiten finden“ im Menü.']),
      ...(Number(getSetting('neues')) >= 24 ? [] : ['Ferne Landung: Wähle ein beladenes Schiff und tippe auf ein Feld an einer Küste. Es fährt von selbst hin und setzt alle ab.',
      'Nicht mehr auf dem Meer vergessen: Sind Pioniere und Kundschafter mit ihrem Auftrag fertig, kehren sie an Land zurück. Wer schon draußen festsitzt, kommt mit „Zurück an Land“ heim.']),
      ...(Number(getSetting('neues')) >= 23 ? [] : ['Alle an Land: Liegt ein Schiff mit Truppen am Ufer, setzt ein neuer Knopf alle auf einmal ab. Pfeile auf der Karte zeigen vorher, wo.']),
      ...(Number(getSetting('neues')) >= 22 ? [] : ['Jahreszahl: Oben rechts siehst du jetzt, in welchem Jahr dein Reich gerade lebt. Die Geschichte beginnt 4000 v. Chr.']),
      ...(Number(getSetting('neues')) >= 21 ? [] : ['Standort: Neben dem Namen der gewählten Einheit bringt dich ein neuer Knopf auf der Karte direkt zu ihr.']),
      ...(Number(getSetting('neues')) >= 20 ? [] : ['Weltumrundung: Das erste Volk, dessen Schiff einmal ganz herumfährt, bekommt 100 Gold, und alle seine Schiffe ziehen von da an ein Feld weiter. Wähle ein Schiff und tippe auf „Welt umrunden“.']),
      ...(Number(getSetting('neues')) >= 19 ? [] : ['Die Welt ist rund: Links und rechts hört die Karte nicht mehr auf. Du kannst endlos weiterschieben, und deine Schiffe können die Welt umrunden. Das gilt auch in deiner laufenden Partie.']),
      ...(Number(getSetting('neues')) >= 18 ? [] : ['Eisenbahn und Autobahn: In langen und epischen Partien bauen Pioniere ab „Eisenbahn“ Schienen, auf denen alle dreimal so weit kommen. In epischen Partien folgt ab „Verbrennungsmotor“ die Autobahn mit vierfachem Tempo.']),
      ...(Number(getSetting('neues')) >= 17 ? [] : ['Straßen für Truppen: Pioniere verbinden nicht nur Städte, sie bauen auch Straßen bis an die Grenzen und Abkürzungen. „Straßenplan“ zeigt ihre Vorschläge.',
      'Schnellere Wege: Einheiten nehmen jetzt immer den Weg mit der frühesten Ankunft, auch wenn er über eine Straße etwas weiter ist.']),
      ...(Number(getSetting('neues')) >= 16 ? [] : ['Mehrere Einheiten auf einem Feld: Platz ist jetzt für drei Kampfeinheiten, drei zivile und ein Schiff, auch in Städten.',
      'Truppentransport: Tippe mit einer gewählten Einheit auf dein Schiff am Ufer und bringe sie an Bord. Das Schiff nimmt alle mit. Tippe am Ziel auf ein Landfeld daneben, dann gehen sie zusammen an Land.']),
      ...(Number(getSetting('neues')) >= 15 ? [] : ['Einheiten finden: Der Knopf mit der Liste links oben zeigt alle deine Einheiten. Tippe auf eine, dann springt die Karte zu ihr.']),
      ...(Number(getSetting('neues')) >= 14 ? [] : ['Flugzeuge: Mit „Luftfahrt“ baust du in Städten mit Flughafen Jäger und Bomber. Sie greifen über Berge und Meer hinweg an und kehren zurück.',
      'Jäger fangen feindliche Flugzeuge in ihrer Nähe von selbst ab.']),
      ...(Number(getSetting('neues')) >= 13 ? [] : ['Zwei neue Zeitalter: Bei einer neuen Partie wählst du „Episch“. Sie führt über Moderne und Raumfahrtzeitalter bis zur Mondlandung.',
      'Besatzung: In der Stadtansicht wählst du jetzt aus, welche Kampfeinheit die Stadt bewacht.']),
      ...(Number(getSetting('neues')) >= 12 ? [] : ['Pioniere: Mit der neuen Technologie „Straßenbau“ bilden deine Städte Pioniere aus. Tippe auf ein Ziel, und sie bauen die ganze Straße dorthin. Auf Straßen kommen alle doppelt so weit.',
      'Erkunden: Kundschafter und Pioniere erkunden die Karte auf Wunsch von selbst.']),
      ...(Number(getSetting('neues')) >= 11 ? [] : ['Spione: Mit „Mathematik“ bilden deine Städte Spione aus. In fremden Städten stehlen sie Technologien oder Gold, sabotieren oder stiften Unruhe. Zu Hause schützen sie dein Volk.', 'Auch die Computervölker haben jetzt Spione.']),
      ...(Number(getSetting('neues')) >= 10 ? [] : ['Übersicht: Links oben siehst du jetzt die ganze Welt im Kleinen. Tippe hinein, um dorthin zu springen. Der Knopf daneben blendet sie aus und wieder ein.']),
      ...(Number(getSetting('neues')) >= 9 ? [] : ['Zufriedenheit: Je größer eine Stadt, desto mehr braucht sie. Bei 0 wächst sie nicht weiter. Theater, Tempel, Besatzung und Handel helfen, langer Krieg schadet.', 'Tippe in einer Stadt auf „Zufriedenheit“, dann siehst du alle Gründe und was hilft. Städte deiner laufenden Partie, die dafür schon zu groß sind, bekommen einen Ausgleich.']),
      ...(Number(getSetting('neues')) >= 8 ? [] : ['Geleitpflicht: Kampfeinheiten gehen nur noch aufs Meer, wenn am Ufer ein eigenes Schiff neben dem Wasserfeld liegt. Unterwegs können sie auch allein weiterfahren.']),
      ...(Number(getSetting('neues')) >= 7 ? [] : ['Lange Partien: „Lang“ führt über Renaissance und Industriezeitalter bis zur Weltausstellung.', 'Modernisieren: Veraltete Einheiten rüstest du im eigenen Gebiet gegen Gold um. Erfahrung und Beförderungen bleiben.', 'Deine laufende Partie bleibt kurz: 150 Runden, Ziel ist die Große Sternwarte.']),
      ...(Number(getSetting('neues')) >= 6 ? [] : ['Handelswege: Städte mit Markt oder Hafen handeln für jede Runde Gold mit einer Partnerstadt.']),
      ...(Number(getSetting('neues')) >= 5 ? [] : ['Seefahrt: Deine Einheiten können übers Meer. Bei einer neuen Partie wählst du Festland oder Inseln.']),
      ...(game.players.length > 1 ? [] : ['Deine Partie hat keine Gegner. Computervölker gibt es, sobald du eine neue beginnst.']),
    ].map((t) => el('li', t)));
  }
  setSetting('neues', NEWS);
}

function randomSeed(): number {
  return Math.floor(Math.random() * 1_000_000);
}
