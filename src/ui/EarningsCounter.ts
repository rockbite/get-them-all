import type { GameLabel } from './GameLabel';
import { Container } from 'pixi.js';
import { HudKit, ink } from './HudKit';

const travel = 15;
const rollSeconds = .56;
const stagger = .055;
const startDelay = .12;

/** The ring icon's size, the empty margin around it, the amount's size and weight, and the space before the amount. */
export interface EarningsStyle { icon: number; pad?: number; size: number; weight: boolean | 'black'; gap: number }

/** The final formatted payout fixes every column's x before the first frame. */
export class EarningsCounter {
  readonly ring;
  /** The ring and amount, laid out from x 0; the caller may move it. */
  readonly row;
  readonly width: number;
  private readonly columns: { frames: (GameLabel | undefined)[]; delay: number }[] = [];
  private settled = false;

  constructor(parent: Container, kit: HudKit, total: string, y: number, animate: boolean,
    { icon, pad = 0, size, weight, gap }: EarningsStyle = { icon: 34, size: 43, weight: true, gap: 8 }) {
    const row = this.row = parent.addChild(new Container());
    this.ring = kit.icon(row, 'ring', 0, 0, icon);
    this.ring.anchor.set(0, .5);
    this.ring.x = pad;
    const plus = kit.label(row, '+', this.ring.width + pad * 2 + gap, 0, size, ink, weight);
    const digits = row.addChild(new Container());
    digits.x = plus.x + plus.width;
    let x = 0;
    let digitIndex = 0;
    for (const glyph of total) {
      const numeric = glyph >= '0' && glyph <= '9';
      const target = numeric ? Number(glyph) : 0;
      const frames: (GameLabel | undefined)[] = [];
      if (animate && numeric) {
        // Later places enter from an empty slot so the opening value reads as a single zero.
        if (digitIndex > 0) frames.push(undefined);
        const turns = Math.min(3, target);
        for (let i = 0; i < turns; i++) {
          const digit = String(Math.round(target * i / turns));
          frames.push(kit.label(digits, digit, x, 0, size, ink, weight));
        }
      }
      const final = kit.label(digits, glyph, x, 0, size, ink, weight);
      frames.push(final);
      x += final.width;
      this.columns.push({ frames, delay: startDelay + digitIndex * stagger });
      if (numeric) digitIndex++;
    }
    this.width = digits.x + x;
    row.position.set(-this.width / 2, y);
    if (animate) this.update(0);
    else this.settled = true;
  }

  update(age: number) {
    if (this.settled) return;
    this.settled = true;
    for (const { frames, delay } of this.columns) {
      const t = Math.max(0, Math.min(1, (age - delay) / rollSeconds));
      const position = (frames.length - 1) * (1 - (1 - t) ** 2);
      for (let i = 0; i < frames.length; i++) {
        const glyph = frames[i];
        if (!glyph) continue;
        const offset = i - position;
        glyph.visible = Math.abs(offset) < 1;
        if (!glyph.visible) continue;
        glyph.y = offset * travel;
        glyph.alpha = (1 - Math.abs(offset)) ** 2;
        // Let the decimal point and unit appear alongside their digits.
        if (frames.length === 1 && delay > startDelay) glyph.alpha *= Math.min(1, t * 4);
      }
      if (t < 1) this.settled = false;
    }
  }
}
