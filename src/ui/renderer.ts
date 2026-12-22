import type { ResourceId, TerrainId } from '../data/terrain';
import type { UnitTypeId } from '../data/units';
import { fromPixel, neighbor, neighbors, toPixel } from '../engine/hex';
import { roundsUntil } from '../engine/path';
import type { PathStep } from '../engine/path';
import { hash2 } from '../engine/rng';
import { knownResource } from '../engine/state';
import type { GameState, Tile, Unit } from '../engine/state';
import { HEX } from './camera';
import type { Camera } from './camera';

export interface Scene {
  state: GameState;
  player: number;
  visible: Set<number>;
  /** Während einer Bewegung noch nicht aufzudeckende Felder. */
  hidden: Set<number>;
  selected: Unit | null;
  infoTile: number | null;
  reachable: Set<number> | null;
  path: PathStep[] | null;
  /** Zwischenposition einer gerade ziehenden Einheit. */
  moving: { unitId: number; x: number; y: number } | null;
}

// Farben und Zeichen lehnen sich an gedruckte Landeskarten an.
const FILL: Record<TerrainId, string> = {
  grass: '#c3dfa2',
  plains: '#ece5a8',
  tundra: '#dbe2de',
  desert: '#f5d9a3',
  hill: '#e3cf9f',
  coast: '#b5dcee',
  mountain: '#c5cad1',
};
const DEEP = '#93c8e3';
const PAPER = '#eceeed';
const INK = '#22333b';
const CONTOUR = '#a8713a';
const COASTLINE = '#2f76a3';
const SIGNAL = '#d1232a';

const CORNERS = Array.from({ length: 6 }, (_, k) => {
  const a = (Math.PI / 180) * (60 * k - 30);
  return [Math.cos(a), Math.sin(a)] as const;
});

type Ctx = CanvasRenderingContext2D;

function hexPath(c: Ctx, x: number, y: number, size: number): void {
  CORNERS.forEach(([cx, cy], k) => (k ? c.lineTo(x + cx * size, y + cy * size) : c.moveTo(x + cx * size, y + cy * size)));
  c.closePath();
}

function poly(c: Ctx, points: readonly number[]): void {
  c.beginPath();
  for (let k = 0; k < points.length; k += 2) c.lineTo(points[k]!, points[k + 1]!);
}

