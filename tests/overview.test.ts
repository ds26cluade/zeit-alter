import { expect, test } from 'vitest';
import { fromPixel, ringWidth, toPixel } from '../src/engine/hex';
import { Camera, HEX } from '../src/ui/camera';
import { overviewPoint, worldSize } from '../src/ui/overview';

const map = { width: 40, height: 26, tiles: [] };

test('jedes Feld liegt in der Übersicht, und ein Tipp darauf führt genau dorthin', () => {
  const { width, height } = worldSize(map);
  const scale = 150 / width;
  const [dx, dy] = [(Math.sqrt(3) / 2) * HEX, HEX];
  for (let i = 0; i < 40 * 26; i++) {
    const p = toPixel(map, i, HEX);
    const [x, y] = [(p.x + dx) * scale, (p.y + dy) * scale];
    // Das letzte Feld jeder zweiten Zeile liegt genau auf der Nahtstelle.
    expect(x > 0 && x < 150.001 && y > 0 && y < height * scale).toBe(true);
    const back = overviewPoint(x, y, scale);
    expect(fromPixel(map, back.x, back.y, HEX)).toBe(i);
  }
});

test('was unter der Übersicht liegt, gilt als verdeckt', () => {
  const camera = new Camera(map);
  Object.assign(camera, { width: 844, height: 800, x: 500, y: 300 });
  const p = camera.toWorld(150, 120);
  expect(camera.comfortable(p)).toBe(true);
  camera.cover = { x: 210, y: 140 };
  expect(camera.comfortable(p)).toBe(false);
});

test('seitlich lässt sich die Karte endlos schieben, oben und unten nicht', () => {
  const camera = new Camera(map);
  Object.assign(camera, { width: 390, height: 800 });
  const ring = ringWidth(map, HEX);
  const p = toPixel(map, 13 * 40 + 5, HEX);
  camera.centerOn(p);
  const home = { x: camera.x, y: camera.y };
  for (let k = 0; k < 10; k++) camera.pan(-ring / 10, 0);
  expect(camera.x).toBeCloseTo(home.x, 3);
  expect(camera.y).toBeCloseTo(home.y, 3);
  camera.pan(0, 1e6);
  expect(camera.toWorld(195, 400).y).toBeCloseTo(0, 3);
});

test('über die Nahtstelle nimmt die Kamera den kurzen Weg', () => {
  const camera = new Camera(map);
  Object.assign(camera, { width: 390, height: 800, zoom: 0.8 });
  camera.centerOn(toPixel(map, 13 * 40 + 39, HEX));
  const east = toPixel(map, 13 * 40 + 1, HEX);
  expect(Math.abs(camera.centered(east).x - camera.x)).toBeLessThan(5 * HEX);
  expect(camera.comfortable(east)).toBe(true);
  expect(camera.comfortable(toPixel(map, 13 * 40 + 20, HEX))).toBe(false);
});

test('ganz herausgezoomt ist kein Ort doppelt zu sehen', () => {
  for (const [width, height] of [[320, 568], [390, 844], [844, 390], [2560, 1300]] as const) {
    const camera = new Camera(map);
    Object.assign(camera, { width, height });
    camera.showAll();
    expect(width / camera.zoom).toBeLessThan(ringWidth(map, HEX));
    expect(camera.zoom).toBeLessThanOrEqual(camera.maxZoom);
  }
});

test('springt die Karte zu einer Einheit, liegt sie nie unter der Übersicht', () => {
  const p = toPixel(map, 13 * 40 + 20, HEX);
  for (const [height, bottom] of [[568, 340], [844, 440]] as const) {
    const camera = new Camera(map);
    Object.assign(camera, { width: 320, height, insets: { top: 44, right: 0, bottom, left: 0 }, cover: { x: 180, y: 122 } });
    Object.assign(camera, camera.inView(p));
    const y = p.y - camera.y;
    expect(p.x - camera.x).toBeCloseTo(160, 3);
    expect(y).toBeGreaterThanOrEqual(122 + 46);
    expect(y).toBeLessThanOrEqual(height - bottom - 46);
  }
});
