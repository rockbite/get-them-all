import { Container } from 'pixi.js';
import { onLocaleChange, t } from '../../localization';
import { HudInput } from '../HudInput';
import type { HudKit } from '../HudKit';
import { HudTile, tileSize } from '../hud/HudTile';

/** HUD tile "Leaderboard" (campaign) and "Rank" (events): a plain tile, the trophy and the place in a Rank pill. */
export class LeaderboardButton {
  static readonly height = tileSize;
  readonly root = new Container({ label: 'Leaderboard entry' });
  private readonly input = new HudInput(this.root);
  private readonly tile: HudTile;
  private readonly stopLocale;

  constructor(kit: HudKit, event: boolean, open: (source: Container) => void) {
    const tile = this.tile = new HudTile(kit, 'plain', { alias: 'global-trophy', extent: 32 });
    this.root.addChildAt(tile.root, 0);
    const label = () => event ? t('Event leaderboard') : t('Leaderboard');
    this.input.set('leaderboard', { x: 0, y: 0, width: tileSize, height: tileSize }, {
      label: label(), press: down => { tile.root.y = down ? 2 : 0; }, activate: open,
    });
    this.stopLocale = onLocaleChange(() => this.input.describe('leaderboard', label()));
  }

  /** The player's place in a gold Rank pill. The pill leaves while the place is unknown. */
  setRank(place?: number) {
    if (place === this.place) return;
    this.place = place;
    this.tile.setInner(place ? { kind: 'rank', text: '#' + place } : undefined);
  }
  private place?: number;
  destroy() { this.stopLocale(); this.input.destroy(); this.root.destroy({ children: true }); }
}
