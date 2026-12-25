import { CIVS } from '../data/civs';
import type { CivId } from '../data/civs';
import { DIFFICULTIES } from '../data/difficulty';
import { LENGTHS } from '../data/lengths';
import { WORLDS } from '../data/worlds';
import type { GameSetup } from '../engine/newGame';
import { CODE_LENGTH, parseCode } from '../online/protocol';
import type { RoomView } from '../online/protocol';
import { $, ask, button, dialog, el } from './dom';
import { token } from './peoples';
import { getSetting, setSetting } from './settings';

/** Platz in einem Raum, wie ihn dieses Gerät sich merkt. Der Schlüssel verlässt es nur zum Server. */
export interface Seat {
  code: string;
  token: string;
  /** Eigenes Volk. */
  civ: CivId;
  /** Nummer des eigenen Volkes: 0 für den, der eröffnet hat, sonst 1. */
  place: 0 | 1;
  /** Volk des Mitspielers, sobald er da ist. */
  other?: CivId;
  /** Zuletzt gesehene Runde. */
  turn?: number;
}

/** Mehr laufende Partien behält man kaum im Blick. */
export const MAX_SEATS = 6;

export function loadSeats(): Seat[] {
  try {
    const raw: unknown = JSON.parse(getSetting('raeume') ?? '[]');
    return Array.isArray(raw) ? raw.filter((s): s is Seat => typeof s?.code === 'string' && typeof s.token === 'string' && (s.place === 0 || s.place === 1) && Object.hasOwn(CIVS, s.civ)) : [];
  } catch {
    return [];
  }
}

const store = (seats: Seat[]) => setSetting('raeume', JSON.stringify(seats));
export const keepSeat = (seat: Seat): void => store([seat, ...loadSeats().filter((s) => s.code !== seat.code)]);
export const dropSeat = (code: string): void => store(loadSeats().filter((s) => s.code !== code));

/** Raumcode in zwei Hälften, so liest er sich leichter vor. */
export const spell = (code: string): string => `${code.slice(0, 3)} ${code.slice(3)}`;

/** Adresse, die beim Öffnen gleich zum Raum führt. */
const linkTo = (code: string): string => `${location.origin}${location.pathname}#raum=${code}`;

/** Raumcode aus der Adresse, mit der die Seite geöffnet wurde. */
export function invitedTo(): string | null {
  const code = /^#raum=(.+)$/.exec(location.hash)?.[1];
  return code ? parseCode(code) : null;
}

export const forgetInvitation = (): void => {
  if (location.hash.startsWith('#raum=')) history.replaceState(null, '', location.pathname + location.search);
};

export function describeSetup(s: GameSetup): string {
  const rivals = s.rivals ? `${s.rivals === 1 ? 'ein Computervolk' : `${s.rivals} Computervölker`} (${DIFFICULTIES[s.difficulty].name})` : 'ohne Computervölker';
  return `${WORLDS[s.world].name}, ${LENGTHS[s.length].name.toLowerCase()}, ${rivals}`;
}

export interface LobbyActions {
  host(): void;
  join(code: string): Promise<void>;
  open(seat: Seat): void;
  leave(seat: Seat): void;
  /** Zurück zur Partie für sich allein. */
  home(): void;
}

function show(title: string, ...content: HTMLElement[]): void {
  $('online-title').textContent = title;
  $('online-body').replaceChildren(...content);
  if (!dialog('online').open) dialog('online').showModal();
}

const fine = (text: string) => el('p', text, 'fine');

function pairing(seat: Seat): HTMLElement {
  const head = el('h3');
  head.append(token(seat.civ), document.createTextNode(CIVS[seat.civ].name));
  if (seat.other) head.append(el('span', 'und'), token(seat.other), document.createTextNode(CIVS[seat.other].name));
  return head;
}

/** Übersicht: eigene Räume, neuen eröffnen, mit Code beitreten. */
export function showLobby(current: string | null, act: LobbyActions, prefilled = ''): void {
  const seats = loadSeats();
  const rooms = seats.map((seat) => {
    const box = el('div', '', 'people');
    const waiting = !seat.other;
    box.append(pairing(seat), el('span', waiting ? 'wartet' : `Runde ${seat.turn ?? 1}`));
    box.append(button(waiting ? `Code ${spell(seat.code)} zeigen` : seat.code === current ? 'Weiterspielen' : 'Öffnen', () => {
      dialog('online').close();
      if (seat.code !== current) act.open(seat);
    }, { className: 'strong' }));
    return box;
  });

  const form = el('form');
  form.id = 'join-form';
  const label = el('label', 'Raumcode');
  const input = el('input');
  Object.assign(input, { id: 'join-code', autocomplete: 'off', autocapitalize: 'characters', spellcheck: false, maxLength: CODE_LENGTH + 4, value: prefilled, placeholder: 'ABC 234', enterKeyHint: 'go' });
  label.htmlFor = input.id;
  const go = el('button', 'Beitreten');
  const note = el('p', '', 'problem');
  note.setAttribute('role', 'alert');
  form.append(label, input, go, note);
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const code = parseCode(input.value);
    if (!code) {
      note.textContent = `Ein Raumcode hat ${CODE_LENGTH} Zeichen, zum Beispiel ABC 234.`;
      return;
    }
    note.textContent = '';
    go.disabled = true;
    act.join(code).catch((error: Error) => (note.textContent = error.message)).finally(() => (go.disabled = false));
  });

  const full = seats.length >= MAX_SEATS;
  show('Zu zweit spielen',
    el('p', 'Zwei Menschen, zwei Geräte, eine Welt. Ihr zieht gleichzeitig, und die Runde endet, wenn ihr beide fertig seid. Ihr müsst nicht zur selben Zeit spielen, die Partie wartet auf euch.'),
    ...rooms,
    button('Partie eröffnen', () => {
      dialog('online').close();
      act.host();
    }, { className: 'primary', disabled: full }),
    ...(full ? [fine('Du hast schon sechs Partien. Verlasse erst eine davon.')] : [form]),
    ...(current ? [button('Zurück zu meiner eigenen Partie', () => {
      dialog('online').close();
      act.home();
    })] : []));
}

