import { isWonder } from '../data/buildings';
import { CIVS } from '../data/civs';
import type { CivId } from '../data/civs';
import { SPEED } from '../data/improvements';
import type { ResourceId, TerrainId } from '../data/terrain';
import { fromPixel, indexAt, nearX, neighbor, neighbors, ringWidth, toPixel } from '../engine/hex';
import { roundsUntil } from '../engine/path';
import type { PathStep } from '../engine/path';
import { hash2 } from '../engine/rng';
import { yieldsAt } from '../engine/city';
import { isAir } from '../engine/air';
import { defenderOf, maxCityHp, openPromotions } from '../engine/combat';
import { mood } from '../engine/mood';
import { isShaft } from '../engine/shafts';
import { atWar, cityAt, inhabitants, knownResource, needsOrders, slotOf, speedAt } from '../engine/state';
import { isShip, isWater } from '../engine/sea';
import type { City, GameState, Tile, Unit } from '../engine/state';
import { HEX } from './camera';
import type { Camera } from './camera';
import { poly, unitGlyph, yieldPip } from './glyphs';

export interface Scene {
  state: GameState;
  player: number;
  visible: Set<number>;
  selected: Unit | null;
  infoTile: number | null;
  reachable: Set<number> | null;
  path: PathStep[] | null;
  /** Geöffnete Stadt mit ihren bearbeitbaren und bearbeiteten Feldern. */
  city: { city: City; workable: number[]; worked: Set<number> } | null;
  /** Empfohlener Platz für die nächste Stadt. */
  site: number | null;
  /** Felder, auf denen „Alle an Land“ die Truppen des gewählten Schiffs absetzt. */
  landing: number[];
  /** Zwischenposition einer gerade ziehenden Einheit. */
  moving: { unitId: number; cargo: number[]; x: number; y: number } | null;
  /** Felder, die sich gerade angreifen lassen, und das vorgemerkte Ziel. */
  targets: Set<number>;
  aim: number | null;
  /** Schadenszahlen eines gezeigten Kampfes, `f` läuft von 0 bis 1. */
  hits: { tile: number; text: string }[];
  hitProgress: number;
}

// Farben und Zeichen lehnen sich an gedruckte Landeskarten an.
export const FILL: Record<TerrainId, string> = {
  grass: '#c3dfa2',
  plains: '#ece5a8',
  tundra: '#dbe2de',
  desert: '#f5d9a3',
  hill: '#e3cf9f',
  coast: '#b5dcee',
  mountain: '#c5cad1',
};
export const DEEP = '#93c8e3';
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

/** Lage eines Feldes, wahlweise auf der Seite des Ringes, die `by` am nächsten ist. */
type Place = (i: number, by?: number) => { x: number; y: number };

function hexPath(c: Ctx, x: number, y: number, size: number): void {
  CORNERS.forEach(([cx, cy], k) => (k ? c.lineTo(x + cx * size, y + cy * size) : c.moveTo(x + cx * size, y + cy * size)));
  c.closePath();
}

/** Fügt dem Pfad alle Kanten hinzu, für die `open` gilt. */
function edges(c: Ctx, x: number, y: number, size: number, open: (dir: number) => boolean): void {
  for (let d = 0; d < 6; d++) {
    if (!open(d)) continue;
    const a = CORNERS[d]!;
    const b = CORNERS[(d + 1) % 6]!;
    c.moveTo(x + a[0] * size, y + a[1] * size);
    c.lineTo(x + b[0] * size, y + b[1] * size);
  }
}

