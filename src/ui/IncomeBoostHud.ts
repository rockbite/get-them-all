import { Container } from 'pixi.js';
import type { RewardedAds } from '../app/RewardedAds';
import { remoteConfig } from '../remote-config/RemoteConfig';
import type { RewardOffer } from './AdBreakDialog';
import { DockedBoostButton } from './DockedBoostButton';
import { hudOfferSize, type HudKit } from './HudKit';
import { campaignBoost, IncomeBoostButton, type BoostGame, type BoostSource } from './IncomeBoostButton';
import type { HudEffects } from '../vfx/HudEffects';
import { HudModal } from './HudModal';
import { tileSize } from './hud/HudTile';
import { columnCenter, type StackedTile } from './hud/hudColumns';

/** Resolve the shared HUD experiment when the boost first becomes visible. */
export class IncomeBoostHud {
  readonly root = new Container();
  private button?: IncomeBoostButton | DockedBoostButton;
  private dockTop = 0;
  leftCenter = 0;
  private disposed = false;
  private readonly source: BoostSource;
  private burst?: ReturnType<HudEffects['createLocalCue']>;
  private idle?: ReturnType<HudEffects['createLocalCue']>;
  private wasActive = false;
  private pendingBurst = false;

  constructor(game: BoostGame | BoostSource, private readonly kit: HudKit, private readonly fx: HudEffects,
    private readonly ads: () => RewardedAds | undefined, private readonly open: (offer: RewardOffer, source?: Container) => void) {
    this.source = 'offer' in game ? game : campaignBoost(game, ads, () => this.disposed);
  }

  get guidingTutorial() { return this.button?.guidingTutorial ?? false; }
  get leftTop() {
    if (this.button instanceof DockedBoostButton) return this.dockTop + 4; // Shop takes the old boost slot.
    return this.button?.top ?? this.dockTop - hudOfferSize;
  }

  resolveDocked(visible: boolean) {
    if (!this.button && visible) {
      const docked = remoteConfig.flag('income_boost_docked', false);
      const Button = docked ? DockedBoostButton : IncomeBoostButton;
      this.button = new Button(this.source, this.kit, this.ads, this.open);
      if (this.button instanceof DockedBoostButton) {
        this.wasActive = this.source.secondsLeft > 0;
        this.idle = this.fx.createLocalCue('idle-2x');
        this.button.setIdleEffect(this.idle.root);
        this.burst = this.fx.createLocalCue('activation-2x');
        this.button.root.addChild(this.burst.root);
      }
      this.root.addChild(this.button.root);
    }
    return this.button instanceof DockedBoostButton;
  }

  private visible = false;
  private slotTop?: number;

  layout(left: number, dockTop: number, visible: boolean) {
    this.leftCenter = left + hudOfferSize / 2;
    this.dockTop = dockTop;
    this.visible = visible;
    this.resolveDocked(visible);
    this.placeButton();
  }

  /** The undocked boost is a left-column offer, right above the Shop. Its larger tile keeps the slot's centre line. */
  get columnTile(): StackedTile {
    const hud = this;
    const rise = (hudOfferSize - tileSize) / 2;
    return {
      get shown() { return hud.visible && hud.button instanceof IncomeBoostButton && hud.button.root.visible; },
      get height() { return tileSize + rise; },
      get rise() { return hud.button instanceof IncomeBoostButton ? hud.button.root.y - hudOfferSize / 2 - hud.button.top + rise : rise; },
      place: top => {
        if (top === this.slotTop) return;
        this.slotTop = top;
        this.placeButton();
      },
    };
  }

  private placeButton() {
    const { button } = this;
    if (button instanceof IncomeBoostButton && this.slotTop !== undefined)
      button.layout(columnCenter('left') - hudOfferSize / 2, this.slotTop + tileSize / 2 + hudOfferSize / 2, this.visible);
    else button?.layout(this.leftCenter - hudOfferSize / 2, this.dockTop, this.visible);
  }

  update(dt: number, hintsBlocked: boolean) {
    if (!this.button) return;
    this.button.update(dt, hintsBlocked);
    if (!(this.button instanceof DockedBoostButton) || !this.burst || !this.idle) return;
    const active = this.source.secondsLeft > 0;
    if (active !== this.wasActive) {
      this.wasActive = active;
      this.pendingBurst = active && this.button.root.visible;
      if (!active) this.burst.stop();
    }
    // The reward can be granted while its confirmation still covers the button.
    if (this.pendingBurst && !HudModal.active && this.button.root.visible) {
      this.pendingBurst = false;
      this.button.pulseOnActivation();
      this.burst.play();
    }
    this.burst.update(dt);
    if (!active || !this.button.root.visible) {
      if (this.idle.root.visible) this.idle.stop();
      return;
    }
    if (!this.idle.root.visible && !this.burst.root.visible && !this.pendingBurst && !HudModal.active) this.idle.play();
    this.idle.update(dt);
  }

  destroy() {
    this.disposed = true;
    this.burst?.destroy();
    this.idle?.destroy();
    this.button?.destroy();
  }
}
