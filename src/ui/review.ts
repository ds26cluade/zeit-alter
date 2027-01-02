import { BUILDINGS } from '../data/buildings';
import { CIVS } from '../data/civs';
import type { CivId } from '../data/civs';
import { ERAS } from '../data/techs';
import { highlights, leads } from '../engine/history';
import type { Deed } from '../engine/history';
import type { GameState } from '../engine/state';
import { $, button, dialog, el } from './dom';
import { yearName } from './format';
import { peopleOf } from './peoples';

/** Linienfarben im Ton der Völker. Sie sind heller als die Wappen und auch bei Farbfehlsichtigkeit zu unterscheiden. */
const LINES: Record<CivId, string> = { rome: '#3987e5', egypt: '#b8730a', greece: '#007f5f', celts: '#8b2fa0' };
const HEIGHT = 190;
const PAD = { left: 34, right: 12, top: 10, bottom: 34 };
/** So viele Ereignisse stehen zunächst da. */
const SHORT_LIST = 12;
/** Abstand der Zeilen in der Tabelle. */
const TABLE_STEP = 10;

const SVG = 'http://www.w3.org/2000/svg';
function svg<K extends keyof SVGElementTagNameMap>(tag: K, attributes: Record<string, string | number>, text = ''): SVGElementTagNameMap[K] {
  const node = document.createElementNS(SVG, tag);
  for (const [k, v] of Object.entries(attributes)) node.setAttribute(k, String(v));
  node.textContent = text;
  return node;
}

/** Zeichen eines Volkes als Endpunkt seiner Linie, dieselbe Form wie auf der Karte. */
function mark(civ: CivId, x: number, y: number, r = 5): SVGElement {
  const points = {
    square: [[-r, -r], [r, -r], [r, r], [-r, r]],
    diamond: [[0, -r * 1.35], [r * 1.35, 0], [0, r * 1.35], [-r * 1.35, 0]],
    hexagon: [[-r * 0.6, -r], [r * 0.6, -r], [r * 1.2, 0], [r * 0.6, r], [-r * 0.6, r], [-r * 1.2, 0]],
  };
  const look = { fill: LINES[civ], stroke: 'var(--paper)', 'stroke-width': 2, 'paint-order': 'stroke' };
  const shape = CIVS[civ].token;
  return shape === 'circle' ? svg('circle', { cx: x, cy: y, r, ...look })
    : svg('polygon', { points: points[shape].map(([a, b]) => `${x + a!},${y + b!}`).join(' '), ...look });
}

/** Runde Schritte für die Achse, höchstens vier Linien. */
function scaleStep(top: number): number {
  const raw = top / 4;
  const size = 10 ** Math.floor(Math.log10(Math.max(1, raw)));
  return [1, 2, 5, 10].map((n) => n * size).find((n) => n >= raw)!;
}

/** Ein Ereignis als Satz. */
export function deedText(state: GameState, me: number, d: Deed): string {
  const mine = d.by === me;
  const who = mine ? 'Du' : `Die ${peopleOf(state, d.by)}`;
  const verb = (own: string, other: string) => `${who} ${mine ? own : other}`;
  const whom = (p: number, own: string, article: string, ending = '') => (p === me ? own : `${article} ${peopleOf(state, p).replace(/([^n])$/, ending ? `$1${ending}` : '$1')}`);
  switch (d.kind) {
    case 'captured': return `${verb('eroberst', 'erobern')} ${d.capital ? 'die Hauptstadt ' : ''}${d.city} ${whom(d.on, 'von dir', 'von den', 'n')}.`;
    case 'eliminated': return `${verb('löschst', 'löschen')} ${whom(d.on, 'dich', 'die')} aus.`;
    case 'war': return `${verb('erklärst', 'erklären')} ${whom(d.on, 'dir', 'den', 'n')} den Krieg.`;
    case 'ally': return `${verb('verbündest dich', 'verbünden sich')} mit ${whom(d.on, 'dir', 'den', 'n')}.`;
    case 'wonder': return `${verb('vollendest', 'vollenden')} in ${d.city} das Weltwunder „${BUILDINGS[d.item].name}“.`;
    case 'era': return `${verb('erreichst als Erster', 'erreichen als Erste')}: ${ERAS[d.era]}.`;
    case 'goal': return `${verb('beginnst', 'beginnen')} in ${d.city} mit dem Bau für den Sieg.`;
    case 'circled': return `${verb('umsegelst', 'umsegeln')} als Erste${mine ? 'r' : ''} die Welt.`;
  }
}

