import { BlurFilter, Container, Graphics, Sprite, Texture } from 'pixi.js';
import { preCampaignLevels } from '../../game/economy/Balance';
import { currentLocale, t } from '../../localization';
import { inlineX, rightToLeft } from '../../localization/direction';
import type { CampaignStanding } from '../../shared/campaignLeaderboard';
import { validProfileFlag } from '../../shared/countries';
import type { GameLabel } from '../GameLabel';
import { HudKit, ink, muted } from '../HudKit';
import { countryFlag } from '../player/countryFlag';

export const standingStride = 52;
const medals = [0xf2bd52, 0xc8d0d9, 0xd99e6d];

function fit(label: GameLabel, text: string, width: number) {
  if (label.text !== text) label.text = text;
  label.scale.set(Math.min(1, width / Math.max(1, label.getLocalBounds().width)));
}

export class CampaignStandingRow extends Container {
  private readonly divider;
  private readonly background;
  private readonly medal;
  private readonly medalShadow;
  private readonly medalBlur = new BlurFilter({ strength: 1.3, quality: 2 });
  private readonly rank;
  private readonly face;
  private readonly flag;
  private readonly neutral;
  private readonly nameLabel;
  private readonly level;
  private readonly nameWidth;
  private readonly movement;
  private readonly arrow;
  private readonly unchanged;
  private readonly deltaFormat = new Intl.NumberFormat(currentLocale(), { signDisplay: 'always', useGrouping: false });

  constructor(private kit: HudKit, width: number, private portraits: ReadonlyMap<string, Texture>,
    private levelFormat: Intl.NumberFormat) {
    super({ eventMode: 'none' });
    const x = (position: number) => inlineX(width, position), middle = (standingStride - 4) / 2;
    this.background = this.addChild(new Graphics().roundRect(0, 0, width, standingStride - 4, 9).fill(0xffffff));
    this.medalShadow = this.addChild(new Graphics().roundPoly(x(23), 1.5, 16, 6, 2).fill({ color: 0, alpha: .15 }));
    this.medalShadow.filters = [this.medalBlur];
    this.medal = this.addChild(new Graphics().roundPoly(x(23), 0, 16, 6, 2).fill(0xffffff));
    this.rank = kit.label(this, '', x(23), middle, 15, ink, true, .5);
    this.face = this.addChild(new Sprite());
    this.face.anchor.set(.5);
    this.face.position.set(x(67), middle - 1);
    this.addChild(new Graphics().roundRect(x(80) - 10, middle + 4, 20, 16, 3).fill(0xfffaf2));
    this.neutral = countryFlag(kit, this, undefined, x(80), middle + 12, 18);
    this.flag = this.addChild(new Sprite());
    this.flag.anchor.set(.5);
    this.flag.position.set(x(80), middle + 12);
    // Small dots across the row mark the ranks skipped between the top standings and the player's neighbours.
    const dotStep = 8, dots = Math.floor((width - 3) / dotStep) + 1, dotStart = (width - (dots - 1) * dotStep) / 2;
    this.divider = this.addChild(new Graphics());
    for (let i = 0; i < dots; i++) this.divider.circle(dotStart + i * dotStep, middle, 1.5);
    this.divider.fill(0xb4a597);
    this.nameWidth = width - 165;
    this.arrow = kit.icon(this, 'arrow-right', x(280.5), 24.5, 15);
    this.movement = kit.label(this, '', x(291), 24.5, 13, ink, true, rightToLeft() ? 1 : 0);
    this.unchanged = this.addChild(new Graphics().roundRect(x(303) - 5, 23, 10, 2, 1).fill(muted));
    this.nameLabel = kit.label(this, '', x(99), middle, 16, ink, true, rightToLeft() ? 1 : 0);
    this.level = kit.label(this, '', x(width - 27), middle, 18, ink, 'black', .5);
  }

  /** A null player draws the divider between the top standings and the player's neighbours. */
  bind(player: CampaignStanding | null, self: boolean) {
    for (const child of this.children) child.visible = !!player;
    this.divider.visible = !player;
    if (!player) return;
    // Weekly tabs report how many places the player moved since the previous standings; Global reports none.
    const delta = player.movement;
    const movement = delta != null && delta !== 0;
    this.movement.visible = this.arrow.visible = movement;
    this.unchanged.visible = delta === 0;
    if (movement) {
      this.arrow.rotation = delta > 0 ? -Math.PI / 2 : Math.PI / 2;
      this.arrow.tint = this.movement.tint = delta > 0 ? 0x43a91d : 0xda3f3f;
      fit(this.movement, this.deltaFormat.format(delta).replace('-', '−'), 34);
    }
    this.background.tint = self ? 0xc2def1 : 0xe0cebb;
    const medal = medals[player.place - 1];
    this.medal.visible = this.medalShadow.visible = medal !== undefined;
    const rankY = player.place === 1 ? 24 : 23;
    if (medal !== undefined) {
      this.medal.tint = medal;
      this.medal.y = this.medalShadow.y = rankY;
    }
    this.rank.y = medal === undefined ? 24 : rankY + .5;
    fit(this.rank, String(player.place), 41);
    this.face.texture = this.portraits.get(player.avatar) ?? Texture.EMPTY;
    this.face.scale.set(41 / Math.max(this.face.texture.width, this.face.texture.height));
    const code = player.country;
    const hasFlag = validProfileFlag(code);
    this.flag.visible = hasFlag;
    this.neutral.visible = !hasFlag;
    if (hasFlag) this.kit.setIcon(this.flag, 'flag-' + code.toLowerCase(), 18);
    fit(this.nameLabel, self ? t('{name} (You)', { name: player.name }) : player.name, delta != null ? 165 : this.nameWidth);
    let level = player.points ?? String(player.level);
    if (player.stationRanks !== undefined) {
      // The first rank is free in each of the original seven station layouts.
      const venue = preCampaignLevels[(player.level - 1) % preCampaignLevels.length];
      const required = venue.stations.length * venue.maxStationLevel - 1;
      const percent = Math.min(99, Math.floor(100 * Math.max(0, player.stationRanks - 1) / required));
      level = this.levelFormat.format(player.level + percent / 100);
    }
    fit(this.level, level, 47);
  }

  override destroy(options?: Parameters<Container['destroy']>[0]) {
    this.medalBlur.destroy();
    super.destroy(options);
  }
}
