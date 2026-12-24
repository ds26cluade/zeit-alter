import type { UnitTypeId } from '../data/units';

type Ctx = CanvasRenderingContext2D;

export function poly(c: Ctx, points: readonly number[], close = false): void {
  c.beginPath();
  for (let k = 0; k < points.length; k += 2) c.lineTo(points[k]!, points[k + 1]!);
  if (close) c.closePath();
}

function lines(c: Ctx, width: number, ...paths: number[][]): void {
  c.lineWidth = width;
  for (const p of paths) {
    poly(c, p);
    c.stroke();
  }
}

function sword(c: Ctx, angle: number, s = 1): void {
  c.save();
  c.rotate(angle);
  c.scale(s, s);
  poly(c, [0, -12, 2.6, -8, 2.6, 4, -2.6, 4, -2.6, -8]);
  c.fill();
  lines(c, 2.6, [-6, 5, 6, 5], [0, 5, 0, 11]);
  c.restore();
}

/** Gewehr mit Lauf nach rechts, um seine Mitte gedreht. */
function rifle(c: Ctx, angle: number, width: number): void {
  c.save();
  c.rotate(angle);
  lines(c, width, [-6, 0, 13, 0]);
  poly(c, [-13, -1, -4, -1.6, -4, 1.8, -12, 5], true);
  c.fill();
  c.restore();
}

function wheel(c: Ctx, x: number, y: number, r: number): void {
  c.lineWidth = 2;
  c.beginPath();
  c.arc(x, y, r, 0, 2 * Math.PI);
  c.stroke();
  lines(c, 1.4, [x - r, y, x + r, y], [x, y - r, x, y + r]);
}

function horseshoe(c: Ctx, y: number, r: number): void {
  c.beginPath();
  c.arc(0, y, r, 0.72 * Math.PI, 2.28 * Math.PI);
  c.lineWidth = 4;
  c.stroke();
}