export function draw(c: Ctx, cam: Camera, dpr: number, scene: Scene): void {
  const { state, player, visible } = scene;
  const { map } = state;
  const { explored } = state.players[player]!;
  const seen = (i: number) => i >= 0 && explored[i] === 1;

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
  const colFrom = Math.floor(cam.x / colW) - 1;
  const colTo = Math.min(colFrom + map.width - 1, Math.ceil((cam.x + cam.width / cam.zoom) / colW) + 1);
  const known: number[] = [];
  const blank: number[] = [];
  for (let r = rowFrom; r <= rowTo; r++) {
    for (let col = colFrom; col <= colTo; col++) {
      const i = indexAt(map, col, r);
      (seen(i) ? known : blank).push(i);
    }
  }
  // Die Welt ist rund: Gezeichnet wird jedes Feld dort, wo es der Bildmitte am nächsten ist, oder neben einem anderen.
  const middle = cam.x + cam.width / 2 / cam.zoom;
  const at: Place = (i, by = middle) => {
    const p = toPixel(map, i, HEX);
    return { x: nearX(map, HEX, p.x, by), y: p.y };
  };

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
    edges(c, at(i).x, at(i).y, HEX, (d) => {
      const n = neighbor(map, i, d);
      return seen(n) && map.tiles[n]!.terrain === 'coast';
    });
  }
  c.strokeStyle = COASTLINE;
  c.lineWidth = 2.6;
  c.stroke();

  drawRoads(c, scene, known, seen, at);

  for (const i of known) {
    if (isShaft(map.tiles[i]!)) drawShaft(c, at(i).x, at(i).y);
    else if (detailed && map.tiles[i]!.improvement) drawImprovement(c, map.tiles[i]!, at(i).x, at(i).y);
    if (map.tiles[i]!.fort) drawFort(c, at(i).x, at(i).y);
    if (map.tiles[i]!.tunnel) drawTunnel(c, at(i).x, at(i).y);
    const r = knownResource(state.players[player]!, map.tiles[i]!);
    if (r && detailed) drawResource(c, r, at(i).x, at(i).y + 15);
  }

  // Schon gesehen, aber gerade nicht im Blick: wie verblasster Druck.
  c.beginPath();
  for (const i of known) if (!visible.has(i)) hexPath(c, at(i).x, at(i).y, HEX + 0.5);
  c.fillStyle = 'rgba(226,230,231,.42)';
  c.fill();

  // Gebietsgrenzen, jeweils knapp innerhalb des Gebiets, damit Nachbarn nebeneinander sichtbar bleiben.
  const cityOwner = new Map(state.cities.map((x) => [x.id, x.owner]));
  const ownerOf = (i: number) => {
    const id = map.tiles[i]?.city;
    return id === undefined ? undefined : cityOwner.get(id);
  };
  state.players.forEach((p, owner) => {
    const land = known.filter((i) => ownerOf(i) === owner);
    if (!land.length) return;
    c.beginPath();
    for (const i of land) edges(c, at(i).x, at(i).y, HEX - 2.5, (d) => ownerOf(neighbor(map, i, d)) !== owner);
    c.strokeStyle = 'rgba(255,255,255,.75)';
    c.lineWidth = 7;
    c.stroke();
    c.strokeStyle = CIVS[p.civ].color;
    c.lineWidth = 3.4;
    c.stroke();
  });

  drawRoutes(c, scene, seen, at, Math.max(1, 0.5 / cam.zoom));
  if (scene.city) drawCityFields(c, scene, known, at);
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
  for (const city of state.cities) if (seen(city.pos)) drawCity(c, city, inhabitants(state, city), at(city.pos).x, at(city.pos).y, colorOf(state, city.owner));
  if (scene.site !== null) drawSite(c, at(scene.site).x, at(scene.site).y, markScale);
  if (scene.selected && scene.path) {
    // Ein weiter Weg kann auf der einen Seite hinaus- und auf der anderen wieder hereinführen.
    for (const turn of [-1, 0, 1]) {
      c.save();
      c.translate(turn * ringWidth(map, HEX), 0);
      drawPath(c, scene, at, markScale);
      c.restore();
    }
  }

  // Die gewählte Einheit zuletzt, damit sie oben liegt.
  const tileUnder = (p: { x: number; y: number }) => fromPixel(map, p.x, p.y, HEX);
  const { moving } = scene;
  const look = (u: Unit) => ({ civ: state.players[u.owner]!.civ, own: u.owner === player, hostile: atWar(state, player, u.owner), selected: scene.selected?.id === u.id });
  const tiles = new Map<number, Unit[]>();
  for (const u of state.units) {
    if ((u.owner !== player && !visible.has(u.pos)) || u.id === moving?.unitId || moving?.cargo.includes(u.id)) continue;
    tiles.set(u.pos, [...(tiles.get(u.pos) ?? []), u]);
  }
  const drawings: { top: boolean; draw: () => void }[] = [];
  for (const [tile, units] of tiles) {
    const { x, y } = at(tile);
    const inCity = cityAt(state, tile) !== undefined;
    const figures = figuresOn(state, player, units.filter((u) => !isAir(u.type)), scene.selected?.id);
    figures.forEach(({ unit, badge, aboard }, k) => {
      const side = (k - (figures.length - 1) / 2) * (figures.length > 2 ? 21 : 26);
      const scale = markScale * (figures.length > 2 ? 0.62 : inCity || figures.length > 1 ? 0.74 : 1);
      const afloat = !inCity && !aboard && !isShip(unit.type) && isWater(map.tiles[tile]!);
      drawings.push({ top: unit.id === scene.selected?.id, draw: () => drawUnit(c, unit, x + side, y - (inCity ? 15 : 0), scale, { ...look(unit), afloat, badge }) });
    });
    // Flugzeuge stehen klein links und rechts neben der Stadt.
    units.filter((u) => isAir(u.type)).forEach((u, k) => {
      drawings.push({ top: u.id === scene.selected?.id, draw: () => drawUnit(c, u, x + (k ? -25 : 25), y - 2, markScale * 0.56, { ...look(u), afloat: false, badge: '' }) });
    });
  }
  drawings.sort((a, b) => Number(a.top) - Number(b.top));
  for (const d of drawings) d.draw();
  const mover = moving && state.units.find((u) => u.id === moving.unitId);
  if (moving && mover && (mover.owner === player || visible.has(mover.pos))) {
    const afloat = !isShip(mover.type) && !isAir(mover.type) && isWater(map.tiles[tileUnder(moving)] ?? map.tiles[mover.pos]!);
    drawUnit(c, mover, cam.near(moving).x, moving.y - (isAir(mover.type) ? 2 : 0), markScale, { ...look(mover), afloat, badge: moving.cargo.length ? `+${moving.cargo.length}` : '' });
  }
  for (const city of state.cities) {
    if (!seen(city.pos)) continue;
    drawCityLabel(c, city, String(inhabitants(state, city)), at(city.pos).x, at(city.pos).y + 21, markScale, cam.zoom > 0.42, colorOf(state, city.owner), city.owner === player && !city.build, city.owner === player && mood(state, city) < 0, state.spies.some((s) => s.owner === player && s.arrived && s.city === city.id));
  }
  if (scene.selected) for (const tile of scene.landing) drawLanding(c, at(scene.selected.pos), at(tile, at(scene.selected.pos).x), markScale);
  for (const i of scene.targets) drawTarget(c, at(i).x, at(i).y, i === scene.aim);
  for (const h of scene.hits) drawHit(c, h.text, at(h.tile).x, at(h.tile).y, scene.hitProgress, markScale);
}