export function draw(c: Ctx, cam: Camera, dpr: number, scene: Scene): void {
  const { state, player, visible, hidden } = scene;
  const { map } = state;
  const { explored } = state.players[player]!;
  const seen = (i: number) => i >= 0 && explored[i] === 1 && !hidden.has(i);

  c.setTransform(dpr, 0, 0, dpr, 0, 0);
  c.fillStyle = PAPER;
  c.fillRect(0, 0, cam.width, cam.height);
  c.scale(cam.zoom, cam.zoom);
  c.translate(-cam.x, -cam.y);
  c.lineJoin = 'round';
  c.lineCap = 'round';

  // Nur Felder im Bildausschnitt.
  const rowFrom = Math.max(0, Math.floor(cam.y / (1.5 * HEX)) - 1);
  const rowTo = Math.min(map.height - 1, Math.ceil((cam.y + cam.height / cam.zoom) / (1.5 * HEX)) + 1);
  const colW = Math.sqrt(3) * HEX;
  const colFrom = Math.max(0, Math.floor(cam.x / colW) - 1);
  const colTo = Math.min(map.width - 1, Math.ceil((cam.x + cam.width / cam.zoom) / colW) + 1);
  const known: number[] = [];
  const blank: number[] = [];
  for (let r = rowFrom; r <= rowTo; r++) {
    for (let col = colFrom; col <= colTo; col++) {
      const i = r * map.width + col;
      (seen(i) ? known : blank).push(i);
    }
  }
  const at = (i: number) => toPixel(map, i, HEX);

  // Unvermessenes Gebiet: leeres Papier mit Passkreuzen.
  c.beginPath();
  for (const i of blank) {
    const { x, y } = at(i);
    c.moveTo(x - 4, y);
    c.lineTo(x + 4, y);
    c.moveTo(x, y - 4);
    c.lineTo(x, y + 4);
  }
  c.strokeStyle = '#c3cbcc';
  c.lineWidth = 1.2;
  c.stroke();

  // Flächen, nach Farbe gebündelt. Leicht überlappend, damit keine Haarlinien durchscheinen.
  const fills = new Map<string, number[]>();
  for (const i of known) {
    const t = map.tiles[i]!;
    const deep = t.terrain === 'coast' && !neighbors(map, i).some((n) => seen(n) && map.tiles[n]!.terrain !== 'coast');
    const color = deep ? DEEP : FILL[t.terrain];
    const list = fills.get(color);
    if (list) list.push(i);
    else fills.set(color, [i]);
  }
  for (const [color, list] of fills) {
    c.beginPath();
    for (const i of list) hexPath(c, at(i).x, at(i).y, HEX + 0.5);
    c.fillStyle = color;
    c.fill();
  }

  // In der Gesamtansicht wären Gitter, Wellen und Vorkommen nur Rauschen und kosten Zeit.
  const detailed = cam.zoom > 0.35;
  if (detailed) {
    c.beginPath();
    for (const i of known) hexPath(c, at(i).x, at(i).y, HEX);
    c.strokeStyle = 'rgba(34,51,59,.13)';
    c.lineWidth = 1;
    c.stroke();
  }

  for (const i of known) {
    const t = map.tiles[i]!;
    if (detailed || t.forest || t.terrain === 'hill' || t.terrain === 'mountain') decorate(c, t, i, at(i).x, at(i).y);
  }

  // Küstenlinie
  c.beginPath();
  for (const i of known) {
    if (map.tiles[i]!.terrain === 'coast') continue;
    const { x, y } = at(i);
    for (let d = 0; d < 6; d++) {
      const n = neighbor(map, i, d);
      if (!seen(n) || map.tiles[n]!.terrain !== 'coast') continue;
      const a = CORNERS[d]!;
      const b = CORNERS[(d + 1) % 6]!;
      c.moveTo(x + a[0] * HEX, y + a[1] * HEX);
      c.lineTo(x + b[0] * HEX, y + b[1] * HEX);
    }
  }
  c.strokeStyle = COASTLINE;
  c.lineWidth = 2.6;
  c.stroke();

  for (const i of known) {
    const r = knownResource(state.players[player]!, map.tiles[i]!);
    if (r && detailed) drawResource(c, r, at(i).x, at(i).y + 15);
  }

  // Schon gesehen, aber gerade nicht im Blick: wie verblasster Druck.
  c.beginPath();
  for (const i of known) if (!visible.has(i)) hexPath(c, at(i).x, at(i).y, HEX + 0.5);
  c.fillStyle = 'rgba(226,230,231,.42)';
  c.fill();

  if (scene.reachable) drawReach(c, scene, at);
  if (scene.infoTile !== null) {
    const { x, y } = at(scene.infoTile);
    c.beginPath();
    hexPath(c, x, y, HEX - 1.5);
    c.strokeStyle = INK;
    c.lineWidth = 3;
    c.stroke();
  }

  // Beim Herauszoomen schrumpfen Figuren und Wegmarken langsamer als die Karte.
  const markScale = Math.max(1, 0.62 / cam.zoom);
  if (scene.selected && scene.path) drawPath(c, scene, at, markScale);
  for (const u of state.units) {
    const own = u.owner === player;
    if (!own && !visible.has(u.pos)) continue;
    const m = scene.moving?.unitId === u.id ? scene.moving : at(u.pos);
    drawUnit(c, u, m.x, m.y, markScale, scene.selected?.id === u.id);
  }
}

function drawReach(c: Ctx, scene: Scene, at: (i: number) => { x: number; y: number }): void {
  const { state, selected, reachable } = scene;
  const inside = (i: number) => reachable!.has(i) || i === selected!.pos;
  c.beginPath();
  for (const i of [...reachable!, selected!.pos]) {
    const { x, y } = at(i);
    for (let d = 0; d < 6; d++) {
      if (inside(neighbor(state.map, i, d))) continue;
      const a = CORNERS[d]!;
      const b = CORNERS[(d + 1) % 6]!;
      c.moveTo(x + a[0] * HEX, y + a[1] * HEX);
      c.lineTo(x + b[0] * HEX, y + b[1] * HEX);
    }
  }
  c.strokeStyle = 'rgba(255,255,255,.9)';
  c.lineWidth = 6;
  c.stroke();
  c.strokeStyle = SIGNAL;
  c.lineWidth = 2.6;
  c.stroke();
}

function drawPath(c: Ctx, scene: Scene, at: (i: number) => { x: number; y: number }, scale: number): void {
  const path = scene.path!;
  const from = at(scene.selected!.pos);
  c.beginPath();
  c.moveTo(from.x, from.y);
  for (const s of path) c.lineTo(at(s.tile).x, at(s.tile).y);
  c.strokeStyle = 'rgba(255,255,255,.95)';
  c.lineWidth = 9 * scale;
  c.stroke();
  c.setLineDash([9 * scale, 8 * scale]);
  c.strokeStyle = SIGNAL;
  c.lineWidth = 4 * scale;
  c.stroke();
  c.setLineDash([]);

  // Zahl am letzten Feld jeder Runde: so viele Runden dauert es bis dorthin.
  c.font = `700 ${14 * scale}px -apple-system, system-ui, sans-serif`;
  c.textAlign = 'center';
  c.textBaseline = 'middle';
  path.forEach((s, k) => {
    const last = k === path.length - 1;
    if (!last && path[k + 1]!.turn === s.turn) return;
    const { x, y } = at(s.tile);
    c.beginPath();
    c.arc(x, y, (last ? 14 : 11) * scale, 0, 2 * Math.PI);
    c.fillStyle = last ? SIGNAL : '#fff';
    c.fill();
    c.strokeStyle = last ? '#fff' : SIGNAL;
    c.lineWidth = 2.5 * scale;
    c.stroke();
    c.fillStyle = last ? '#fff' : SIGNAL;
    c.fillText(String(roundsUntil(scene.selected!, s)), x, y + scale);
  });
}

