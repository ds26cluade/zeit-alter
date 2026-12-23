import { CIVS, CIV_IDS } from '../data/civs';
import type { CivId } from '../data/civs';
import { DIFFICULTIES } from '../data/difficulty';
import type { DifficultyId } from '../data/difficulty';
import { LENGTHS } from '../data/lengths';
import type { LengthId } from '../data/lengths';
import { WORLDS } from '../data/worlds';
import type { WorldId } from '../data/worlds';
import { isAlive, warObstacle } from '../engine/diplomacy';
import type { GameOptions } from '../engine/newGame';
import { relation, score } from '../engine/state';
import type { GameState } from '../engine/state';
import { $, button, dialog, el } from './dom';

/** Farbiges Zeichen eines Volkes, in derselben Form wie seine Spielfiguren. */
function token(civ: CivId): HTMLElement {
  const i = el('i', '', `token ${CIVS[civ].token}`);
  i.style.background = CIVS[civ].color;
  return i;
}

export const peopleOf = (state: GameState, player: number): string => CIVS[state.players[player]!.civ].people;

export const relationText = (state: GameState, player: number, other: number): string => {
  const r = relation(state, player, other);
  if (!r?.met) return 'unbekannt';
  if (r.war) return `Krieg seit Runde ${r.since}`;
  return state.turn < r.truce ? `Friedensvertrag bis Runde ${r.truce}` : 'Frieden';
};

export interface PeopleActions {
  declareWar: (on: number) => void;
  makePeace: (other: number) => void;
}

/** Übersicht aller bekannten Völker mit Krieg und Frieden. */
export function showPeoples(state: GameState, player: number, act: PeopleActions): void {
  const others = state.players.map((_, p) => p).filter((p) => p !== player);
  const known = others.filter((p) => relation(state, player, p)?.met);
  const close = (fn: () => void) => () => {
    dialog('peoples').close();
    fn();
  };
  const row = (p: number): HTMLElement => {
    const civ = CIVS[state.players[p]!.civ];
    const box = el('div', '', 'people');
    const alive = isAlive(state, p);
    const head = el('h3');
    head.append(token(state.players[p]!.civ), document.createTextNode(p === player ? `${civ.name} (du)` : civ.name));
    box.append(head, el('span', alive ? `${score(state, p).total} Punkte` : 'besiegt'));
    box.append(el('p', p === player || !alive ? civ.trait : `${relationText(state, player, p)}. ${civ.trait}`, 'fine'));
    if (p === player || !alive || state.outcome) return box;
    if (relation(state, player, p)!.war) {
      const offered = state.offers.includes(p);
      box.append(button(offered ? 'Friedensangebot annehmen' : 'Frieden anbieten', close(() => act.makePeace(p)), { className: offered ? 'strong' : '' }));
    } else {
      const obstacle = warObstacle(state, player, p);
      box.append(button('Krieg erklären', close(() => act.declareWar(p)), { disabled: obstacle !== null }));
    }
    return box;
  };
  const hidden = others.length - known.length;
  $('peoples-list').replaceChildren(...[player, ...known].map(row));
  $('peoples-note').textContent = !others.length ? 'Diese Partie hat keine Gegner. Für Computervölker beginne im Menü eine neue Karte.'
    : hidden ? `${hidden === 1 ? 'Ein weiteres Volk ist' : `${hidden} weitere Völker sind`} dir noch nicht begegnet.` : '';
  $('peoples-note').hidden = !!others.length && !hidden;
  $('peoples-level').hidden = !others.length;
  $('peoples-level').textContent = `Schwierigkeit ${DIFFICULTIES[state.difficulty].name}: ${DIFFICULTIES[state.difficulty].effect}.`;
  dialog('peoples').showModal();
}

/** Auswahl von Volk und Gegnerzahl vor einer neuen Partie. */
export function setupNewGame(start: (options: GameOptions) => void): (last: Required<GameOptions>, first?: boolean) => void {
  let choice: Required<GameOptions> = { civ: 'rome', rivals: 2, difficulty: 'easy', world: 'continent', length: 'short' };
  let first = false;
  function render(): void {
    $('setup-civs').replaceChildren(...CIV_IDS.map((id) => {
      const b = el('button');
      b.append(token(id), document.createTextNode(CIVS[id].name));
      b.setAttribute('aria-pressed', String(id === choice.civ));
      b.addEventListener('click', () => choose({ civ: id }));
      return b;
    }));
    $('setup-trait').textContent = `${CIVS[choice.civ].trait}.`;
    $('setup-world').replaceChildren(...(Object.keys(WORLDS) as WorldId[]).map((id) => {
      const b = button(WORLDS[id].name, () => choose({ world: id }));
      b.setAttribute('aria-pressed', String(id === choice.world));
      return b;
    }));
    $('setup-length').replaceChildren(...(Object.keys(LENGTHS) as LengthId[]).map((id) => {
      const b = button(LENGTHS[id].name, () => choose({ length: id }));
      b.setAttribute('aria-pressed', String(id === choice.length));
      return b;
    }));
    $('setup-length-effect').textContent = `${LENGTHS[choice.length].effect}.`;
    $('setup-world-effect').textContent = `${WORLDS[choice.world].effect}.`;
    $('setup-rivals').replaceChildren(...[1, 2, 3].map((n) => {
      const b = button(String(n), () => choose({ rivals: n }));
      b.setAttribute('aria-pressed', String(n === choice.rivals));
      b.setAttribute('aria-label', n === 1 ? '1 Gegner' : `${n} Gegner`);
      return b;
    }));
    $('setup-difficulty').replaceChildren(...(Object.keys(DIFFICULTIES) as DifficultyId[]).map((id) => {
      const b = button(DIFFICULTIES[id].name, () => choose({ difficulty: id }));
      b.setAttribute('aria-pressed', String(id === choice.difficulty));
      return b;
    }));
    const { effect } = DIFFICULTIES[choice.difficulty];
    $('setup-effect').textContent = first && choice.difficulty === 'easy' ? `Für die erste Partie empfohlen. ${effect}.` : `${effect}.`;
  }
  function choose(change: Partial<GameOptions>): void {
    choice = { ...choice, ...change };
    render();
  }
  $('setup-start').addEventListener('click', () => {
    dialog('setup').close();
    start(choice);
  });
  return (last, isFirst = false) => {
    first = isFirst;
    $('setup-intro').hidden = !first;
    $('setup-cancel').hidden = first;
    // Die erste Partie ist kurz und beginnt auf dem Festland, das hält den Einstieg kurz.
    $('setup-where').hidden = first;
    choose({ ...last, rivals: Math.max(1, last.rivals) });
    dialog('setup').showModal();
  };
}