/** Handelswege als Punktlinie: eigene in Gold, feindliche in Rot, denn dort lässt sich plündern. */
function drawRoutes(c: Ctx, scene: Scene, seen: (i: number) => boolean, at: Place, scale: number): void {
  const { state, player } = scene;
  c.save();
  c.lineCap = 'round';
  for (const r of state.routes) {
    const from = state.cities.find((x) => x.id === r.city)!;
    const to = state.cities.find((x) => x.id === r.to)!;
    const hostile = atWar(state, player, from.owner);
    if (!hostile && from.owner !== player && to.owner !== player) continue;
    c.beginPath();
    [from.pos, ...r.path].forEach((i, k, all) => {
      if (!k || !seen(i) || !seen(all[k - 1]!)) return;
      const a = at(all[k - 1]!);
      const b = at(i, a.x);
      c.moveTo(a.x, a.y);
      c.lineTo(b.x, b.y);
    });
    for (const [color, width] of [['#fff', 7], [hostile ? SIGNAL : '#c98a00', 4.4]] as const) {
      c.setLineDash([0.1, 11.07 * scale]);
      c.strokeStyle = color;
      c.lineWidth = width * scale;
      c.stroke();
    }
  }
  c.restore();
}

/** Straßen weiß, Eisenbahnen schwarz-weiß gestreift, Autobahnen orange mit Mittelstreifen. Das langsamere Ende bestimmt das Bild. */
function drawRoads(c: Ctx, scene: Scene, known: number[], seen: (i: number) => boolean, at: Place): void {
  const { state } = scene;
  const { map } = state;
  const ways = { road: new Path2D(), rail: new Path2D(), motorway: new Path2D() };
  const used = { road: false, rail: false, motorway: false };
  const pathFor = (speed: number) => {
    const way = speed >= SPEED.motorway ? 'motorway' : speed >= SPEED.rail ? 'rail' : 'road';
    used[way] = true;
    return ways[way];
  };
  for (const i of known) {
    if (!map.tiles[i]!.road) continue;
    const { x, y } = at(i);
    const speed = speedAt(state, i);
    let linked = false;
    for (let d = 0; d < 6; d++) {
      const n = neighbor(map, i, d);
      if (!seen(n) || !map.tiles[n]!.road) continue;
      linked = true;
      if (d > 2) continue;
      const path = pathFor(Math.min(speed, speedAt(state, n)));
      path.moveTo(x, y);
      path.lineTo(at(n, x).x, at(n).y);
    }
    if (!linked && !cityAt(state, i)) {
      const path = pathFor(speed);
      path.moveTo(x - 9, y + 3);
      path.lineTo(x + 9, y - 3);
    }
  }
  const line = (path: Path2D, color: string, width: number, dash: number[] = []) => {
    c.strokeStyle = color;
    c.lineWidth = width;
    c.setLineDash(dash);
    c.stroke(path);
  };
  c.save();
  if (used.road) {
    line(ways.road, INK, 6);
    line(ways.road, '#fff', 3.4);
  }
  if (used.rail) {
    line(ways.rail, '#fff', 9);
    line(ways.rail, INK, 6.4);
    c.lineCap = 'butt';
    line(ways.rail, '#fff', 3.4, [7, 7]);
  }
  if (used.motorway) {
    line(ways.motorway, INK, 10.5);
    line(ways.motorway, '#f2a33a', 7.5);
    line(ways.motorway, '#fff', 1.8);
  }
  c.restore();
}

