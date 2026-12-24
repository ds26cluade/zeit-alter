import { CIVS } from '../data/civs';
import { colOf, ringWidth, rowOf, toPixel } from '../engine/hex';
import { atWar } from '../engine/state';
import type { GameState } from '../engine/state';
import { HEX } from './camera';
import type { Camera } from './camera';
import { DEEP, FILL } from './renderer';
import type { Scene } from './renderer';

const HALF = (Math.sqrt(3) / 2) * HEX;
const INK = '#22333b';
const SIGNAL = '#d1232a';

/** Kartengröße in Kartenkoordinaten: eine Runde um die Welt, oben und unten einschließlich der halben Felder. */
export function worldSize(map: GameState['map']): { width: number; height: number } {
  return { width: ringWidth(map, HEX), height: (1.5 * (map.height - 1) + 2) * HEX };
}

/** Kartenpunkt unter einem Punkt der Übersicht, `scale` ist deren Maßstab. */
export const overviewPoint = (x: number, y: number, scale: number): { x: number; y: number } => ({ x: x / scale - HALF, y: y / scale - HEX });

/** Kleine Weltkarte mit dem aktuellen Ausschnitt. Sie zeigt nur, was der Spieler auch auf der großen Karte sieht. */
export class Overview {
  private base = document.createElement('canvas');
  private drawn: Scene | null = null;
  private ctx: CanvasRenderingContext2D;

  constructor(private canvas: HTMLCanvasElement, private camera: Camera, on: { grab: () => void; change: () => void }) {
    this.ctx = canvas.getContext('2d')!;
    const jump = (e: PointerEvent) => {
      const r = canvas.getBoundingClientRect();
      camera.centerOn(overviewPoint(e.clientX - r.left - canvas.clientLeft, e.clientY - r.top - canvas.clientTop, this.scale));
      on.change();
    };
    let active: number | null = null;
    canvas.addEventListener('pointerdown', (e) => {
      if (e.button !== 0 || active !== null) return;
      active = e.pointerId;
      canvas.setPointerCapture(e.pointerId);
      on.grab();
      jump(e);
    });
    canvas.addEventListener('pointermove', (e) => {
      if (e.pointerId === active) jump(e);
    });
    const release = (e: PointerEvent) => {
      if (e.pointerId === active) active = null;
    };
    canvas.addEventListener('pointerup', release);
    canvas.addEventListener('pointercancel', release);
  }

  private get scale(): number {
    return this.canvas.clientWidth / this.world.width;
  }

  private world = { width: 1, height: 1 };

  draw(scene: Scene): void {
    const { canvas, ctx, camera } = this;
    const width = canvas.clientWidth;
    if (!width) return;
    this.world = worldSize(scene.state.map);
    const dpr = Math.min(3, window.devicePixelRatio || 1);
    const w = Math.round(width * dpr);
    const h = Math.round((width * this.world.height * dpr) / this.world.width);
    if (canvas.width !== w || canvas.height !== h) {
      for (const c of [canvas, this.base]) [c.width, c.height] = [w, h];
      this.drawn = null;
    }
    const k = w / this.world.width;
    // Das Kartenbild ändert sich nur mit der Lage, beim Schieben wandert allein der Rahmen.
    if (this.drawn !== scene) {
      this.drawn = scene;
      paint(this.base.getContext('2d')!, scene, k);
    }
    ctx.drawImage(this.base, 0, 0);

    const { top, right, bottom, left } = camera.insets;
    const a = camera.toWorld(left, top);
    const b = camera.toWorld(camera.width - right, camera.height - bottom);
    const line = 1.5 * dpr;
    const y0 = Math.max(line / 2, (a.y + HEX) * k);
    const y1 = Math.min(h - line / 2, (b.y + HEX) * k);
    const whole = b.x - a.x > this.world.width - 4 * HALF;
    // Reicht der Ausschnitt über die Nahtstelle, erscheint der Rahmen geteilt an beiden Seiten.
    for (const [color, width] of [['#fff', 2.4 * line], [SIGNAL, line]] as const) {
      ctx.strokeStyle = color;
      ctx.lineWidth = width;
      if (whole) ctx.strokeRect(line / 2, y0, w - line, y1 - y0);
      else for (const turn of [-1, 0, 1]) ctx.strokeRect((a.x + HALF) * k + turn * w, y0, (b.x - a.x) * k, y1 - y0);
    }
  }
}

function paint(c: CanvasRenderingContext2D, scene: Scene, k: number): void {
  const { state, player, visible } = scene;
  const { map } = state;
  const { explored } = state.players[player]!;
  c.fillStyle = '#d3d9da';
  c.fillRect(0, 0, c.canvas.width, c.canvas.height);
  const colors = new Map(state.cities.map((x) => [x.id, CIVS[state.players[x.owner]!.civ].color]));
  const at = (i: number) => {
    const p = toPixel(map, i, HEX);
    return { x: (p.x + HALF) * k, y: (p.y + HEX) * k };
  };
  const w = 2 * HALF * k;
  const h = 1.5 * HEX * k;
  map.tiles.forEach((t, i) => {
    if (!explored[i]) return;
    const { x, y } = at(i);
    // Das letzte Feld jeder zweiten Zeile ragt zur Hälfte über die Nahtstelle.
    const places = rowOf(map, i) & 1 && colOf(map, i) === map.width - 1 ? [x, x - c.canvas.width] : [x];
    const rect = () => places.forEach((px) => c.fillRect(Math.floor(px - w / 2), Math.floor(y - h / 2), Math.ceil(w) + 1, Math.ceil(h) + 1));
    c.fillStyle = t.terrain === 'coast' ? DEEP : t.terrain === 'mountain' ? '#9aa3ab' : FILL[t.terrain];
    rect();
    const color = t.city === undefined ? undefined : colors.get(t.city);
    if (!color) return;
    c.globalAlpha = t.terrain === 'coast' ? 0.35 : 0.7;
    c.fillStyle = color;
    rect();
    c.globalAlpha = 1;
  });

  const dot = (i: number, r: number, fill: string, edge: string) => {
    const { x, y } = at(i);
    c.beginPath();
    c.arc(x, y, r * w, 0, 2 * Math.PI);
    c.fillStyle = fill;
    c.fill();
    c.strokeStyle = edge;
    c.lineWidth = 0.28 * w;
    c.stroke();
  };
  for (const u of state.units) {
    if (u.owner === player) dot(u.pos, 0.42, INK, '#fff');
    else if (visible.has(u.pos) && atWar(state, player, u.owner)) dot(u.pos, 0.5, SIGNAL, '#fff');
  }
  // Eigene Städte sind weiß, fremde tragen die Farbe ihres Volkes.
  for (const city of state.cities) {
    if (!explored[city.pos]) continue;
    const color = colors.get(city.id)!;
    const size = city.buildings.includes('palace') ? 1.05 : 0.75;
    if (city.owner === player) dot(city.pos, size, '#fff', color);
    else dot(city.pos, size, color, '#fff');
  }
}
