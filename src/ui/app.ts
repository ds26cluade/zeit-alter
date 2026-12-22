import { suggestSite } from '../ai/advisor';
import { buildDef } from '../data/buildings';
import { WORKS } from '../data/improvements';
import { TECHS } from '../data/techs';
import { FOREST, RESOURCES, TERRAIN } from '../data/terrain';
import { UNITS } from '../data/units';
import {
  assignCitizens, borderCost, buyPrice, cityYields, foundingObstacle, nextClaim, playerIncome, turnsToBuild, turnsToGrow, workableTiles,
} from '../engine/city';
import { applyCommand } from '../engine/commands';
import type { Command, GameEvent } from '../engine/commands';
import { toPixel } from '../engine/hex';
import { newGame } from '../engine/newGame';
import { findPath, reachableTiles, roundsUntil } from '../engine/path';
import type { PathStep } from '../engine/path';
import { researchOptions, turnsToResearch } from '../engine/research';
import {
  LAST_TURN, cityAt, exploredShare, knownResource, moveCost, needsOrders, possibleWorks, score, tileYields,
} from '../engine/state';
import type { City, Focus, GameState, Unit } from '../engine/state';
import { visibleTiles } from '../engine/visibility';
import { loadSlot, saveSlot } from '../storage/saves';
import { Camera, HEX } from './camera';
import { chooseBuild, chooseResearch, unlocks } from './choosers';
import { $, ask, button, dialog, el } from './dom';
import { decimal, people, rounds, signed } from './format';
import { attachGestures } from './gestures';
import { draw, tileAt } from './renderer';
import type { Scene } from './renderer';
import { setupSaves } from './saveDialog';

const PLAYER = 0;
const STEP_MS = 170;
const HELP_KEY = 'zeitalter.hilfe-2';
/** Spielstand aus Etappe 1, dessen Regeln es nicht mehr gibt. */
const OLD_SAVE_KEY = 'zeitalter.autosave';

const FOCUS_NAMES: Record<Focus, string> = {
  balanced: 'Ausgewogen', growth: 'Wachstum', production: 'Produktion', gold: 'Gold', science: 'Forschung',
};

const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
type StepEvent = Extract<GameEvent, { type: 'step' }>;