/** Festung im Grundriss: ein Wall mit vier Bastionen, groß genug, um hinter einer Figur hervorzuschauen. */
function drawFort(c: Ctx, x: number, y: number): void {
  c.save();
  c.translate(x, y);
  c.beginPath();
  for (let k = 0; k < 4; k++) {
    const turn = (k * Math.PI) / 2;
    for (const [a, r] of [[0.3, 20], [0.55, 31], [1.02, 31], [1.27, 20]] as const) c.lineTo(Math.cos(turn + a) * r, Math.sin(turn + a) * r * 0.86);
  }
  c.closePath();
  c.fillStyle = '#d8cdb6';
  c.fill();
  c.strokeStyle = '#fff';
  c.lineWidth = 5;
  c.stroke();
  c.strokeStyle = INK;
  c.lineWidth = 2.4;
  c.stroke();
  c.restore();
}

/** Bergmine: Schlägel und Eisen auf einer Goldmünze am Gipfel, damit unten Platz für einen Tunnel bleibt. */
function drawShaft(c: Ctx, x: number, y: number): void {
  c.save();
  c.translate(x + 12, y - 13);
  c.beginPath();
  c.arc(0, 0, 11, 0, 2 * Math.PI);
  c.fillStyle = '#f0b92c';
  c.fill();
  c.strokeStyle = '#fff';
  c.lineWidth = 2;
  c.stroke();
  c.strokeStyle = INK;
  for (const side of [1, -1]) {
    c.save();
    c.rotate((side * Math.PI) / 4);
    c.lineWidth = 2;
    poly(c, [0, -5.5, 0, 7.5]);
    c.stroke();
    c.lineWidth = 3.8;
    poly(c, [-3, -5.5, 3, -5.5]);
    c.stroke();
    c.restore();
  }
  c.restore();
}

/** Tunnelportal vor dem Berg. */
function drawTunnel(c: Ctx, x: number, y: number): void {
  c.save();
  c.translate(x, y + 3);
  for (const [r, color] of [[12, '#fff'], [10.5, '#8d8371'], [7, INK]] as const) {
    c.beginPath();
    c.moveTo(-r, 9);
    c.lineTo(-r, 0);
    c.arc(0, 0, r, Math.PI, 0);
    c.lineTo(r, 9);
    c.closePath();
    c.fillStyle = color;
    c.fill();
  }
  c.restore();
}

function drawImprovement(c: Ctx, t: Tile, x: number, y: number): void {
  c.save();
  c.translate(x, y);
  if (t.improvement === 'farm') {
    // Zwei Ackerparzellen mit Furchen
    for (const [px, py, turn] of [[-12, -10, -0.25], [12, -9, 0.3]] as const) {
      c.save();
      c.translate(px, py);
      c.rotate(turn);
      c.fillStyle = '#f3dc7c';
      c.fillRect(-9, -7, 18, 14);
      c.strokeStyle = '#8a6a14';
      c.lineWidth = 1.2;
      c.strokeRect(-9, -7, 18, 14);
      c.beginPath();
      for (const k of [-4.5, 0, 4.5]) {
        c.moveTo(k, -6);
        c.lineTo(k, 6);
      }
      c.stroke();
      c.restore();
    }
  } else if (t.improvement === 'mine') {
    // Schlägel und Eisen, das Kartenzeichen für Bergwerke
    c.translate(0, -10);
    for (const side of [1, -1]) {
      c.save();
      c.rotate((side * Math.PI) / 4);
      for (const [color, extra] of [['#fff', 2.4], [INK, 0]] as const) {
        c.strokeStyle = color;
        c.lineWidth = 2.6 + extra;
        poly(c, [0, -8, 0, 10]);
        c.stroke();
        c.lineWidth = 5 + extra;
        poly(c, [-4, -8, 4, -8]);
        c.stroke();
      }
      c.restore();
    }
  } else {
    // Koppel
    c.strokeStyle = '#7a4a22';
    c.lineWidth = 1.8;
    c.strokeRect(-14, -19, 28, 15);
    c.beginPath();
    for (const px of [-14, -4.7, 4.7, 14]) {
      c.moveTo(px, -21);
      c.lineTo(px, -2);
    }
    c.stroke();
  }
  c.restore();
}