/** Zeichen der Einheiten, gezeichnet in einem Feld von −12 bis 12. */
const GLYPHS: Record<UnitTypeId, (c: Ctx) => void> = {
  settler: (c) => {
    // Zelt mit Fahne
    poly(c, [0, -5, 11, 10, 3, 10, 0, 4, -3, 10, -11, 10], true);
    c.fill();
    lines(c, 1.8, [0, -4, 0, -12]);
    poly(c, [0, -12, 7, -9.5, 0, -7], true);
    c.fill();
  },
  worker: (c) => {
    // Hammer
    c.save();
    c.rotate(Math.PI / 4);
    c.fillRect(-7, -11, 14, 7);
    lines(c, 3.2, [0, -4, 0, 11]);
    c.restore();
  },
  pioneer: (c) => {
    // Spaten mit Quergriff
    c.save();
    c.rotate(Math.PI / 5);
    lines(c, 2.6, [-3.6, -12, 3.6, -12], [0, -12, 0, 1]);
    poly(c, [-5, 0, 5, 0, 5, 6, 0, 13, -5, 6], true);
    c.fill();
    c.restore();
  },
  scout: (c) => {
    // Kompassnadel
    c.save();
    c.rotate(Math.PI / 5);
    poly(c, [0, -11, 4, 0, -4, 0], true);
    c.fill();
    poly(c, [0, 11, 4, 0, -4, 0], true);
    c.lineWidth = 1.6;
    c.stroke();
    c.restore();
  },
  warrior: (c) => sword(c, Math.PI / 4),
  archer: (c) => {
    c.beginPath();
    c.arc(-5, 0, 11, -0.38 * Math.PI, 0.38 * Math.PI);
    c.lineWidth = 2.4;
    c.stroke();
    lines(c, 1.3, [-1, -10, -5, 0, -1, 10]);
    lines(c, 2, [-9, 0, 11, 0], [7, -4, 11, 0, 7, 4]);
  },
  spearman: (c) => {
    lines(c, 2.2, [5, -5, 5, 11]);
    poly(c, [5, -13, 8.5, -5, 1.5, -5], true);
    c.fill();
    c.beginPath();
    c.arc(-4, 2, 5.5, 0, 2 * Math.PI);
    c.fill();
  },
  horseman: (c) => horseshoe(c, -1, 7.5),
  swordsman: (c) => {
    sword(c, Math.PI / 4, 0.95);
    sword(c, -Math.PI / 4, 0.95);
  },
  catapult: (c) => {
    lines(c, 2.6, [-10, 6, 10, 6], [-6, 5, 7, -9], [0, 5, 4, -2]);
    c.beginPath();
    c.arc(8, -9, 3, 0, 2 * Math.PI);
    c.moveTo(-3, 9);
    c.arc(-6, 9, 3, 0, 2 * Math.PI);
    c.moveTo(9, 9);
    c.arc(6, 9, 3, 0, 2 * Math.PI);
    c.fill();
  },
  crossbow: (c) => {
    c.beginPath();
    c.arc(0, 3, 11, 1.18 * Math.PI, 1.82 * Math.PI);
    c.lineWidth = 2.6;
    c.stroke();
    lines(c, 1.3, [-9, -3, 0, 4, 9, -3]);
    lines(c, 2.8, [0, -11, 0, 11]);
  },
  knight: (c) => {
    // Springer aus dem Schachspiel
    poly(c, [-7, 11, 8, 11, 7, 1, 3, -8, -1, -11, -2, -8, -9, -1, -7, 2, -1, 0, -5, 5], true);
    c.fill();
  },
  galley: (c) => {
    // Flacher Rumpf mit Rammsporn, Segel und Riemen
    poly(c, [-10, 2, 12, 2, 8, 7, -7, 7], true);
    c.fill();
    c.fillRect(-5, -9, 10, 8);
    lines(c, 1.8, [0, -11, 0, 2], [-5, 8, -7, 12], [0, 8, -2, 12], [5, 8, 3, 12]);
  },
  cog: (c) => {
    // Hoher Rumpf mit Aufbauten und bauchigem Segel
    poly(c, [-11, 0, -6, 0, -5, 4, 5, 4, 6, 0, 11, 0, 7, 11, -7, 11], true);
    c.fill();
    c.beginPath();
    c.moveTo(-7, -10);
    c.lineTo(7, -10);
    c.quadraticCurveTo(11, -5, 7, 0);
    c.lineTo(-7, 0);
    c.quadraticCurveTo(-3, -5, -7, -10);
    c.fill();
    lines(c, 1.8, [0, -13, 0, 4]);
  },
  musketeer: (c) => {
    // Lange Muskete mit Kolben und Ladestock
    rifle(c, -Math.PI / 4, 2.4);
    lines(c, 1.6, [-8, 1, 5, -12]);
  },
  dragoon: (c) => {
    // Hufeisen mit schräg darüberliegendem Gewehr
    horseshoe(c, -2, 8);
    rifle(c, -Math.PI / 4, 3);
  },
  cannon: (c) => {
    // Rohr auf Rad
    poly(c, [-10, -1, 9, -10, 12, -5, -7, 5], true);
    c.fill();
    wheel(c, -2, 5, 6);
  },
  frigate: (c) => {
    // Zwei Masten mit geblähten Segeln und Bugspriet
    poly(c, [-11, 4, 10, 4, 7, 10, -8, 10], true);
    c.fill();
    lines(c, 1.6, [-5, -13, -5, 4], [4, -13, 4, 4], [9, 4, 14, 0]);
    for (const x of [-7, 2]) {
      c.beginPath();
      c.moveTo(x, -11);
      c.quadraticCurveTo(x + 11, -5, x, 1.5);
      c.quadraticCurveTo(x + 3, -5, x, -11);
      c.fill();
    }
  },
  rifleman: (c) => {
    // Gekreuzte Gewehre
    rifle(c, -Math.PI / 4, 2.4);
    c.save();
    c.scale(-1, 1);
    rifle(c, -Math.PI / 4, 2.4);
    c.restore();
  },
  artillery: (c) => {
    // Langes, steiles Rohr mit Schild
    lines(c, 4, [-5, 5, 9, -11]);
    lines(c, 2.4, [-6, -7, 3, 3], [-3, 6, -12, 11]);
    wheel(c, 0, 6, 5.5);
  },
  ironclad: (c) => {
    // Flacher Rumpf mit Turm und rauchendem Schornstein
    poly(c, [-13, 4, 13, 4, 9, 10, -10, 10], true);
    c.fill();
    c.fillRect(-7, -2, 7, 5);
    lines(c, 2.4, [-7, 0, -13, 0]);
    c.fillRect(3, -7, 4, 10);
    c.beginPath();
    c.arc(3, -10, 2.4, 0, 2 * Math.PI);
    c.arc(-1, -12, 1.7, 0, 2 * Math.PI);
    c.fill();
  },
  infantry: (c) => {
    // Helm über gekreuztem Gewehr
    c.beginPath();
    c.arc(0, -3, 7.5, Math.PI, 0);
    c.lineTo(10, 0);
    c.lineTo(-10, 0);
    c.closePath();
    c.fill();
    rifle(c, -0.22, 2.4);
    c.translate(0, 6);
    rifle(c, -0.22, 2.4);
    c.translate(0, -6);
  },
  tank: (c) => tracks(c, () => {
    c.fillRect(-5, -6, 9, 6);
    lines(c, 2.4, [3, -4, 13, -4]);
  }),
  howitzer: (c) => {
    // Steiles Rohr auf Kreuzlafette
    lines(c, 4.4, [-3, 4, 6, -12]);
    lines(c, 2.4, [-11, 10, -1, 3, 10, 10], [-8, -2, 2, 5]);
  },
  destroyer: (c) => {
    // Schlanker Rumpf mit Mast und zwei Geschützen
    poly(c, [-13, 4, 14, 3, 9, 9, -11, 9], true);
    c.fill();
    c.fillRect(-4, -3, 7, 7);
    lines(c, 1.8, [0, -12, 0, -2], [-4, -9, 4, -9], [6, 1, 12, -3], [-7, 1, -12, -3]);
  },
  mechanized: (c) => {
    // Radpanzer
    poly(c, [-12, 3, -9, -5, 6, -5, 12, 1, 12, 5, -12, 5], true);
    c.fill();
    lines(c, 2.2, [-2, -8, 9, -8], [-2, -8, -2, -4]);
    for (const x of [-7, 0, 7]) {
      c.beginPath();
      c.arc(x, 8, 2.9, 0, 2 * Math.PI);
      c.fill();
    }
  },
  heavytank: (c) => tracks(c, () => {
    poly(c, [-8, 0, -6, -7, 5, -7, 8, 0], true);
    c.fill();
    lines(c, 3.2, [4, -5, 14, -7]);
    lines(c, 1.6, [-4, -7, -4, -13]);
  }),
  rockets: (c) => {
    // Drei startende Raketen auf einer Rampe
    lines(c, 2.4, [-11, 10, 10, 10], [-8, 10, 6, -2]);
    c.save();
    c.rotate(Math.PI / 4);
    for (const x of [-6, 0, 6]) {
      poly(c, [x, -13, x + 2.2, -8, x + 2.2, 2, x - 2.2, 2, x - 2.2, -8], true);
      c.fill();
    }
    c.restore();
  },
  cruiser: (c) => {
    // Kantiger Rumpf mit Radarmast und aufsteigendem Flugkörper
    poly(c, [-13, 3, 14, 3, 9, 10, -11, 10], true);
    c.fill();
    poly(c, [-8, 3, -6, -5, 1, -5, 3, 3], true);
    c.fill();
    lines(c, 1.8, [-3, -12, -3, -4], [-6, -10, 0, -10]);
    poly(c, [8, -13, 10.4, -8, 10.4, 0, 5.6, 0, 5.6, -8], true);
    c.fill();
  },
  fighterplane: (c) => {
    // Propellerflugzeug von oben
    poly(c, [-1.8, -9, 1.8, -9, 2.2, 0, 1.2, 10, -1.2, 10, -2.2, 0], true);
    c.fill();
    poly(c, [-12, -3, 12, -3, 11, 1, -11, 1], true);
    c.fill();
    poly(c, [-5, 7, 5, 7, 4, 10, -4, 10], true);
    c.fill();
    lines(c, 1.8, [-5, -11, 5, -11]);
  },
  bomber: (c) => {
    // Breite Flügel mit vier Motoren
    poly(c, [0, -12, 2.6, -8, 2.2, 10, -2.2, 10, -2.6, -8], true);
    c.fill();
    poly(c, [-13, -2, 0, -5, 13, -2, 13, 1, -13, 1], true);
    c.fill();
    poly(c, [-6, 8, 6, 8, 5, 11, -5, 11], true);
    c.fill();
    lines(c, 2.4, [-9, -7, -9, 0], [-5.4, -8, -5.4, 0], [5.4, -8, 5.4, 0], [9, -7, 9, 0]);
  },
  jetfighter: (c) => {
    // Pfeilflügel
    poly(c, [0, -13, 2.4, -5, 2.4, 9, -2.4, 9, -2.4, -5], true);
    c.fill();
    poly(c, [0, -5, 11, 5, 11, 8, 0, 4, -11, 8, -11, 5], true);
    c.fill();
    poly(c, [0, 5, 6, 10, 6, 12, 0, 10, -6, 12, -6, 10], true);
    c.fill();
  },
  jetbomber: (c) => {
    // Nurflügler
    poly(c, [0, -9, 13, 4, 10, 7, 6, 4, 3, 8, 0, 5, -3, 8, -6, 4, -10, 7, -13, 4], true);
    c.fill();
  },
};