function decorate(c: Ctx, t: Tile, i: number, x: number, y: number): void {
  const h = (k: number) => hash2(i, k, 17);
  c.save();
  c.translate(x, y);
  if (t.terrain === 'hill') {
    // Höhenlinien: ineinanderliegende, leicht verbeulte Ringe.
    c.strokeStyle = CONTOUR;
    const cx = (h(1) - 0.5) * 8;
    const cy = (h(2) - 0.5) * 8;
    const turn = h(3) * Math.PI;
    for (const [k, r] of [21, 14, 7.5].entries()) {
      c.beginPath();
      for (let a = 0; a <= 16; a++) {
        const w = (a / 16) * 2 * Math.PI;
        const bump = 1 + 0.16 * Math.sin(2 * w + turn) + 0.08 * Math.sin(3 * w + 2 * turn);
        c.lineTo(cx + Math.cos(w) * r * bump, cy + Math.sin(w) * r * 0.82 * bump);
      }
      c.lineWidth = k === 0 ? 1.8 : 1.1;
      c.stroke();
    }
  } else if (t.terrain === 'mountain') {
    const peak = (px: number, py: number, s: number) => {
      c.save();
      c.translate(px, py);
      c.scale(s, s);
      poly(c, [-15, 12, -5, -7, 0, -15, 6, -4, 16, 12]);
      c.closePath();
      c.fillStyle = '#eef1f4';
      c.fill();
      poly(c, [0, -15, 6, -4, 16, 12, 3, 12, 5, 3, -1, -4]);
      c.closePath();
      c.fillStyle = '#7d8896';
      c.fill();
      poly(c, [-15, 12, -5, -7, 0, -15, 6, -4, 16, 12]);
      c.strokeStyle = '#46525f';
      c.lineWidth = 1.7;
      c.stroke();
      c.restore();
    };
    const flip = h(1) > 0.5 ? 1 : -1;
    peak(-9 * flip, -4, 0.72);
    peak(6 * flip, 3, 0.85 + 0.25 * h(2));
  } else if (t.terrain === 'coast') {
    if (h(1) > 0.55) {
      c.beginPath();
      const wy = (h(2) - 0.5) * 22;
      const wx = (h(3) - 0.5) * 18;
      c.moveTo(wx - 9, wy);
      c.quadraticCurveTo(wx - 4.5, wy - 4, wx, wy);
      c.quadraticCurveTo(wx + 4.5, wy + 4, wx + 9, wy);
      c.strokeStyle = 'rgba(47,118,163,.45)';
      c.lineWidth = 1.4;
      c.stroke();
    }
  } else if (t.terrain === 'desert') {
    c.fillStyle = '#c99a4e';
    c.beginPath();
    for (let k = 0; k < 9; k++) {
      const px = (h(k) - 0.5) * 38;
      const py = (h(k + 20) - 0.5) * 34;
      c.moveTo(px + 1.1, py);
      c.arc(px, py, 1.1, 0, 2 * Math.PI);
    }
    c.fill();
  } else if (t.terrain === 'tundra' && !t.forest) {
    c.beginPath();
    for (let k = 0; k < 4; k++) {
      const px = (h(k) - 0.5) * 34;
      const py = (h(k + 20) - 0.5) * 32;
      c.moveTo(px - 4, py);
      c.lineTo(px + 4, py);
    }
    c.strokeStyle = '#93a39f';
    c.lineWidth = 1.3;
    c.stroke();
  }
  if (t.forest) {
    c.fillStyle = 'rgba(92,158,82,.42)';
    c.beginPath();
    hexPath(c, 0, 0, HEX);
    c.fill();
    c.beginPath();
    for (let k = 0; k < 7; k++) {
      const a = (k / 6) * 2 * Math.PI + h(40);
      const d = k === 6 ? 0 : 17;
      const px = Math.cos(a) * d + (h(k) - 0.5) * 6;
      const py = Math.sin(a) * d * 0.92 + (h(k + 20) - 0.5) * 6;
      const r = 3.6 + 1.8 * h(k + 10);
      c.moveTo(px + r, py);
      c.arc(px, py, r, 0, 2 * Math.PI);
    }
    c.fillStyle = '#7db56d';
    c.fill();
    c.strokeStyle = '#336b34';
    c.lineWidth = 1.3;
    c.stroke();
  }
  c.restore();
}