const colorOf = (state: GameState, player: number): string => CIVS[state.players[player]!.civ].color;

/** Fadenkreuz um ein angreifbares Feld, gefüllt beim vorgemerkten Ziel. */
function drawTarget(c: Ctx, x: number, y: number, aimed: boolean): void {
  if (aimed) {
    c.beginPath();
    hexPath(c, x, y, HEX - 2);
    c.fillStyle = 'rgba(209,35,42,.28)';
    c.fill();
  }
  for (const [color, width] of [['#fff', 7], [SIGNAL, 3.6]] as const) {
    c.beginPath();
    // Nur die Ecken, damit Gelände und Figur erkennbar bleiben.
    CORNERS.forEach(([cx, cy], k) => {
      const [ax, ay] = CORNERS[(k + 5) % 6]!;
      const [bx, by] = CORNERS[(k + 1) % 6]!;
      const s = HEX - 3;
      c.moveTo(x + (cx * 0.72 + ax * 0.28) * s, y + (cy * 0.72 + ay * 0.28) * s);
      c.lineTo(x + cx * s, y + cy * s);
      c.lineTo(x + (cx * 0.72 + bx * 0.28) * s, y + (cy * 0.72 + by * 0.28) * s);
    });
    c.strokeStyle = color;
    c.lineWidth = width;
    c.stroke();
  }
}

/** Aufsteigende Schadenszahl. */
function drawHit(c: Ctx, text: string, x: number, y: number, f: number, scale: number): void {
  c.save();
  c.translate(x, y - (22 + 22 * f) * scale);
  c.scale(scale, scale);
  c.globalAlpha = f > 0.75 ? (1 - f) * 4 : 1;
  c.font = '800 22px -apple-system, system-ui, sans-serif';
  c.textAlign = 'center';
  c.textBaseline = 'middle';
  c.strokeStyle = '#fff';
  c.lineWidth = 6;
  c.strokeText(text, 0, 0);
  c.fillStyle = SIGNAL;
  c.fillText(text, 0, 0);
  c.restore();
}

/** Lebensbalken, nur bei Schaden. Die Länge zählt, die Farbe unterstützt nur. */
function drawHealth(c: Ctx, share: number, y: number, width: number): void {
  if (share >= 1) return;
  c.fillStyle = '#fff';
  c.fillRect(-width / 2 - 1.5, y - 1.5, width + 3, 8);
  c.fillStyle = INK;
  c.fillRect(-width / 2, y, width, 5);
  c.fillStyle = share > 0.6 ? '#5fbf55' : share > 0.3 ? '#f0b92c' : '#ff6a5f';
  c.fillRect(-width / 2, y, Math.max(1.5, width * share), 5);
}

/** Stadt als Gruppe von Gebäudegrundrissen, wie auf einer Landeskarte. */
function drawCity(c: Ctx, city: City, pop: number, x: number, y: number, color: string): void {
  c.save();
  c.translate(x, y);
  c.beginPath();
  c.arc(0, 0, 23, 0, 2 * Math.PI);
  c.fillStyle = '#f7efe2';
  c.fill();
  // Eine Mauer zeigt sich als kräftiger Ring.
  c.strokeStyle = color;
  c.lineWidth = city.buildings.includes('walls') ? 5 : 2;
  c.stroke();
  const spots = [[0, 0], [-10, -5], [9, -8], [-6, 9], [10, 7], [-1, -14], [-15, 5], [3, 15], [16, -1]] as const;
  for (const [k, [px, py]] of spots.slice(0, Math.min(9, 3 + pop)).entries()) {
    const h = (n: number) => hash2(city.pos, k * 7 + n, 23);
    c.save();
    c.translate(px, py);
    c.rotate((h(1) - 0.5) * 0.9);
    const w = 6 + 3.5 * h(2);
    const d = 5 + 3 * h(3);
    c.fillStyle = k === 0 && city.buildings.includes('palace') ? SIGNAL : INK;
    c.fillRect(-w / 2, -d / 2, w, d);
    c.restore();
  }
  if (city.buildings.some(isWonder)) drawStar(c, 19, -17);
  c.restore();
}

