import { FOREST, RESOURCES, TERRAIN } from '../data/terrain';
import { UNITS } from '../data/units';
import { applyCommand } from '../engine/commands';
import type { Command, GameEvent } from '../engine/commands';
import { toPixel } from '../engine/hex';
import { newGame } from '../engine/newGame';
import { findPath, reachableTiles, roundsUntil } from '../engine/path';
import type { PathStep } from '../engine/path';
import { exploredShare, knownResource, moveCost, needsOrders, tileYields } from '../engine/state';
import type { GameState, Unit } from '../engine/state';
import { visibleTiles } from '../engine/visibility';
import { loadGame, saveGame } from '../storage/autosave';
import { Camera, HEX } from './camera';
import { attachGestures } from './gestures';
import { draw, tileAt } from './renderer';
import type { Scene } from './renderer';

const PLAYER = 0;
const STEP_MS = 170;
const HELP_KEY = 'zeitalter.hilfe-gesehen';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
type StepEvent = Extract<GameEvent, { type: 'step' }>;

export function startApp(): void {
  const canvas = $<HTMLCanvasElement>('map');
  const ctx = canvas.getContext('2d', { alpha: false })!;

  let game: GameState = loadGame() ?? newGame(randomSeed());
  // Alle Karten sind gleich groß, eine Kamera genügt also für jede Partie.
  const camera = new Camera(game.map);
  let selectedId: number | null = null;
  let infoTile: number | null = null;
  let pending: { target: number; path: PathStep[] } | null = null;
  /** Stand vor dem letzten Zug, solange er sich zurücknehmen lässt. */
  let undoState: GameState | null = null;
  let hidden = new Set<number>();
  let moving: Scene['moving'] = null;
  let animating = false;
  let cameraFlight = 0;
  let visible = visibleTiles(game, PLAYER);
  let reachable: Set<number> | null = null;
  let warnedAboutSaving = false;

  const selected = (): Unit | null => game.units.find((u) => u.id === selectedId) ?? null;
  const waiting = (): Unit[] => game.units.filter((u) => u.owner === PLAYER && needsOrders(u));
  const at = (tile: number) => toPixel(game.map, tile, HEX);

  // ---------- Zeichnen ----------

  let frame = 0;
  function redraw(): void {
    frame ||= requestAnimationFrame(() => {
      frame = 0;
      const path = pending?.path ?? orderPath();
      const scene: Scene = {
        state: game, player: PLAYER, visible, hidden, selected: selected(), infoTile, reachable, moving,
        path: animating ? null : path,
      };
      draw(ctx, camera, canvas.width / camera.width, scene);
    });
  }

  function orderPath(): PathStep[] | null {
    const u = selected();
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

  // ---------- Auswahl und Leiste ----------

  function select(unit: Unit | null, center: boolean): void {
    selectedId = unit?.id ?? null;
    infoTile = null;
    pending = null;
    refresh();
    if (unit && center && !camera.comfortable(at(unit.pos))) flyTo(unit.pos);
  }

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
      title: [TERRAIN[t.terrain].name, t.forest && FOREST.name, resource && RESOURCES[resource].name].filter(Boolean).join(', '),
      text: `${parts.join(', ') || 'Kein Ertrag'} · ${cost === null ? 'nicht betretbar' : `Bewegung ${cost}`}`,
    };
  }

  const rounds = (n: number) => (n === 1 ? '1 Runde' : `${n} Runden`);

  function refresh(): void {
    const unit = selected();
    visible = visibleTiles(game, PLAYER);
    reachable = unit && !animating ? reachableTiles(game, unit) : null;
    if (reachable?.size === 0) reachable = null;

    $('turn').textContent = String(game.turn);
    $('explored').textContent = `${Math.floor(exploredShare(game, PLAYER) * 100)} %`;
    $('seed').textContent = String(game.seed);

    let info = { title: 'Alle Einheiten versorgt', text: 'Tippe auf ein Feld, um mehr zu erfahren.' };
    if (pending) {
      info = describeTile(pending.target);
      info.text = `Ankunft in ${rounds(roundsUntil(unit!, pending.path.at(-1)!))}`;
    } else if (unit) {
      const def = UNITS[unit.type];
      const goal = orderPath()?.at(-1);
      const status =
        goal ? `noch ${rounds(roundsUntil(unit, goal))} bis zum Ziel`
        : unit.skipped ? 'setzt diese Runde aus'
        : `Bewegung ${unit.moves} von ${def.moves}`;
      info = { title: def.name, text: `${status} · ${describeTile(unit.pos).title}` };
    } else if (infoTile !== null) {
      info = describeTile(infoTile);
    }
    $('info-title').textContent = info.title;
    $('info-text').textContent = info.text;

    $('undo').hidden = !undoState;
    $('cancel').hidden = !unit || unit.goto === null;
    const open = waiting();
    const onlyThis = open.length === 1 && open[0]!.id === selectedId;
    // Bei der letzten offenen Einheit übernimmt der große Knopf das Aussetzen.
    $('skip').hidden = !unit || !needsOrders(unit) || (onlyThis && !pending);
    $('next').textContent = pending
      ? 'Hierher ziehen'
      : open.some((u) => u.id !== selectedId) ? 'Nächste Einheit'
      : open.length ? 'Einheit aussetzen'
      : 'Runde beenden';
    updateInsets();
    redraw();
  }

  let toastTimer = 0;
  function toast(text: string): void {
    const el = $('toast');
    el.textContent = text;
    el.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = window.setTimeout(() => el.classList.remove('show'), 2800);
  }

  // ---------- Befehle ----------

  async function execute(cmd: Command): Promise<void> {
    const before = game;
    const result = applyCommand(game, PLAYER, cmd);
    if (!result.ok) {
      toast(result.reason);
      return;
    }
    const wasComplete = exploredShare(before, PLAYER) === 1;
    game = result.state;
    pending = null;
    persist();

    const steps = result.events.filter((e): e is StepEvent => e.type === 'step');
    // Zurücknehmen geht nur, solange der Zug nichts verraten hat.
    const harmless = cmd.type !== 'endTurn' && steps.every((s) => s.revealed.length === 0);
    undoState = harmless && !result.events.some((e) => e.type === 'orderBlocked') ? before : null;
    if (steps.length) await animate(steps);

    if (result.events.some((e) => e.type === 'orderBlocked')) toast('Der Weg ist versperrt. Die Einheit wartet auf einen neuen Befehl.');
    if (!wasComplete && exploredShare(game, PLAYER) === 1) toast(`Alles Land erkundet, in Runde ${game.turn}!`);

    if (cmd.type === 'endTurn') {
      select(waiting()[0] ?? null, true);
    } else if (cmd.type === 'skipUnit' || (cmd.type === 'moveUnit' && !needsOrders(selected()!))) {
      // Ist nichts mehr zu tun, bleibt die Auswahl stehen, damit man das Ergebnis sieht.
      const next = waiting()[0];
      if (next) select(next, true);
      else refresh();
    } else {
      refresh();
    }
  }

  function persist(): void {
    if (saveGame(game) || warnedAboutSaving) return;
    warnedAboutSaving = true;
    toast('Speichern ist in diesem Browser nicht möglich. Die Partie geht beim Schließen verloren.');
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

  function onTap(x: number, y: number): void {
    if (animating) return;
    const tile = tileAt(game, camera, x, y);
    if (tile < 0) return;
    const unit = selected();
    if (unit && pending?.target === tile) {
      void execute({ type: 'moveUnit', unitId: unit.id, target: tile });
      return;
    }
    const own = game.units.find((u) => u.owner === PLAYER && u.pos === tile);
    if (own && own.id !== selectedId) {
      select(own, false);
      return;
    }
    if (unit && !own) {
      const path = findPath(game, unit, tile);
      if (path) {
        pending = { target: tile, path };
        infoTile = null;
        refresh();
        return;
      }
    }
    // Erneutes Tippen auf die gewählte Einheit oder ein unerreichbares Feld zeigt das Gelände.
    selectedId = null;
    pending = null;
    infoTile = tile;
    refresh();
  }

  function onNext(): void {
    if (animating) return;
    const unit = selected();
    if (unit && pending) {
      void execute({ type: 'moveUnit', unitId: unit.id, target: pending.target });
      return;
    }
    const open = waiting();
    if (!open.length) {
      void execute({ type: 'endTurn' });
      return;
    }
    const k = open.findIndex((u) => u.id === selectedId);
    if (k === 0 && open.length === 1) {
      void execute({ type: 'skipUnit', unitId: open[0]!.id });
      return;
    }
    select(open[(k + 1) % open.length]!, true);
  }

  function begin(state: GameState): void {
    game = state;
    camera.zoom = 1;
    undoState = null;
    persist();
    select(waiting()[0] ?? null, false);
    const own = game.units.find((u) => u.owner === PLAYER)!;
    camera.centerOn(at((selected() ?? own).pos));
    redraw();
  }

  // ---------- Verdrahtung ----------

  const dialog = (id: string) => $<HTMLDialogElement>(id);
  const click = (id: string, fn: () => void) => $(id).addEventListener('click', fn);
  const unitCommand = (type: 'skipUnit' | 'cancelOrder') => () => {
    if (!animating && selectedId !== null) void execute({ type, unitId: selectedId });
  };

  click('next', onNext);
  click('skip', unitCommand('skipUnit'));
  click('cancel', unitCommand('cancelOrder'));
  click('undo', () => {
    if (animating || !undoState) return;
    game = undoState;
    undoState = null;
    persist();
    select(selected() ?? waiting()[0] ?? null, true);
  });
  click('menu-open', () => {
    if (!animating) dialog('menu').showModal();
  });
  click('menu-close', () => dialog('menu').close());
  click('show-all', () => {
    dialog('menu').close();
    cancelAnimationFrame(cameraFlight);
    camera.showAll();
    redraw();
  });
  click('new-game', () => {
    dialog('menu').close();
    dialog('confirm').showModal();
  });
  click('confirm-no', () => dialog('confirm').close());
  click('confirm-yes', () => {
    dialog('confirm').close();
    begin(newGame(randomSeed()));
  });
  click('help-open', () => {
    dialog('menu').close();
    dialog('help').showModal();
  });
  click('help-close', () => dialog('help').close());

  // `standalone` gibt es nur in Safari auf iOS: false heißt, die Seite läuft noch im Browser.
  $('install').hidden = (navigator as { standalone?: boolean }).standalone !== false;

  window.addEventListener('resize', resize);
  resize();
  begin(game);
  attachGestures(canvas, camera, { change: redraw, tap: onTap, grab: () => cancelAnimationFrame(cameraFlight) });

  try {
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
