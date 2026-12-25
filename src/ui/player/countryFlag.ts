import { type Container, Graphics } from 'pixi.js';
import type { HudKit } from '../HudKit';
import { validProfileFlag } from '../../shared/countries';

export function countryFlag(kit: HudKit, parent: Container, code: string | undefined, x: number, y: number, width: number) {
  if (validProfileFlag(code)) {
    return kit.icon(parent, 'flag-' + code.toLowerCase(), x, y, width, 0xffffff);
  }
  const neutral = parent.addChild(new Graphics());
  neutral.position.set(x, y);
  neutral.scale.set(width / 22);
  neutral.roundRect(-8, -8, 2, 18, 1).fill(0x756658)
    .poly([-6,-8, 8,-8, 5,-3, 8,2, -6,2]).fill(0xa99a8c);
  return neutral;
}