/** Goldener Stern an einer Stadt mit Weltwunder. */
function drawStar(c: Ctx, x: number, y: number): void {
  c.beginPath();
  for (let k = 0; k < 10; k++) {
    const r = k % 2 ? 4 : 9;
    const a = (k * Math.PI) / 5 - Math.PI / 2;
    c.lineTo(x + r * Math.cos(a), y + r * Math.sin(a));
  }
  c.closePath();
  c.lineWidth = 3;
  c.lineJoin = 'round';
  c.strokeStyle = INK;
  c.stroke();
  c.fillStyle = '#f0b92c';
  c.fill();
}

function drawCityLabel(c: Ctx, city: City, pop: string, x: number, y: number, scale: number, named: boolean, color: string, waiting: boolean, restless: boolean, spied: boolean): void {
  c.save();
  c.translate(x, y);
  c.scale(scale, scale);
  c.font = '700 13px -apple-system, system-ui, sans-serif';
  c.textBaseline = 'middle';
  const name = named ? city.name : '';
  const popW = Math.max(19, c.measureText(pop).width + 10);
  const w = popW + (name ? c.measureText(name).width + 13 : 0);
  c.beginPath();
  c.roundRect(-w / 2, -9.5, w, 19, 5);
  c.fillStyle = color;
  c.fill();
  c.beginPath();
  c.roundRect(-w / 2, -9.5, popW, 19, 5);
  c.fillStyle = waiting ? SIGNAL : '#fff';
  c.fill();
  c.beginPath();
  c.roundRect(-w / 2, -9.5, w, 19, 5);
  c.strokeStyle = '#fff';
  c.lineWidth = 1.5;
  c.stroke();
  c.textAlign = 'center';
  c.fillStyle = waiting ? '#fff' : INK;
  c.fillText(pop, -w / 2 + popW / 2, 0.8);
  c.textAlign = 'left';
  c.fillStyle = '#fff';
  c.fillText(name, -w / 2 + popW + 6, 0.8);
  if (spied) {
    // Eigener Spion in der Stadt: Auge links neben dem Schild.
    c.beginPath();
    c.arc(-w / 2 - 10, -9, 8.5, 0, 2 * Math.PI);
    c.fillStyle = INK;
    c.fill();
    c.strokeStyle = '#fff';
    c.stroke();
    c.beginPath();
    c.ellipse(-w / 2 - 10, -9, 5.5, 3.4, 0, 0, 2 * Math.PI);
    c.fillStyle = '#fff';
    c.fill();
    c.beginPath();
    c.arc(-w / 2 - 10, -9, 1.9, 0, 2 * Math.PI);
    c.fillStyle = INK;
    c.fill();
  }
  if (restless) {
    // Unruhe: Ausrufezeichen an der Ecke des Schilds.
    c.beginPath();
    c.arc(w / 2 + 2, -9, 8, 0, 2 * Math.PI);
    c.fillStyle = '#ffd54a';
    c.fill();
    c.strokeStyle = INK;
    c.stroke();
    c.textAlign = 'center';
    c.fillStyle = INK;
    c.fillText('!', w / 2 + 2, -8.4);
  }
  drawHealth(c, city.hp / maxCityHp(city), 12, Math.max(40, w - 8));
  c.restore();
}

/** Stadtansicht: Umland tritt zurück, bearbeitete Felder tragen eine Scheibe mit ihren Erträgen. */
function drawCityFields(c: Ctx, scene: Scene, known: number[], at: Place): void {
  const { city, workable, worked } = scene.city!;
  const inside = new Set([city.pos, ...workable]);
  c.beginPath();
  for (const i of known) if (!inside.has(i)) hexPath(c, at(i).x, at(i).y, HEX + 0.5);
  c.fillStyle = 'rgba(34,51,59,.42)';
  c.fill();
  for (const i of workable) {
    const { x, y } = at(i);
    if (worked.has(i)) {
      const locked = city.locked.includes(i);
      c.beginPath();
      c.arc(x, y, 20, 0, 2 * Math.PI);
      c.fillStyle = 'rgba(255,255,255,.95)';
      c.fill();
      c.strokeStyle = locked ? SIGNAL : INK;
      c.lineWidth = locked ? 4 : 2;
      c.stroke();
    } else {
      c.beginPath();
      c.arc(x, y, 17, 0, 2 * Math.PI);
      c.fillStyle = 'rgba(255,255,255,.58)';
      c.fill();
    }
    const yields = yieldsAt(scene.state, city, i);
    const rows = (['food', 'production', 'gold'] as const).filter((k) => yields[k] > 0);
    rows.forEach((kind, r) => {
      const n = yields[kind];
      for (let k = 0; k < n; k++) {
        yieldPip(c, kind, x + (k - (n - 1) / 2) * 8.5, y + (r - (rows.length - 1) / 2) * 10, 3.8);
      }
    });
  }
}

