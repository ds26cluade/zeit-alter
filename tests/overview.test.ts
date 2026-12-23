import { expect, test } from 'vitest';
import { fromPixel, toPixel } from '../src/engine/hex';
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
    expect(x > 0 && x < 150 && y > 0 && y < height * scale).toBe(true);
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