/** Kettenfahrwerk mit Aufbau. */
function tracks(c: Ctx, top: () => void): void {
  poly(c, [-12, 1, 12, 1, 9, 9, -9, 9], true);
  c.fill();
  lines(c, 2.2, [-12, 5, -8, 10.5, 8, 10.5, 12, 5]);
  top();
}

export function unitGlyph(c: Ctx, type: UnitTypeId): void {
  c.strokeStyle = c.fillStyle = '#fff';
  c.lineCap = 'round';
  c.lineJoin = 'round';
  GLYPHS[type](c);
}

export const YIELD_COLORS = { food: '#2f7d32', production: '#9a4d12', gold: '#d79a00' } as const;

/** Ertragszeichen: Nahrung rund, Produktion eckig, Gold als Raute, damit nicht nur die Farbe zählt. */
export function yieldPip(c: Ctx, kind: keyof typeof YIELD_COLORS, x: number, y: number, r: number): void {
  c.beginPath();
  if (kind === 'food') c.arc(x, y, r, 0, 2 * Math.PI);
  else if (kind === 'production') c.rect(x - r * 0.9, y - r * 0.9, r * 1.8, r * 1.8);
  else {
    c.moveTo(x, y - r * 1.25);
    c.lineTo(x + r * 1.25, y);
    c.lineTo(x, y + r * 1.25);
    c.lineTo(x - r * 1.25, y);
    c.closePath();
  }
  c.fillStyle = YIELD_COLORS[kind];
  c.fill();
  c.strokeStyle = '#fff';
  c.lineWidth = 1;
  c.stroke();
}
