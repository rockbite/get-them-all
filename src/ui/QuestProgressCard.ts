import { inlineX, rightToLeft } from '../localization/direction';
import type { Container } from 'pixi.js';
import { HudKit, ink } from './HudKit';

import { twoLines, usesCjkBreaks } from './twoLines';
export { twoLines } from './twoLines';

export function questProgressCard(face: Container, kit: HudKit, width: number, height: number, single: boolean,
  objective: string, art: { icon: string; tint: number }, reward: string) {
  kit.panel(face, 'panel', -3, -3, (width + 6) / .75, (height + 6) / .75).scale.set(.75);
  const titleX = single ? 43 : 36;
  const titleY = single ? 20 : 18;
  const icon = kit.icon(face, art.icon, single ? 23 : 19, titleY, single ? 30 : 27, art.tint);
  const cjk = usesCjkBreaks(objective);
  const title = kit.label(face, cjk ? objective : twoLines(objective), titleX, titleY, single ? 13 : 11.5, ink, true);
  if (cjk && title.width > width - titleX - 6) title.text = twoLines(objective);
  // Long station names need the full top row. Move their icon beside the meter.
  const wideTitle = (width - titleX - 6) / title.width < .75;
  if (wideTitle) title.x = 7;
  title.scale.set(Math.min(1, (width - title.x - 6) / title.width));

  if (rightToLeft()) {
    title.x = width - title.x;
    title.anchor.x = 1;
    title.style.align = 'right';
  }

  // A thin gray track with an orange fill and a centred white count, ending under the reward art.
  const railHeight = single ? 11 : 9;
  const rewardSize = single ? 24 : 22;
  const rewardX = width - 2 - rewardSize / 2;
  const rewardStart = rewardX - rewardSize / 2;
  // End the meter under the reward artwork. The finish flag's pole sits on its left.
  const railEnd = rewardX + (reward === 'quest-finish' ? -rewardSize * .23 : 3);
  const railStart = wideTitle ? 28 : 7;
  const railWidth = railEnd - railStart;
  const railY = height - railHeight - 7;
  const railCenter = railY + railHeight / 2;
  if (wideTitle) {
    icon.position.set(15, railCenter);
    icon.scale.set(icon.scale.x * 18 / Math.max(icon.width, icon.height));
  }
  icon.x = inlineX(width, icon.x);
  // Callers size the fill in half units: the bars are drawn at twice their texture scale.
  const rail = kit.panel(face, 'bar-track', inlineX(width, railStart, railWidth), railY, railWidth / 2, railHeight / 2);
  rail.scale.set(2);
  const fill = kit.panel(face, 'bar-orange', inlineX(width, railStart), railY, 1, railHeight / 2);
  fill.scale.set(2);
  if (rightToLeft()) fill.scale.x = -2;
  // Narrower than its two caps, the 9-slice shrinks its corners into a thin line, so any progress shows at least
  // a round dot: the width at which the caps keep the full height.
  const dotWidth = railHeight / 2 * (fill.leftWidth + fill.rightWidth) / (fill.topHeight + fill.bottomHeight);
  function setFill(fraction: number) {
    fill.visible = fraction > 0;
    fill.width = Math.max(dotWidth, railWidth / 2 * Math.min(1, fraction));
  }
  const count = kit.label(face, '', inlineX(width, (railStart + rewardStart) / 2), railCenter, single ? 11 : 10, 0xffffff, 'shadow', .5);
  kit.icon(face, reward, inlineX(width, rewardX), railCenter, rewardSize, 0xffffff);

  function setCount(value: string) {
    if (count.text === value) return;
    count.text = value;
    count.scale.set(Math.min(1, (rewardStart - railStart - 6) / count.getLocalBounds().width));
  }
  return { setCount, setFill };
}