export async function startApp(): Promise<void> {
  const canvas = $<HTMLCanvasElement>('map');
  const ctx = canvas.getContext('2d', { alpha: false })!;

  let game: GameState = (await loadSlot('auto').catch(() => null)) ?? newGame(randomSeed());
  // Alle Karten sind gleich groß, eine Kamera genügt also für jede Partie.
  const camera = new Camera(game.map);
  // Höchstens eines davon ist gesetzt.
  let unitId: number | null = null;
  let cityId: number | null = null;
  let infoTile: number | null = null;
  /** Vorgemerktes Ziel der gewählten Einheit. */
  let pending: { target: number; path: PathStep[] } | null = null;
  /** Zuvor gewählte Einheit, die auf das gerade angetippte eigene Feld ziehen könnte. */
  let mover: { unitId: number; target: number } | null = null;
  /** Stand vor dem letzten Zug, solange er sich zurücknehmen lässt. */
  let undoState: GameState | null = null;
  let hidden = new Set<number>();
  let moving: Scene['moving'] = null;
  let animating = false;
  let cameraFlight = 0;
  let warnedAboutSaving = false;
  let scene: Scene;

  const unitById = (id: number | null): Unit | null => game.units.find((u) => u.id === id) ?? null;
  const cityById = (id: number | null): City | null => game.cities.find((c) => c.id === id) ?? null;
  const waitingUnits = (): Unit[] => game.units.filter((u) => u.owner === PLAYER && needsOrders(u));
  const idleCities = (): City[] => game.cities.filter((c) => c.owner === PLAYER && !c.build);
  const needsResearch = (): boolean => {
    const p = game.players[PLAYER]!;
    return game.cities.length > 0 && !p.research && researchOptions(p).length > 0;
  };
  const at = (tile: number) => toPixel(game.map, tile, HEX);

  // ---------- Zeichnen ----------

  let frame = 0;
  function redraw(): void {
    frame ||= requestAnimationFrame(() => {
      frame = 0;
      scene.moving = moving;
      draw(ctx, camera, canvas.width / camera.width, scene);
    });
  }

  function updateScene(): void {
    const unit = unitById(unitId);
    const city = cityById(cityId);
    const reachable = unit && !animating ? reachableTiles(game, unit) : null;
    const settling = unit?.type === 'settler' && !animating;
    scene = {
      state: game, player: PLAYER, visible: visibleTiles(game, PLAYER), hidden, moving, infoTile,
      selected: unit,
      reachable: reachable?.size ? reachable : null,
      path: animating ? null : (pending?.path ?? orderPath(unit)),
      city: city && !animating ? { city, workable: workableTiles(game, city), worked: new Set(assignCitizens(game, city).tiles) } : null,
      site: settling ? suggestSite(game, PLAYER, unit.pos, unit) : null,
    };
  }

  function orderPath(u: Unit | null): PathStep[] | null {
    return u && u.goto !== null ? findPath(game, u, u.goto) : null;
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
    const panel = $('panel').getBoundingClientRect();
    const beside = panel.width < camera.width * 0.8;
    camera.insets = {
      top: $('top').getBoundingClientRect().height,
      left: 0,
      right: beside ? camera.width - panel.left : 0,
      bottom: beside ? 0 : camera.height - panel.top,
    };
  }

  function flyTo(tile: number): void {
    cancelAnimationFrame(cameraFlight);
    if (reducedMotion.matches) {
      camera.centerOn(at(tile));
      redraw();
      return;
    }
    const from = { x: camera.x, y: camera.y };
    const to = camera.centered(at(tile));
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

  // ---------- Auswahl ----------

  function select(target: { unit?: Unit; city?: City; tile?: number } | null, center = false): void {
    unitId = target?.unit?.id ?? null;
    cityId = target?.city?.id ?? null;
    infoTile = target?.tile ?? null;
    pending = null;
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
    if (!game.players[PLAYER]!.explored[i]) return { title: 'Unbekanntes Gebiet', text: 'Schicke eine Einheit hin, um es aufzudecken.' };
    const t = game.map.tiles[i]!;
    const resource = knownResource(game.players[PLAYER]!, t);
    const y = tileYields(t, resource);
    const parts = [
      y.food && `${y.food} Nahrung`,
      y.production && `${y.production} Produktion`,
      y.gold && `${y.gold} Gold`,
    ].filter(Boolean);
    const cost = moveCost(t);
    return {
      title: [
        TERRAIN[t.terrain].name, t.forest && FOREST.name, resource && RESOURCES[resource].name,
        t.improvement && WORKS[t.improvement].name, t.road && !cityAt(game, i) && 'Straße',
      ].filter(Boolean).join(', '),
      text: `${parts.join(', ') || 'Kein Ertrag'} · ${cost === null ? 'nicht betretbar' : `Bewegung ${cost}`}`,
    };
  }

  function describeUnit(u: Unit): { title: string; text: string } {
    const goal = orderPath(u)?.at(-1);
    const status = u.work ? `${WORKS[u.work.kind].name}, noch ${rounds(u.work.left)}`
      : goal ? `noch ${rounds(roundsUntil(u, goal))} bis zum Ziel`
      : u.auto ? 'arbeitet automatisch'
      : u.resting ? (UNITS[u.type].civil ? 'schläft' : 'verschanzt')
      : u.skipped ? 'setzt diese Runde aus'
      : `Bewegung ${decimal(u.moves)} von ${UNITS[u.type].moves}`;
    const city = cityAt(game, u.pos);
    return { title: UNITS[u.type].name, text: `${status} · ${city ? city.name : describeTile(u.pos).title}` };
  }

  function describeCity(city: City): { title: string; text: string } {
    const grow = turnsToGrow(game, city);
    const { surplus } = cityYields(game, city);
    const growth = grow !== null ? `wächst in ${rounds(grow)}` : surplus < 0 ? 'hungert' : 'wächst nicht';
    const border = Math.ceil((borderCost(city.claimed) - city.border) / (city.buildings.includes('temple') ? 2 : 1));
    return { title: `${city.name}, ${people(city.pop)}`, text: nextClaim(game, city) === null ? growth : `${growth} · Gebiet in ${Math.max(1, border)}` };
  }

  function unitActions(u: Unit): HTMLElement[] {
    const out: HTMLElement[] = [];
    const command = (type: 'skipUnit' | 'restUnit' | 'cancelOrder' | 'foundCity' | 'automate') => () => void execute({ type, unitId: u.id });
    if (u.type === 'settler') {
      const obstacle = foundingObstacle(game, PLAYER, u.pos);
      out.push(button('Stadt gründen', command('foundCity'), {
        className: 'wide strong',
        disabled: obstacle !== null || u.moves <= 0,
        ...(obstacle ? { sub: obstacle } : scene.site === u.pos ? { sub: 'Guter Platz' } : {}),
      }));
      const { site } = scene;
      if (site !== null && site !== u.pos && u.goto === null && !pending) {
        out.push(button('Zum empfohlenen Platz ziehen', () => void execute({ type: 'moveUnit', unitId: u.id, target: site }), { className: 'wide' }));
      }
    }
    if (u.type === 'worker' && !u.work && !u.auto && u.moves > 0 && u.goto === null) {
      for (const kind of possibleWorks(game, PLAYER, u.pos)) {
        const w = WORKS[kind];
        out.push(button(w.name, () => void execute({ type: 'work', unitId: u.id, kind }), { className: 'strong', sub: `${w.effect}, ${rounds(w.turns)}` }));
      }
      out.push(button('Automatisch', command('automate'), { sub: 'sucht sich Arbeit' }));
    }
    if (u.goto !== null || u.work || u.auto || u.resting) {
      const label = u.work ? 'Arbeit abbrechen' : u.auto ? 'Selbst steuern' : u.goto !== null ? 'Marsch abbrechen' : 'Wecken';
      out.push(button(label, command('cancelOrder')));
    }
    if (needsOrders(u)) {
      out.push(button(UNITS[u.type].civil ? 'Schlafen' : 'Verschanzen', command('restUnit')));
      // Bei der letzten offenen Einheit übernimmt der große Knopf das Aussetzen.
      if (waitingUnits().length > 1 || pending) out.push(button('Aussetzen', command('skipUnit')));
    }
    return out;
  }

  function cityActions(city: City): HTMLElement[] {
    const out: HTMLElement[] = [];
    const turns = city.build && turnsToBuild(game, city, city.build);
    out.push(button(city.build ? `Baut: ${buildDef(city.build).name}` : 'Bauauftrag wählen', () => openBuild(city), {
      className: 'wide strong',
      sub: city.build ? `${turns ? `noch ${rounds(turns)}` : 'läuft bis zur nächsten Technologie'} · ändern` : 'Diese Stadt wartet auf dich',
    }));
    const price = buyPrice(city);
    if (price !== null) {
      out.push(button('Kaufen', () => void execute({ type: 'buy', cityId: city.id }), {
        sub: `${price} Gold`, disabled: price > game.players[PLAYER]!.gold,
      }));
    }
    const focus = el('select');
    focus.setAttribute('aria-label', 'Schwerpunkt der Stadt');
    for (const [id, name] of Object.entries(FOCUS_NAMES)) focus.append(new Option(`Schwerpunkt: ${name}`, id, false, id === city.focus));
    focus.addEventListener('change', () => void execute({ type: 'setFocus', cityId: city.id, focus: focus.value as Focus }));
    out.push(focus);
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
    if (pending) return 'Hierher ziehen';
    const units = waitingUnits();
    if (units.some((u) => u.id !== unitId)) return 'Nächste Einheit';
    if (units.length) return 'Einheit aussetzen';
    const city = idleCities()[0];
    if (city) return `Bauauftrag: ${city.name}`;
    return needsResearch() ? 'Forschung wählen' : 'Runde beenden';
  }

  function refresh(): void {
    updateScene();
    const player = game.players[PLAYER]!;
    const income = playerIncome(game, PLAYER);
    $('turn').textContent = String(game.turn);
    $('gold').textContent = String(player.gold);
    $('income').textContent = signed(income.gold);
    $('science').textContent = String(income.science);
    const left = player.research && turnsToResearch(player, player.research, income.science);
    $('research').textContent = player.research ? `${TECHS[player.research].name}${left ? ` (${left})` : ''}` : '';

    const unit = unitById(unitId);
    const city = cityById(cityId);
    let info = { title: 'Alles erledigt', text: 'Tippe auf ein Feld, um mehr zu erfahren.' };
    if (pending && unit) {
      info = describeTile(pending.target);
      info.text = `Ankunft in ${rounds(roundsUntil(unit, pending.path.at(-1)!))}`;
    } else if (unit) info = describeUnit(unit);
    else if (city) info = describeCity(city);
    else if (infoTile !== null) info = describeTile(infoTile);
    $('info-title').textContent = info.title;
    $('info-text').textContent = info.text;
    renderYields(city);

    const actions: HTMLElement[] = [];
    if (!game.outcome) {
      if (undoState) actions.push(button('Zurücknehmen', undo));
      const m = mover && unitById(mover.unitId);
      if (m) {
        const { target } = mover!;
        actions.push(button(`${UNITS[m.type].name} hierher ziehen`, () => {
          select({ unit: m });
          void execute({ type: 'moveUnit', unitId: m.id, target });
        }, { className: 'wide' }));
      }
      if (unit) actions.push(...unitActions(unit));
      if (city) actions.push(...cityActions(city));
    }
    $('actions').replaceChildren(...actions);
    $('next').textContent = nextLabel();

    updateInsets();
    redraw();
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
    if (animating) return;
    const before = game;
    const result = applyCommand(game, PLAYER, cmd);
    if (!result.ok) {
      toast(result.reason);
      return;
    }
    game = result.state;
    pending = null;
    mover = null;
    persist();

    const { events } = result;
    const steps = events.filter((e): e is StepEvent => e.type === 'step');
    // Zurücknehmen geht nur, solange der Zug nichts verraten hat.
    const harmless = cmd.type === 'moveUnit' && !events.some((e) => e.type === 'orderBlocked' || (e.type === 'step' && e.revealed.length > 0));
    undoState = harmless ? before : null;
    if (steps.length) await animate(steps);

    const news = report(before, events);
    if (news.length) toast(...(news.length > 5 ? [...news.slice(0, 4), `und ${news.length - 4} weitere Meldungen`] : news));

    const founded = events.find((e) => e.type === 'cityFounded');
    if (events.some((e) => e.type === 'gameOver')) {
      select(null);
      showResult();
    } else if (cmd.type === 'endTurn') {
      selectNext();
    } else if (founded) {
      select({ city: cityById(founded.cityId)! }, true);
    } else if ('unitId' in cmd && cmd.type !== 'cancelOrder' && !needsOrders(unitById(cmd.unitId)!) && waitingUnits().length) {
      // Ist nichts mehr zu tun, bleibt die Auswahl stehen, damit man das Ergebnis sieht.
      selectNext();
    } else {
      refresh();
    }
  }

  /** Meldungen in Worten. */
  function report(before: GameState, events: GameEvent[]): string[] {
    const name = (id: number) => cityById(id)?.name ?? '';
    const out: string[] = [];
    for (const e of events) {
      if (e.type === 'built') out.push(`${name(e.cityId)}: ${buildDef(e.item).name} fertig`);
      else if (e.type === 'techDone') out.push(`${TECHS[e.tech].name} erforscht${unlocks(e.tech) ? `: ${unlocks(e.tech)}` : ''}`);
      else if (e.type === 'cityStarved') out.push(`${name(e.cityId)} hungert und verliert einen Einwohner`);
      else if (e.type === 'cityFounded') out.push(`${name(e.cityId)} gegründet`);
      else if (e.type === 'workDone' && !unitById(e.unitId)?.auto) out.push(`${WORKS[e.kind].name}: Arbeit beendet`);
      else if (e.type === 'orderBlocked') out.push('Der Weg ist versperrt, eine Einheit wartet auf neue Befehle');
    }
    if (exploredShare(before, PLAYER) < 1 && exploredShare(game, PLAYER) === 1) out.push('Das ganze Land ist erkundet!');
    return out;
  }

  function persist(): void {
    saveSlot('auto', game).catch(() => {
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

  /** Zeigt die Schritte nacheinander und deckt neue Felder erst beim Betreten auf. */
  function animate(steps: StepEvent[]): Promise<void> {
    if (reducedMotion.matches) return Promise.resolve();
    animating = true;
    hidden = new Set(steps.flatMap((s) => s.revealed));
    refresh();
    return new Promise((done) => {
      let k = 0;
      let begin = performance.now();
      moving = { unitId: steps[0]!.unitId, ...at(steps[0]!.from) };
      if (!camera.comfortable(at(steps[0]!.from))) flyTo(steps[0]!.from);
      const tick = (now: number) => {
        while (k < steps.length && now - begin >= STEP_MS) {
          for (const i of steps[k]!.revealed) hidden.delete(i);
          begin += STEP_MS;
          k++;
          const next = steps[k];
          if (next && !camera.comfortable(at(next.to))) flyTo(next.to);
        }
        const s = steps[k];
        if (!s) {
          animating = false;
          moving = null;
          hidden.clear();
          done();
          return;
        }
        const f = Math.max(0, now - begin) / STEP_MS;
        const e = f * f * (3 - 2 * f);
        const a = at(s.from);
        const b = at(s.to);
        moving = { unitId: s.unitId, x: a.x + (b.x - a.x) * e, y: a.y + (b.y - a.y) * e };
        redraw();
        requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    });
  }

  // ---------- Eingaben ----------

  function onTap(x: number, y: number): void {
    if (animating) return;
    const tile = tileAt(game, camera, x, y);
    if (tile < 0) return;
    const unit = unitById(unitId);
    if (unit && pending?.target === tile) {
      void execute({ type: 'moveUnit', unitId: unit.id, target: tile });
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
      ...(here?.owner === PLAYER ? [{ city: here }] : []),
      ...game.units.filter((u) => u.owner === PLAYER && u.pos === tile).map((u) => ({ unit: u })),
    ];
    if (choices.length) {
      const k = choices.findIndex((c) => (c.unit ? c.unit.id === unitId : c.city!.id === cityId));
      if (k >= 0 && choices.length === 1) {
        select({ tile });
        return;
      }
      const canJoin = k < 0 && unit && unit.moves > 0 && findPath(game, unit, tile) !== null;
      select(choices[(k + 1) % choices.length]!);
      if (canJoin) {
        mover = { unitId: unit.id, target: tile };
        refresh();
      }
      return;
    }

    const path = unit && !game.outcome ? findPath(game, unit, tile) : null;
    if (path) {
      pending = { target: tile, path };
      refresh();
    } else {
      select({ tile });
    }
  }

  function openBuild(city: City): void {
    chooseBuild(game, city, (item) => void execute({ type: 'setBuild', cityId: city.id, item }));
  }

  function openResearch(): void {
    chooseResearch(game, PLAYER, (tech) => void execute({ type: 'setResearch', tech }));
  }

  function onNext(): void {
    if (animating) return;
    if (game.outcome) {
      showResult();
      return;
    }
    const unit = unitById(unitId);
    if (unit && pending) {
      void execute({ type: 'moveUnit', unitId: unit.id, target: pending.target });
      return;
    }
    const units = waitingUnits();
    if (units.length) {
      const k = units.findIndex((u) => u.id === unitId);
      if (k === 0 && units.length === 1) void execute({ type: 'skipUnit', unitId: units[0]!.id });
      else select({ unit: units[(k + 1) % units.length]! }, true);
      return;
    }
    const city = idleCities()[0];
    if (city) {
      select({ city }, true);
      openBuild(city);
    } else if (needsResearch()) {
      openResearch();
    } else {
      void execute({ type: 'endTurn' });
    }
  }

  function showResult(): void {
    const s = score(game, PLAYER);
    const won = game.outcome?.reason === 'science';
    $('result-title').textContent = won ? 'Sieg durch Wissenschaft!' : 'Die Zeit ist um';
    $('result-text').textContent = won
      ? `Die Große Sternwarte steht in Runde ${game.turn}.`
      : `Nach ${LAST_TURN} Runden zählt dein Reich ${s.total} Punkte.`;
    const rows: [string, number][] = [['Einwohner', s.people], ['Städte', s.cities], ['Technologien', s.techs], ['Gebiet', s.land], ['Punkte', s.total]];
    $('result-score').replaceChildren(...rows.flatMap(([label, n]) => {
      const cls = label === 'Punkte' ? 'total' : '';
      return [el('dt', label, cls), el('dd', String(n), cls)];
    }));
    dialog('result').showModal();
  }

  function begin(state: GameState): void {
    game = state;
    undoState = null;
    camera.zoom = 1;
    persist();
    selectNext();
    const focus = unitById(unitId)?.pos ?? cityById(cityId)?.pos ?? game.cities[0]?.pos ?? game.units[0]!.pos;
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

  click('next', onNext);
  click('research-open', () => {
    if (!animating && !game.outcome) openResearch();
  });
  click('menu-open', () => {
    if (animating) return;
    $('standing').textContent = `Runde ${game.turn} von ${LAST_TURN} · ${score(game, PLAYER).total} Punkte · ${Math.floor(exploredShare(game, PLAYER) * 100)} % erkundet`;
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
  fromMenu('help-open', () => dialog('help').showModal());
  fromMenu('new-game', () => ask('Neue Karte beginnen?', 'Die laufende Partie geht dabei verloren, wenn du sie nicht vorher sicherst.', 'Neue Karte', () => begin(newGame(randomSeed()))));
  click('result-new', () => {
    dialog('result').close();
    begin(newGame(randomSeed()));
  });

  // `standalone` gibt es nur in Safari auf iOS: false heißt, die Seite läuft noch im Browser.
  $('install').hidden = (navigator as { standalone?: boolean }).standalone !== false;

  updateScene();
  window.addEventListener('resize', resize);
  resize();
  begin(game);
  attachGestures(canvas, camera, { change: redraw, tap: onTap, grab: () => cancelAnimationFrame(cameraFlight) });
  // Bittet den Browser, Spielstände nicht bei Speichermangel zu löschen.
  void navigator.storage?.persist?.().catch(() => false);

  try {
    if (localStorage.getItem(OLD_SAVE_KEY)) {
      localStorage.removeItem(OLD_SAVE_KEY);
      toast('Mit den neuen Regeln beginnt eine neue Partie.');
    }
    if (!localStorage.getItem(HELP_KEY)) {
      dialog('help').showModal();
      localStorage.setItem(HELP_KEY, '1');
    }
  } catch {
    dialog('help').showModal();
  }
}

function randomSeed(): number {
  return Math.floor(Math.random() * 1_000_000);
}
