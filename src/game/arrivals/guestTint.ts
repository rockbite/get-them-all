import { Color, TSL, Vector4, type Node } from 'three/webgpu';
import { visitorColors } from '#rules/arrivals/Visitors';

// RGB tints the ordinary walker. The fourth component selects the polished finish.
const base = new Color(visitorColors[0]);
const colors = visitorColors.map(hex => {
  const c = new Color(hex);
  return new Vector4(c.r / base.r, c.g / base.g, c.b / base.b, 0);
});
const gold = new Color(0xffc04e);
export const goldWalkerTint = colors.length;
colors.push(new Vector4(gold.r, gold.g, gold.b, 1));
const palette = TSL.uniformArray<'vec4'>(colors, 'vec4');
export function guestTint(index: Node<'float'>) {
  return TSL.varying(palette.element(index.toInt()));
}
