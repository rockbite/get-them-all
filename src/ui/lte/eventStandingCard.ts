import { Container, Graphics } from 'pixi.js';
import { BigNumber } from '../../game-data/BigNumber';
import { formatRings } from '../../game-data/formatAmount';
import { inlineX, rightToLeft } from '../../localization/direction';
import type { SwordTarget } from '../../lte/contract/swordHolder';
import { HudKit, ink, muted } from '../HudKit';
import { portrait } from '../managers/ManagerArt';
import { managerIconIds } from '../managers/ManagerIconFrames';
import { countryFlag } from '../player/countryFlag';

export const standingHeight = 54;
const medals = [0xf2c366, 0xbfcdd6, 0xe0aa87];

export function eventStandingCard(kit: HudKit, player: SwordTarget, width: number, highlight: boolean) {
  const node = new Container(),
    art = node.addChild(new Container({ eventMode: 'none' }));
  const x = (value: number) => inlineX(width, value);
  const anchor = rightToLeft() ? 1 : 0;
  const plate = art.addChild(new Graphics());
  const select = (on: boolean) =>
    plate
      .clear()
      .roundRect(9, 1, width - 25, standingHeight - 6, 11)
      .fill(on ? 0xd5e9f5 : 0xfffbf4)
      .stroke({ color: on ? 0x508eb7 : 0xdacaba, width: on ? 2 : 1 });
  select(highlight);
  const badge = art.addChild(new Graphics().roundRect(x(37) - 20, 13, 40, 24, 9).fill(0xffffff));
  const rank = kit.label(node, '#' + player.place, x(37), 25, 14, ink, true, 0.5);
  const regularTint = highlight ? 0x346786 : 0x615349;
  badge.tint = medals[player.place - 1] ?? regularTint;
  rank.tint = player.place <= 3 ? ink : 0xffffff;
  portrait(art, player.avatar ?? managerIconIds[player.avatarSeed % managerIconIds.length], x(81), 24, 36);
  art.addChild(new Graphics().roundRect(x(94) - 10, 27, 20, 16, 3).fill(0xfffaf2));
  countryFlag(kit, art, player.country, x(94), 35, 18);
  const score = kit.label(
    art,
    formatRings(new BigNumber(player.score)),
    x(width - 29),
    25,
    14,
    muted,
    true,
    1 - anchor
  );
  score.scale.set(Math.min(1, 74 / Math.max(1, score.width)));
  kit.icon(art, 'ring', x(width - 29 - score.width - 12), 25, 16);
  const name = kit.label(art, player.displayName, x(108), 25, 15, ink, true, anchor);
  name.scale.set(Math.min(1, (width - 166 - score.width) / Math.max(1, name.width)));
  return { node, art, badge, rank, regularTint, select };
}
