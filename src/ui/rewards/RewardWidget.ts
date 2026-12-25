import { twoLines, usesCjkBreaks } from '../twoLines';
import { Container, Graphics, NineSliceSprite } from 'pixi.js';
import type { ManagerRarity } from '../../game/managers/ManagerRarity';
import type { RewardPayload } from '../../game/rewards/RewardPayload';
import type { HudInput } from '../HudInput';
import { HudKit, ink } from '../HudKit';
import { portrait } from '../managers/ManagerArt';

/**
 * Figma "Reward/Tile/new" finishes (Components & Assets, node 1223:127704), exported at 2x as the
 * reward-<finish>.9.png nine-patches in assets/raw/hud. Each export is the 54-unit body plus room for its
 * drop shadow: 2 units at each side and 4 below. The stretch band is the flat middle of the face, so the
 * corners, top light, gloss spot, lower edge and shadow keep their Figma pixels at any tile size.
 */
type Finish = 'green' | 'blue' | 'purple' | 'yellow' | 'stone';
const shadowSide = 2, shadowBelow = 4;
const finishes: Record<string, Finish> = {
  'shop-doubleIncome': 'green', 'shop-fivefoldIncome': 'purple', 'boost-super-door': 'yellow',
  cash: 'green', 'cash-blue': 'blue', 'manager-cards': 'blue', 'box-big-mini': 'blue',
  gem: 'purple', 'box-event-mini': 'purple', ring: 'yellow', 'box-small-mini': 'yellow', lock: 'stone',
};

const managerFinishes = { common: 'green', rare: 'blue', epic: 'purple', legendary: 'yellow' } satisfies Record<ManagerRarity, Finish>;

function rewardPlate(kit: HudKit, parent: Container, finish: Finish, size: number) {
  const face = parent.addChild(new Container());
  if (finish !== 'stone') {
    const plate = new NineSliceSprite({ texture: kit.texture('reward-' + finish),
      width: size + 2 * shadowSide, height: size + shadowBelow });
    plate.position.set(-shadowSide, 0);
    plate.eventMode = 'none';
    face.addChild(plate);
    return face;
  }
  // A locked or unknown reward keeps a quiet clay tone outside the four Figma finishes.
  const [edge, field, outline, glow, shade] = [0x9c8f81, 0xd9cbbb, 0xb1a79b, 0xfff6ea, 0x6f6458];
  const k = size / 54, r = 10 * k, faceHeight = size - 2 * k;
  face.addChild(new Graphics()
    .roundRect(0, 2 * k, size, size, r).fill({ color: 0x000000, alpha: .16 })
    .roundRect(0, 0, size, size + k, r).fill(edge)
    .roundRect(0, 0, size, faceHeight, r).fill(field).stroke({ color: outline, width: 1.5 * k, alignment: 1 })
    // Soft inner light along the top and a darker rim just above the lower edge.
    .roundRect(2 * k, 2 * k, size - 4 * k, faceHeight * .42, r * .8).fill({ color: glow, alpha: .3 })
    .roundRect(2 * k, faceHeight - 5 * k, size - 4 * k, 3.5 * k, 2 * k).fill({ color: shade, alpha: .28 })
    .ellipse(9.5 * k, 6.5 * k, 3.5 * k, 2.5 * k).fill({ color: 0xffffff, alpha: .45 }));
  return face;
}

export function rewardWidget(kit: HudKit, parent: Container, reward: RewardPayload, amount: string, size: number, caption = true) {
  return rewardTile(kit, parent, {
    name: reward.name, icon: reward.box ? 'box-' + reward.box : reward.icon, finish: reward.icon,
    manager: reward.manager, tint: reward.unavailable ? ink : 0xffffff,
    badge: amount === '?' ? '?' : '×' + amount, caption,
  }, size);
}

export interface RewardTileArt {
  name: string;
  icon: string;
  badge: string;
  manager?: { id: string; rarity: ManagerRarity };
  finish?: string;
  tint?: number;
  /** False draws the tile without its name underneath, as in Figma's compact stage rows. */
  caption?: boolean;
}

/** Receipt art is independent of the transaction that awarded the item. */
export function rewardTile(kit: HudKit, parent: Container, art: RewardTileArt, size: number) {
  const finish = art.manager ? managerFinishes[art.manager.rarity] : finishes[art.finish ?? art.icon] ?? 'stone';
  const face = rewardPlate(kit, parent, finish, size);
  if (art.manager) portrait(face, art.manager.id, size / 2, size * .44, size * .78);
  else kit.icon(face, art.icon, size / 2, size * .444, size * .74, art.tint ?? 0xffffff);
  // Figma: a white, shadowed count centred along the tile's lower edge.
  const count = kit.label(face, art.badge, size / 2, size * .84, 10 * Math.max(1, size / 54), 0xffffff, 'shadow', .5);
  count.scale.set(Math.min(1, (size - 8) / Math.max(1, count.width)));
  if (art.caption === false) return face;
  const caption = kit.label(face, art.name, size / 2, size + 9, 11.5, ink, true, .5);
  // Short Japanese and Chinese names stay on one line when a small adjustment fits them.
  if (caption.width > (usesCjkBreaks(art.name) ? size / .82 : size)) {
    caption.text = twoLines(art.name);
    caption.style.align = 'center';
    caption.style.lineHeight = 12;
  }
  caption.scale.set(Math.min(1, size / Math.max(1, caption.width), 20 / Math.max(1, caption.height)));
  return face;
}

/** The icon, caption and quantity share a single keyboard and pointer target. */
export function bindRewardWidget(input: HudInput, tile: Container, id: string,
  x: number, y: number, size: number, label: string, inspect: (source: Container) => void, focus?: () => void) {
  input.set(id, { x, y, width: size, height: size + 18 }, {
    label, activate: inspect, focus, press: down => {
      tile.alpha = down ? .72 : 1;
      if (tile.parent?.isCachedAsTexture) tile.parent.updateCacheTexture();
    },
  });
}