/** Fahne am empfohlenen Stadtplatz. */
function drawSite(c: Ctx, x: number, y: number, scale: number): void {
  c.beginPath();
  hexPath(c, x, y, HEX - 4);
  c.setLineDash([7, 5]);
  c.strokeStyle = '#fff';
  c.lineWidth = 6;
  c.stroke();
  c.strokeStyle = '#17692b';
  c.lineWidth = 3.2;
  c.stroke();
  c.setLineDash([]);
  c.save();
  c.translate(x, y);
  c.scale(scale, scale);
  for (const [color, extra] of [['#fff', 3], ['#17692b', 0]] as const) {
    c.strokeStyle = c.fillStyle = color;
    c.lineWidth = 2.6 + extra;
    poly(c, [-5, 12, -5, -13]);
    c.stroke();
    poly(c, [-5, -13, 10, -8, -5, -3], true);
    c.lineWidth = 1 + extra;
    c.fill();
    c.stroke();
  }
  c.restore();
}

function drawReach(c: Ctx, scene: Scene, at: Place): void {
  const { state, selected, reachable } = scene;
  const inside = (i: number) => reachable!.has(i) || i === selected!.pos;
  c.beginPath();
  for (const i of [...reachable!, selected!.pos]) {
    edges(c, at(i).x, at(i).y, HEX, (d) => !inside(neighbor(state.map, i, d)));
  }
  c.strokeStyle = 'rgba(255,255,255,.9)';
  c.lineWidth = 6;
  c.stroke();
  c.strokeStyle = SIGNAL;
  c.lineWidth = 2.6;
  c.stroke();
}

/** Pfeil vom Schiff auf das Feld, auf dem die Truppen an Land gehen. */
function drawLanding(c: Ctx, from: { x: number; y: number }, to: { x: number; y: number }, scale: number): void {
  c.save();
  // Die Spitze liegt kurz hinter dem Ufer, damit Schiff und Einheiten an Land zu erkennen bleiben.
  c.translate(from.x + (to.x - from.x) * 0.72, from.y + (to.y - from.y) * 0.72);
  c.rotate(Math.atan2(to.y - from.y, to.x - from.x));
  const back = Math.hypot(to.x - from.x, to.y - from.y) * 0.34;
  for (const [color, extra] of [['#fff', 5], [SIGNAL, 0]] as const) {
    c.beginPath();
    c.moveTo(-back, 0);
    c.lineTo(0, 0);
    c.moveTo(-9 * scale, -9 * scale);
    c.lineTo(0, 0);
    c.lineTo(-9 * scale, 9 * scale);
    c.strokeStyle = color;
    c.lineWidth = (4 + extra) * scale;
    c.stroke();
  }
  c.restore();
}