function drawResource(c: Ctx, r: ResourceId, x: number, y: number): void {
  c.save();
  c.translate(x, y);
  c.beginPath();
  c.arc(0, 0, 9, 0, 2 * Math.PI);
  c.fillStyle = '#fff';
  c.fill();
  c.strokeStyle = INK;
  c.lineWidth = 1.4;
  c.stroke();
  c.lineWidth = 1.5;
  c.beginPath();
  if (r === 'wheat') {
    c.strokeStyle = '#a87608';
    c.moveTo(0, 6);
    c.lineTo(0, -5);
    for (const py of [-3, 0, 3]) {
      c.moveTo(-3.5, py - 2.5);
      c.lineTo(0, py);
      c.lineTo(3.5, py - 2.5);
    }
    c.stroke();
  } else if (r === 'fish') {
    c.fillStyle = COASTLINE;
    c.ellipse(-1, 0, 4.6, 2.8, 0, 0, 2 * Math.PI);
    c.moveTo(2.5, 0);
    c.lineTo(6, -3);
    c.lineTo(6, 3);
    c.closePath();
    c.fill();
  } else if (r === 'gold') {
    c.fillStyle = '#e3a712';
    for (const [px, py] of [[-2.7, 2], [2.7, 2], [0, -2.6]] as const) {
      c.moveTo(px + 2.5, py);
      c.arc(px, py, 2.5, 0, 2 * Math.PI);
    }
    c.fill();
  } else if (r === 'horses') {
    c.strokeStyle = '#7a4a22';
    c.lineWidth = 2.4;
    c.arc(0, -0.5, 4, 0.75 * Math.PI, 2.25 * Math.PI);
    c.stroke();
  } else {
    c.fillStyle = '#5b6672';
    poly(c, [-5, 3.5, -3, -3.5, 3, -3.5, 5, 3.5]);
    c.fill();
  }
  c.restore();
}

/** Zeichen der Einheiten, gezeichnet in einem Feld von −12 bis 12. */
export function unitGlyph(c: Ctx, type: UnitTypeId): void {
  c.strokeStyle = c.fillStyle = '#fff';
  c.lineCap = 'round';
  c.lineJoin = 'round';
  if (type === 'scout') {
    // Kompassnadel
    c.save();
    c.rotate(Math.PI / 5);
    poly(c, [0, -11, 4, 0, -4, 0]);
    c.fill();
    poly(c, [0, 11, 4, 0, -4, 0]);
    c.closePath();
    c.lineWidth = 1.6;
    c.stroke();
    c.restore();
  } else {
    // Schwert
    c.save();
    c.rotate(Math.PI / 4);
    poly(c, [0, -12, 2.6, -8, 2.6, 4, -2.6, 4, -2.6, -8]);
    c.fill();
    c.lineWidth = 2.6;
    poly(c, [-6, 5, 6, 5]);
    c.stroke();
    poly(c, [0, 5, 0, 11]);
    c.stroke();
    c.restore();
  }
}

function drawUnit(c: Ctx, u: Unit, x: number, y: number, scale: number, selected: boolean): void {
  c.save();
  c.translate(x, y - 2);
  c.scale(scale, scale);
  if (selected) {
    c.beginPath();
    c.arc(0, 0, 23, 0, 2 * Math.PI);
    c.fillStyle = 'rgba(255,255,255,.95)';
    c.fill();
    c.strokeStyle = SIGNAL;
    c.lineWidth = 2.5;
    c.stroke();
  }
  c.beginPath();
  c.arc(0, 0, 18, 0, 2 * Math.PI);
  c.fillStyle = u.moves > 0 ? '#1f4e79' : '#75899b';
  c.fill();
  c.strokeStyle = '#fff';
  c.lineWidth = 2.4;
  c.stroke();
  unitGlyph(c, u.type);
  if (u.goto !== null) {
    // Kleines Pfeilzeichen: Einheit ist auf dem Marsch.
    c.translate(14, -14);
    c.beginPath();
    c.arc(0, 0, 7, 0, 2 * Math.PI);
    c.fillStyle = SIGNAL;
    c.fill();
    c.lineWidth = 1.5;
    c.stroke();
    poly(c, [-2, -3.5, 2, 0, -2, 3.5]);
    c.lineWidth = 2;
    c.stroke();
  }
  c.restore();
}

/** Feld unter einem Bildschirmpunkt oder -1. */
export function tileAt(state: GameState, cam: Camera, sx: number, sy: number): number {
  const p = cam.toWorld(sx, sy);
  return fromPixel(state.map, p.x, p.y, HEX);
}