/** Kurve aller Runden, wer wann vorn lag und die wichtigsten Ereignisse. */
export function showReview(state: GameState, me: number): void {
  const { history } = state;
  const body = $('review-body');
  const rows = history?.points[0]?.length ?? 0;
  if (!history || rows < 2) {
    body.replaceChildren(el('p', 'Für diese Partie gibt es keine Aufzeichnung. Neue Partien zeichnen von der ersten Runde an auf.'));
    dialog('review').showModal();
    return;
  }
  const { points, from } = history;
  const civ = (p: number) => state.players[p]!.civ;
  const name = (p: number) => `${peopleOf(state, p)}${p === me ? ' (du)' : ''}`;
  // Das eigene Volk zuletzt, seine Linie liegt dann oben.
  const order = state.players.map((_, p) => p).filter((p) => p !== me).concat(me);

  // Werte der gewählten Runde, zugleich die Legende.
  const when = el('p', '', 'when');
  const legend = el('dl', '', 'legend');
  const values = state.players.map(() => el('dd'));
  const ranking = state.players.map((_, p) => p).sort((a, b) => points[b]!.at(-1)! - points[a]!.at(-1)! || a - b);
  for (const p of ranking) {
    const term = el('dt');
    const key = svg('svg', { width: 30, height: 14, 'aria-hidden': 'true' });
    key.append(svg('line', { x1: 0, x2: 30, y1: 7, y2: 7, stroke: LINES[civ(p)], 'stroke-width': p === me ? 3 : 2 }), mark(civ(p), 15, 7, 4));
    term.append(key, document.createTextNode(name(p)));
    legend.append(term, values[p]!);
  }

  const frame = el('div', '', 'plot');
  body.replaceChildren(when, legend, frame);
  if (!dialog('review').open) dialog('review').showModal();

  const width = frame.clientWidth;
  const step = scaleStep(Math.max(...points.flat()));
  const top = step * Math.ceil(Math.max(...points.flat()) / step);
  const x = (i: number) => PAD.left + (i / (rows - 1)) * (width - PAD.left - PAD.right);
  const y = (n: number) => PAD.top + (1 - n / top) * (HEIGHT - PAD.top - PAD.bottom);
  const chart = svg('svg', { viewBox: `0 0 ${width} ${HEIGHT}`, width, height: HEIGHT, role: 'slider', tabindex: 0, 'aria-label': 'Punkte aller Völker, Runde wählen', 'aria-valuemin': from, 'aria-valuemax': from + rows - 1 });
  for (let n = 0; n <= top; n += step) {
    chart.append(svg('line', { x1: PAD.left, x2: width - PAD.right, y1: y(n), y2: y(n), class: 'grid' }), svg('text', { x: PAD.left - 6, y: y(n) + 4, 'text-anchor': 'end' }, String(n)));
  }
  // Streifen darunter: die Farbe des Volkes, das gerade vorn lag.
  const spans = leads(history);
  for (const l of spans) {
    const a = x(l.from - from);
    const b = x(Math.min(rows - 1, l.to + 1 - from));
    chart.append(svg('rect', { x: a, y: HEIGHT - PAD.bottom + 6, width: Math.max(1, b - a - 2), height: 8, rx: 2, fill: LINES[civ(l.player)] }));
  }
  const middle = Math.round((rows - 1) / 2);
  for (const [i, anchor] of [[0, 'start'], [middle, 'middle'], [rows - 1, 'end']] as const) {
    chart.append(svg('text', { x: i ? x(i) : PAD.left, y: HEIGHT - 4, 'text-anchor': anchor }, `${i ? '' : 'Rd. '}${from + i}`));
  }
  for (const p of order) {
    // Ein ausgelöschtes Volk endet dort, wo es verschwand.
    const gone = points[p]!.indexOf(0);
    const line = gone > 0 ? points[p]!.slice(0, gone) : points[p]!;
    chart.append(svg('polyline', { points: line.map((n, i) => `${x(i).toFixed(1)},${y(n).toFixed(1)}`).join(' '), fill: 'none', stroke: LINES[civ(p)], 'stroke-width': p === me ? 3 : 2, 'stroke-linejoin': 'round', 'stroke-linecap': 'round' }),
      mark(civ(p), x(line.length - 1), y(line.at(-1)!)));
  }
  const cross = svg('line', { y1: PAD.top, y2: HEIGHT - PAD.bottom + 14, class: 'cross' });
  chart.append(cross);
  frame.append(chart);

  let chosen = rows - 1;
  const choose = (i: number) => {
    chosen = Math.max(0, Math.min(rows - 1, i));
    const turn = from + chosen;
    when.textContent = `Punkte in Runde ${turn} · ${yearName(turn)}`;
    state.players.forEach((_, p) => (values[p]!.textContent = String(points[p]![chosen])));
    cross.setAttribute('x1', String(x(chosen)));
    cross.setAttribute('x2', String(x(chosen)));
    chart.setAttribute('aria-valuenow', String(turn));
    chart.setAttribute('aria-valuetext', `Runde ${turn}: ${ranking.map((p) => `${name(p)} ${points[p]![chosen]}`).join(', ')}`);
  };
  const follow = (e: PointerEvent) => choose(Math.round(((e.clientX - chart.getBoundingClientRect().left - PAD.left) / (width - PAD.left - PAD.right)) * (rows - 1)));
  chart.addEventListener('pointerdown', (e) => {
    chart.setPointerCapture(e.pointerId);
    follow(e);
  });
  chart.addEventListener('pointermove', (e) => {
    if (e.pointerType === 'mouse' || chart.hasPointerCapture(e.pointerId)) follow(e);
  });
  chart.addEventListener('keydown', (e) => {
    const to = { ArrowLeft: chosen - 1, ArrowRight: chosen + 1, Home: 0, End: rows - 1 }[e.key];
    if (to === undefined) return;
    e.preventDefault();
    choose(to);
  });
  choose(rows - 1);

  const lead = el('p', `Vorn lagen: ${spans.map((l) => `${l.player === me ? 'du' : `die ${peopleOf(state, l.player)}`} (Runde ${l.from} bis ${l.to})`).join(', ')}.`);
  body.append(el('p', `${from > 1 ? `Aufgezeichnet seit Runde ${from}. ` : ''}Zieh mit dem Finger über die Kurve, um jede Runde anzusehen. Der Streifen darunter zeigt, wer vorn lag.`, 'fine'));
  if (state.players.length > 1) body.append(lead);

  const events = el('ol', '', 'deeds');
  const fill = (deeds: Deed[]) => events.replaceChildren(...deeds.map((d) => {
    const item = el('li');
    item.append(button(deedText(state, me, d), () => {
      choose(d.turn - from);
      when.scrollIntoView({ block: 'nearest' });
    }, { sub: `Runde ${d.turn} · ${yearName(d.turn)}` }));
    return item;
  }));
  if (history.deeds.length) {
    fill(highlights(history, me, SHORT_LIST));
    body.append(el('h3', 'Die wichtigsten Ereignisse'), events);
    if (history.deeds.length > SHORT_LIST) {
      const all = button(`Alle ${history.deeds.length} Ereignisse zeigen`, () => {
        fill(history.deeds);
        all.remove();
      });
      body.append(all);
    }
  }

  const table = el('table');
  const head = el('tr');
  head.append(el('th', 'Runde'), ...ranking.map((p) => el('th', peopleOf(state, p))));
  table.append(head);
  for (let i = 0; i < rows; i++) {
    if ((from + i) % TABLE_STEP && i && i < rows - 1) continue;
    const row = el('tr');
    row.append(el('th', String(from + i)), ...ranking.map((p) => el('td', String(points[p]![i]))));
    table.append(row);
  }
  const details = el('details');
  details.append(el('summary', 'Punkte als Tabelle'), table);
  body.append(details);
  dialog('review').scrollTop = 0;
}