/** Zeigt den Code und wartet auf den Mitspieler. */
export function showWaiting(seat: Seat, act: LobbyActions): void {
  const code = el('p', spell(seat.code), 'code');
  code.setAttribute('aria-label', `Raumcode ${[...seat.code].join(' ')}`);
  const share = button('Einladung verschicken', () => {
    const text = `Spiel mit mir Zeitalter! Raumcode: ${spell(seat.code)}`;
    const url = linkTo(seat.code);
    const copy = () => navigator.clipboard.writeText(`${text}\n${url}`).then(() => (share.textContent = 'Kopiert, jetzt einfügen'));
    // Abbrechen im Teilen-Menü ist kein Fehler.
    (navigator.share ? navigator.share({ text, url }).catch((e: Error) => (e.name === 'AbortError' ? undefined : copy())) : copy()).catch(() => (share.textContent = 'Bitte den Code selbst weitergeben'));
  }, { className: 'primary' });
  show('Dein Raum ist offen',
    el('p', 'Gib diesen Code an deinen Mitspieler weiter:'), code, share,
    fine('Sobald er beitritt, beginnt die Partie. Du kannst solange allein weiterspielen, du bekommst dann Bescheid.'),
    button('Raum schließen', () => ask('Raum schließen?', 'Der Code gilt danach nicht mehr.', 'Schließen', () => {
      dialog('online').close();
      act.leave(seat);
    })));
}

/** Übersicht der laufenden Partie. */
export function showRoom(seat: Seat, view: RoomView | null, connected: boolean, over: boolean, act: LobbyActions): void {
  const state = !connected ? 'Keine Verbindung zum Server. Das Spiel versucht es von selbst weiter.' : view ? partnerText(view) : '';
  show('Partie zu zweit', pairing(seat), el('p', state),
    ...(view ? [fine(`Raum ${spell(seat.code)} · ${describeSetup(view.setup)}`)] : []),
    button('Alle Partien zu zweit', () => showLobby(seat.code, act)),
    button('Zurück zu meiner eigenen Partie', () => {
      dialog('online').close();
      act.home();
    }),
    button('Partie verlassen', () => ask('Partie verlassen?', over ? 'Sie verschwindet aus deiner Liste.' : 'Der Computer führt dein Volk dann weiter. Zurück kannst du nicht mehr.', 'Verlassen', () => {
      dialog('online').close();
      act.leave(seat);
    }), { disabled: !connected }));
}

const partnerOf = (view: RoomView) => view.seats[1 - view.seat];

/** Was der Mitspieler gerade macht, in einem Satz. */
export function partnerText(view: RoomView): string {
  const p = partnerOf(view);
  if (!p) return 'Dein Mitspieler ist noch nicht da.';
  const they = `Die ${CIVS[p.civ].people}`;
  if (p.left) return `${they} haben die Partie verlassen. Der Computer führt sie weiter.`;
  if (p.ready) return `${they} haben die Runde beendet${p.online ? '' : ' und sind gerade nicht da'}.`;
  return p.online ? `${they} ziehen noch.` : `${they} sind gerade nicht da.`;
}

/** Kleines Schild auf der Karte mit dem Stand des Mitspielers. */
export function renderPartner(seat: Seat | null, view: RoomView | null, connected: boolean): void {
  const chip = $('partner');
  const p = view && partnerOf(view);
  const civ = p?.civ ?? seat?.other;
  chip.hidden = !civ;
  if (!civ) return;
  const text = !connected || !p ? 'getrennt' : p.left ? 'Computer' : p.ready ? 'fertig' : p.online ? 'zieht' : 'nicht da';
  chip.replaceChildren(token(civ), document.createTextNode(text));
  chip.classList.toggle('off', !connected || !p || (!p.online && !p.left));
  chip.setAttribute('aria-label', connected && view ? partnerText(view) : 'Keine Verbindung zum Server');
}
