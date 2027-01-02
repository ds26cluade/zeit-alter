import { CIVS, CIV_IDS } from '../data/civs';
import type { CivId } from '../data/civs';
import { DIFFICULTIES } from '../data/difficulty';
import type { DifficultyId } from '../data/difficulty';
import { LENGTHS } from '../data/lengths';
import type { LengthId } from '../data/lengths';
import { WORLDS } from '../data/worlds';
import type { WorldId } from '../data/worlds';
import { hasOffered, isAlive, warObstacle } from '../engine/diplomacy';
import type { GameSetup } from '../engine/newGame';
import { dealOffer } from '../engine/pacts';
import { allied, isHuman, mayPass, relation, score } from '../engine/state';
import type { GameState } from '../engine/state';
import { $, button, dialog, el } from './dom';

/** Farbiges Zeichen eines Volkes, in derselben Form wie seine Spielfiguren. */
export function token(civ: CivId): HTMLElement {
  const i = el('i', '', `token ${CIVS[civ].token}`);
  i.style.background = CIVS[civ].color;
  return i;
}

export const peopleOf = (state: GameState, player: number): string => CIVS[state.players[player]!.civ].people;

export const relationText = (state: GameState, player: number, other: number): string => {
  const r = relation(state, player, other);
  if (!r?.met) return 'unbekannt';
  if (r.war) return `Krieg seit Runde ${r.since}`;
  if (allied(state, player, other)) return `Bündnis bis Runde ${r.ally}`;
  if (mayPass(state, player, other)) return `Durchzug bis Runde ${r.pass}`;
  return state.turn < r.truce ? `Friedensvertrag bis Runde ${r.truce}` : 'Frieden';
};

export interface PeopleActions {
  declareWar: (on: number) => void;
  makePeace: (other: number) => void;
  negotiate: (other: number) => void;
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
    head.append(token(state.players[p]!.civ), document.createTextNode(p === player ? `${civ.name} (du)` : isHuman(state, p) ? `${civ.name} (Mitspieler)` : civ.name));
    box.append(head, el('span', alive ? `${score(state, p).total} Punkte` : 'besiegt'));
    box.append(el('p', p === player || !alive ? civ.trait : `${relationText(state, player, p)}. ${civ.trait}`, 'fine'));
    if (p === player || !alive || state.outcome) return box;
    const pair = el('div', '', 'pair');
    box.append(pair);
    if (relation(state, player, p)!.war) {
      const offered = hasOffered(state, p, player);
      const asked = hasOffered(state, player, p);
      pair.append(button(offered ? 'Friedensangebot annehmen' : asked ? 'Frieden ist angeboten' : 'Frieden anbieten', close(() => act.makePeace(p)), { className: offered ? 'strong' : '', disabled: asked && !offered }));
    } else {
      const obstacle = warObstacle(state, player, p);
      pair.append(button('Krieg erklären', close(() => act.declareWar(p)), { disabled: obstacle !== null }));
    }
    const open = dealOffer(state, p, player);
    pair.append(button(open ? 'Angebot beantworten' : 'Verhandeln', close(() => act.negotiate(p)), { className: open ? 'strong' : '' }));
    return box;
  };
  const hidden = others.length - known.length;
  $('peoples-list').replaceChildren(...[player, ...known].map(row));
  $('peoples-note').textContent = !others.length ? 'Diese Partie hat keine Gegner. Für Computervölker beginne im Menü eine neue Karte.'
    : hidden ? `${hidden === 1 ? 'Ein weiteres Volk ist' : `${hidden} weitere Völker sind`} dir noch nicht begegnet.` : '';
  $('peoples-note').hidden = !!others.length && !hidden;
  $('peoples-level').hidden = others.every((p) => isHuman(state, p));
  $('peoples-level').textContent = `Schwierigkeit ${DIFFICULTIES[state.difficulty].name}: ${DIFFICULTIES[state.difficulty].effect}.`;
  dialog('peoples').showModal();
}

/** Wofür gerade gewählt wird: die erste oder eine weitere eigene Partie, ein Raum für zwei oder das Volk zum Beitreten. */
export type SetupMode = 'first' | 'solo' | 'host' | { guest: GameSetup; summary: string };

/** Auswahl von Volk und Gegnerzahl vor einer neuen Partie. */
export function setupNewGame(start: (options: GameSetup, mode: SetupMode) => void): (last: GameSetup, mode?: SetupMode) => void {
  let choice: GameSetup = { civ: 'rome', rivals: 2, difficulty: 'easy', world: 'continent', length: 'short' };
  let mode: SetupMode = 'solo';
  function render(): void {
    $('setup-civs').replaceChildren(...CIV_IDS.filter((id) => typeof mode === 'string' || id !== mode.guest.civ).map((id) => {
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
    $('setup-rivals').replaceChildren(...(mode === 'host' ? [0, 1, 2] : [1, 2, 3]).map((n) => {
      const b = button(n ? String(n) : 'keine', () => choose({ rivals: n }));
      b.setAttribute('aria-pressed', String(n === choice.rivals));
      b.setAttribute('aria-label', n === 1 ? '1 Computervolk' : n ? `${n} Computervölker` : 'Keine Computervölker');
      return b;
    }));
    $('setup-difficulty').replaceChildren(...(Object.keys(DIFFICULTIES) as DifficultyId[]).map((id) => {
      const b = button(DIFFICULTIES[id].name, () => choose({ difficulty: id }));
      b.setAttribute('aria-pressed', String(id === choice.difficulty));
      return b;
    }));
    const { effect } = DIFFICULTIES[choice.difficulty];
    $('setup-effect').textContent = mode === 'first' && choice.difficulty === 'easy' ? `Für die erste Partie empfohlen. ${effect}.` : `${effect}.`;
  }
  function choose(change: Partial<GameSetup>): void {
    choice = { ...choice, ...change };
    render();
  }
  $('setup-start').addEventListener('click', () => {
    dialog('setup').close();
    start(choice, mode);
  });
  return (last, next = 'solo') => {
    mode = next;
    const first = mode === 'first';
    const guest = typeof mode === 'string' ? null : mode;
    $('setup-title').textContent = guest ? 'Partie beitreten' : mode === 'host' ? 'Partie zu zweit' : 'Neue Partie';
    $('setup-start').textContent = guest ? 'Beitreten' : mode === 'host' ? 'Raum eröffnen' : 'Partie beginnen';
    $('setup-intro').hidden = !first;
    $('setup-guest').hidden = !guest;
    if (guest) $('setup-guest').textContent = `Dein Mitspieler führt die ${CIVS[guest.guest.civ].people}. ${guest.summary}.`;
    $('setup-cancel').hidden = first;
    // Die erste Partie ist kurz und beginnt auf dem Festland, das hält den Einstieg kurz.
    $('setup-where').hidden = first || !!guest;
    $('setup-against').hidden = !!guest;
    const rivals = mode === 'host' ? Math.min(2, last.rivals) : Math.max(1, last.rivals);
    choose({ ...last, rivals, ...(guest && last.civ === guest.guest.civ ? { civ: CIV_IDS.find((id) => id !== last.civ)! } : {}) });
    dialog('setup').showModal();
  };
}
