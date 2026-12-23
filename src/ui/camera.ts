import { toPixel } from '../engine/hex';
import type { Grid } from '../engine/hex';

/** Abstand Feldmitte–Ecke in Kartenkoordinaten. Bei Zoom 1 ist ein Feld rund 55 Punkt breit. */
export const HEX = 32;

export interface Insets {
  top: number;
  right: number;
  bottom: number;
  left: number;
}

/** Bildausschnitt: `x`/`y` ist der Kartenpunkt in der linken oberen Bildschirmecke. */
export class Camera {
  x = 0;
  y = 0;
  zoom = 1;
  width = 1;
  height = 1;
  /** Von Leisten verdeckte Ränder. Zentriert wird auf den freien Bereich. */
  insets: Insets = { top: 0, right: 0, bottom: 0, left: 0 };

  /** Von der Übersicht verdeckte Ecke links oben, bis zu diesem Bildschirmpunkt. */
  cover = { x: 0, y: 0 };

  constructor(private grid: Grid) {}

  private get world() {
    const last = toPixel(this.grid, this.grid.width * this.grid.height - 1, HEX);
    return { width: last.x, height: last.y };
  }

  private get free() {
    const { top, right, bottom, left } = this.insets;
    return { x: left, y: top, width: this.width - left - right, height: this.height - top - bottom };
  }

  get minZoom(): number {
    const f = this.free;
    return Math.min(0.5, f.width / (this.world.width + 3 * HEX), f.height / (this.world.height + 3 * HEX));
  }

  readonly maxZoom = 2;

  toWorld(sx: number, sy: number) {
    return { x: this.x + sx / this.zoom, y: this.y + sy / this.zoom };
  }

  pan(dx: number, dy: number): void {
    this.x -= dx / this.zoom;
    this.y -= dy / this.zoom;
    this.clamp();
  }

  /** Zoomt so, dass der Kartenpunkt unter (sx, sy) stehen bleibt. */
  zoomAt(sx: number, sy: number, zoom: number): void {
    const p = this.toWorld(sx, sy);
    this.zoom = Math.min(this.maxZoom, Math.max(this.minZoom, zoom));
    this.x = p.x - sx / this.zoom;
    this.y = p.y - sy / this.zoom;
    this.clamp();
  }

  /** Position, bei der der Kartenpunkt mittig im freien Bereich liegt. */
  centered(p: { x: number; y: number }) {
    const f = this.free;
    return { x: p.x - (f.x + f.width / 2) / this.zoom, y: p.y - (f.y + f.height / 2) / this.zoom };
  }

  centerOn(p: { x: number; y: number }): void {
    Object.assign(this, this.centered(p));
    this.clamp();
  }

  showAll(): void {
    this.zoom = this.minZoom;
    this.centerOn({ x: this.world.width / 2, y: this.world.height / 2 });
  }

  /** Liegt der Kartenpunkt bequem im freien Bereich? */
  comfortable(p: { x: number; y: number }): boolean {
    const f = this.free;
    const sx = (p.x - this.x) * this.zoom;
    const sy = (p.y - this.y) * this.zoom;
    if (sx < this.cover.x && sy < this.cover.y) return false;
    const m = Math.min(90, f.width / 4, f.height / 4);
    return sx > f.x + m && sx < f.x + f.width - m && sy > f.y + m && sy < f.y + f.height - m;
  }

  /** Die Mitte des freien Bereichs bleibt immer auf der Karte. */
  clamp(): void {
    const f = this.free;
    const c = this.toWorld(f.x + f.width / 2, f.y + f.height / 2);
    this.x += Math.min(this.world.width, Math.max(0, c.x)) - c.x;
    this.y += Math.min(this.world.height, Math.max(0, c.y)) - c.y;
  }
}
