import { inlineX } from '../../localization/direction';
import { t, tContent, onLocaleChange } from '../../localization';
import { Container } from 'pixi.js';
import type { RewardPayload } from '../../game/rewards/RewardPayload';
import type { ManagerDef } from '../../game/managers/ManagerEconomy';
import { boxRules } from '../../game/boxes/BoxOffers';
import { HudKit, ink, muted } from '../HudKit';
import { percent } from '../managers/ManagerArt';
import { EventDialog } from '../lte/EventDialog';
import { rewardWidget } from './RewardWidget';
import type { ManagerDetail } from '../managers/ManagerDetail';

export type InspectManager = (manager: ManagerDef, source: Container, layer: Container) => ManagerDetail | undefined;

export class RewardDetails extends EventDialog {
  readonly layer = new Container();
  private manager?: ManagerDetail;
  private redraw?: () => void;
  private readonly unsubscribe = onLocaleChange(() => {
    if (this.dialog.modal.open && !this.dialog.closing) this.redraw?.();
  });

  constructor(kit: HudKit, private showManager: InspectManager) {
    super(kit, 'Reward details');
    this.layer.addChild(this.root);
  }

  /** The event drives the borrowed campaign portrait while the campaign HUD is suspended. */
  get managerPreview() {
    return this.manager?.dialog.root.parent === this.layer ? this.manager : undefined;
  }
  override close() {
    this.managerPreview?.dialog.closeImmediately();
    this.manager = undefined;
    this.redraw = undefined;
    super.close();
  }
  override destroy() {
    this.unsubscribe();
    this.close();
    super.destroy();
    this.layer.destroy();
  }

  inspect(reward: RewardPayload, amount: string, context: string | (() => string), source: Container) {
    if (reward.manager) {
      this.manager = this.showManager(reward.manager, source, this.layer);
      return;
    }
    this.redraw = () => this.drawReward(reward, amount, typeof context === 'function' ? context() : context);
    this.redraw();
    this.dialog.open(source);
    this.dialog.input.focus('close');
  }

  /**
   * Figma "Reward details (box odds)" (34:10176) for boxes: the box, its prize line, what it opens into and the odds.
   * Figma "Received item" (33:9466) for everything else: the reward tile with its count, then what it is for.
   */
  private drawReward(reward: RewardPayload, amount: string, context: string) {
    const odds = reward.box ? Object.entries(boxRules[reward.box].odds).filter(([, chance]) => chance > 0) : [];
    const count = amount === '?' ? amount : '×' + amount;
    // The description is measured before the panel is sized, then placed on the new face.
    const body = this.kit.label(new Container(), reward.description, 170, reward.box ? 192 : 200, 14, reward.box ? muted : ink, false, .5);
    body.anchor.y = 0;
    body.style.align = 'center';
    body.style.wordWrap = true;
    body.style.wordWrapWidth = 292;
    const extra = Math.max(0, body.height - 17);
    this.begin(reward.box ? 228 + extra + (odds.length ? 23 + 23 * odds.length : 0) : 250 + extra, reward.name);
    if (reward.box) {
      this.kit.icon(this.face, 'box-' + reward.box, 170, 114, 100, reward.unavailable ? ink : 0xffffff);
      this.text(context + ' · ' + count, 170, 178, 15, 300, true);
    } else {
      // The context stays under the tile, where Figma leaves the tile's empty caption.
      rewardWidget(this.kit, this.face, reward, amount, 100, false).position.set(120, 62);
      this.text(context, 170, 182, 15, 300, true);
      body.y = 198;
    }
    this.face.addChild(body);
    if (odds.length) {
      const top = 229 + extra;
      this.text(t('Chance per card'), 24, top, 12, 292, false, muted, 0);
      odds.forEach(([rarity, chance], i) => {
        this.text(tContent(rarity[0].toUpperCase() + rarity.slice(1)), inlineX(340, 24, 200), top + 21 + 23 * i, 14, 200, false, ink, 0);
        this.text(percent(chance / 100), inlineX(340, 236, 80) + 80, top + 21 + 23 * i, 15, 80, true, ink, 1);
      });
    }
    this.finish();
  }
}