function drawPath(c: Ctx, scene: Scene, at: Place, scale: number): void {
  const path = scene.path!;
  const from = at(scene.selected!.pos);
  c.beginPath();
  c.moveTo(from.x, from.y);
  let before = from;
  const spots = path.map((s) => (before = at(s.tile, before.x)));
  for (const p of spots) c.lineTo(p.x, p.y);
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
    const { x, y } = spots[k]!;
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

/** Umriss einer Spielfigur, je Volk eine eigene Form. */
function tokenPath(c: Ctx, civ: CivId, grow = 0): void {
  const r = 18 + grow;
  c.beginPath();
  const shape = CIVS[civ].token;
  if (shape === 'circle') c.arc(0, 0, r, 0, 2 * Math.PI);
  else if (shape === 'square') c.roundRect(-r * 0.92, -r * 0.92, r * 1.84, r * 1.84, 4);
  else if (shape === 'diamond') poly(c, [0, -r * 1.25, r * 1.25, 0, 0, r * 1.25, -r * 1.25, 0], true);
  else poly(c, [-r * 0.6, -r, r * 0.6, -r, r * 1.2, 0, r * 0.6, r, -r * 0.6, r, -r * 1.2, 0], true);
}

interface UnitLook {
  civ: CivId;
  own: boolean;
  hostile: boolean;
  selected: boolean;
  /** Landeinheit auf dem Wasser, sie bekommt ein Boot. */
  afloat: boolean;
  /** Weitere Einheiten: „×3“ für drei gleicher Art auf dem Feld, „+2“ für zwei an Bord. */
  badge: string;
}

interface Figure {
  unit: Unit;
  badge: string;
  aboard: boolean;
}

/** Was von den Einheiten eines Feldes zu sehen ist: je Art eine Figur. Ein Schiff steht für seine Ladung mit. */
function figuresOn(state: GameState, player: number, units: Unit[], selected: number | undefined): Figure[] {
  const ship = units.find((u) => isShip(u.type) && isWater(state.map.tiles[u.pos]!));
  if (ship) {
    const chosen = units.find((u) => u !== ship && u.id === selected);
    const figure = { unit: ship, badge: units.length > 1 ? `+${units.length - 1}` : '', aboard: false };
    return chosen ? [figure, { unit: chosen, badge: '', aboard: true }] : [figure];
  }
  return (['fighter', 'ship', 'civil'] as const).flatMap((slot) => {
    const group = units.filter((u) => slotOf(u.type) === slot);
    // Wer auf Befehle wartet, steht vorn, sonst der beste Verteidiger.
    const unit = group.find((u) => u.id === selected) ?? group.find((u) => u.owner === player && needsOrders(u)) ?? defenderOf(state, group);
    return unit ? [{ unit, badge: group.length > 1 ? `×${group.length}` : '', aboard: false }] : [];
  });
}

function drawUnit(c: Ctx, u: Unit, x: number, y: number, scale: number, { civ, own, hostile, selected, afloat, badge: count }: UnitLook): void {
  c.save();
  c.translate(x, y - 2);
  c.scale(scale, scale);
  if (selected) {
    c.beginPath();
    c.arc(0, 0, civ === 'rome' ? 23 : 26, 0, 2 * Math.PI);
    c.fillStyle = 'rgba(255,255,255,.95)';
    c.fill();
    c.strokeStyle = SIGNAL;
    c.lineWidth = 2.5;
    c.stroke();
  }
  if (afloat) {
    poly(c, [-28, 7, 28, 7, 19, 24, -19, 24], true);
    c.fillStyle = '#7a4a22';
    c.fill();
    c.strokeStyle = '#fff';
    c.lineWidth = 2.4;
    c.stroke();
  }
  // Feinde tragen einen roten Rand.
  if (hostile) {
    tokenPath(c, civ, 3);
    c.fillStyle = SIGNAL;
    c.fill();
  }
  tokenPath(c, civ);
  c.fillStyle = !own || u.moves > 0 ? CIVS[civ].color : '#75899b';
  c.fill();
  c.strokeStyle = '#fff';
  c.lineWidth = 2.4;
  c.stroke();
  unitGlyph(c, u.type);
  drawHealth(c, u.hp / 100, 16, 30);
  if (count) {
    c.beginPath();
    c.roundRect(-29, -24, 25, 17, 8.5);
    c.fillStyle = '#fff';
    c.fill();
    c.strokeStyle = INK;
    c.lineWidth = 1.8;
    c.stroke();
    c.font = '800 13px -apple-system, system-ui, sans-serif';
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.fillStyle = INK;
    c.fillText(count, -16.5, -15);
    c.strokeStyle = '#fff';
  }
  if (!own) {
    c.restore();
    return;
  }
  // Kleines Zeichen für den laufenden Auftrag: Restrunden, Automatik, Marsch oder Ruhe.
  const badge = openPromotions(u) > 0 ? '★' : u.work ? String(u.work.left) : u.auto ? 'A' : u.goto !== null ? '›' : u.resting ? 'z' : u.type === 'settler' && u.task?.kind === 'station' ? '+' : '';
  if (badge) {
    c.translate(14, -14);
    c.beginPath();
    c.arc(0, 0, 8, 0, 2 * Math.PI);
    c.fillStyle = badge === 'z' ? '#53646c' : SIGNAL;
    c.fill();
    c.lineWidth = 1.5;
    c.stroke();
    c.font = '700 12px -apple-system, system-ui, sans-serif';
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.fillStyle = '#fff';
    c.fillText(badge, 0, 0.5);
  }
  c.restore();
}

/** Feld unter einem Bildschirmpunkt oder -1. */
export function tileAt(state: GameState, cam: Camera, sx: number, sy: number): number {
  const p = cam.toWorld(sx, sy);
  return fromPixel(state.map, p.x, p.y, HEX);
}
