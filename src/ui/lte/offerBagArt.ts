import type { Container } from 'pixi.js';
import type { HudKit } from '../HudKit';

type Point = readonly [number, number];
type Face = readonly [Point, Point, Point, Point];
interface Bag {
  /** The flat face that carries the label: top-left, top-right, bottom-right, bottom-left, as fractions of the art. */
  face: Face;
  /** Label centre on that face (0–1 across and down) and its width as a share of the face's width. */
  label: { u: number; v: number; width: number };
  /** Colour for single-colour emblems: the bag's darker shade. */
  ink: number;
}

// Figma "Missing gameplay artwork" (415:71338). The faces were measured on its 512-pixel renders.
const bags = {
  // The lower front, below the lid seam, between the two latches.
  case: { face: [[.016, .406], [.791, .611], [.779, .989], [.033, .776]], label: { u: .485, v: .5, width: .36 }, ink: 0x8a3d0a },
  // The front flap, above the clasp.
  pouch: { face: [[.17, .069], [.908, .038], [.898, .487], [.18, .542]], label: { u: .44, v: .47, width: .38 }, ink: 0x1f5fa8 },
  // The front face, below the tape.
  carton: { face: [[.009, .221], [.572, .41], [.572, 1], [.019, .785]], label: { u: .52, v: .69, width: .44 }, ink: 0x5b2f9e },
} as const satisfies Record<string, Bag>;
export type OfferBag = keyof typeof bags;

// White glyphs. Every other emblem is full-colour art.
const glyphEmblems = new Set(['clock', 'event-stage']);
const labelColor = 0xfff3e3, emblemShare = .64;

/** Bus and subway offers come in the case, ambulance and ferry offers in the pouch, everything else in the carton. */
export function offerBag(stationType?: string): OfferBag {
  return stationType === 'bus' || stationType === 'subway' ? 'case'
    : stationType === 'ambulance' || stationType === 'ferry' ? 'pouch' : 'carton';
}

/** Maps the unit square onto a four-sided face, keeping its perspective. */
function projector([[x0, y0], [x1, y1], [x2, y2], [x3, y3]]: Face) {
  const dx1 = x1 - x2, dx2 = x3 - x2, dx3 = x0 - x1 + x2 - x3;
  const dy1 = y1 - y2, dy2 = y3 - y2, dy3 = y0 - y1 + y2 - y3;
  const det = dx1 * dy2 - dx2 * dy1;
  const g = (dx3 * dy2 - dx2 * dy3) / det, h = (dx1 * dy3 - dx3 * dy1) / det;
  const a = x1 - x0 + g * x1, b = x3 - x0 + h * x3, d = y1 - y0 + g * y1, e = y3 - y0 + h * y3;
  return (u: number, v: number): Point => {
    const w = g * u + h * v + 1;
    return [(a * u + b * v + x0) / w, (d * u + e * v + y0) / w];
  };
}

const distance = (a: Point, b: Point) => Math.hypot(b[0] - a[0], b[1] - a[1]);

/**
 * The offer bag centred at (x, y) with `extent` as its longest side. `emblem` is printed on a cream label
 * that lies flat on the bag's front, so both follow the face's perspective.
 */
export function drawOfferBag(kit: HudKit, parent: Container, bag: OfferBag, emblem: string, x: number, y: number, extent: number) {
  const art = kit.icon(parent, 'offer-' + bag, x, y, extent, 0xffffff);
  const { face, label, ink } = bags[bag];
  const left = x - art.width / 2, top = y - art.height / 2;
  const [p0, p1, p2, p3] = face.map(([u, v]): Point => [left + u * art.width, top + v * art.height]);
  const at = projector([p0, p1, p2, p3]);
  // The face's own proportions, so the label stays square and the emblem keeps its shape.
  const across = (distance(p0, p1) + distance(p3, p2)) / 2, down = (distance(p0, p3) + distance(p1, p2)) / 2;
  const quad = (width: number, height: number) => {
    const du = width / across / 2, dv = height / down / 2;
    const [a, b, c, d] = [at(label.u - du, label.v - dv), at(label.u + du, label.v - dv), at(label.u + du, label.v + dv), at(label.u - du, label.v + dv)];
    return [a[0], a[1], b[0], b[1], c[0], c[1], d[0], d[1]] as const;
  };
  const side = label.width * across, room = side * emblemShare, aspect = kit.aspect(emblem);
  kit.decal(parent, 'decal-label', quad(side, side), labelColor).alpha = .96;
  kit.decal(parent, emblem, quad(room * Math.min(1, aspect), room * Math.min(1, 1 / aspect)), glyphEmblems.has(emblem) ? ink : 0xffffff);
  return art;
}
