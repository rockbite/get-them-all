import { Container, Graphics, type Sprite } from 'pixi.js';
import type { RingFlyout } from '../RingFlyout';
import type { RewardedAds } from '../../app/RewardedAds';
import { formatRings } from '../../game-data/formatAmount';
import type { GameSession } from '../../game/GameSession';
import { dailyCashRvOffer } from '../../game/offers/CampaignRvOffers';
import { dailyCashRewards } from '../../game/managers/ManagerEconomy';
import { dailyCashDay, nextDailyCashDay } from '../../game/session/CampaignDailyCash';
import type { GameMarkerManager } from '../../game-markers/GameMarkerManager';
import { registerMarker } from '../../game-markers/GameMarkerWidget';
import { dailyCashMarker } from '../../game-markers/shopMarkers';
import { formatEventTime } from '../../lte/formatEventTime';
import { localeRevision, t } from '../../localization';
import { inlineX, rightToLeft } from '../../localization/direction';
import { uniqueId } from '../../platform/UniqueId';
import { HudInput } from '../HudInput';
import { HudKit, ink, muted, placeInline } from '../HudKit';
import { rewardAction } from '../RewardAction';
import type { ShopStatus } from './GemPackSection';
import { shopCard, shopGlow } from './ShopTile';

// Figma "Row/Daily cash": a 360 by 96 green row, the cash on a soft glow, the title and the claim button.
const width = 360, height = 96, buttonWidth = 112, buttonHeight = 42;
const buttonX = width - buttonWidth - 12, buttonY = (height - buttonHeight) / 2;
const textX = 86, textWidth = buttonX - textX - 8;
const iconX = 45;
const bumpSeconds = .3;
export const dailyCashRowHeight = height + 20;

/** Free manager cash once a day under the boxes, then the same again for a rewarded ad. */
export class DailyCashRow {
  readonly root = new Container({ label: 'Daily cash' });
  private readonly body = this.root.addChild(new Container());
  private readonly input: HudInput;
  private readonly icon;
  private readonly glow;
  private readonly amount;
  private readonly title;
  private readonly subtitle;
  private readonly free;
  private readonly video;
  private readonly videoIcon;
  private readonly videoLabel;
  private readonly done;
  private readonly doneIcon;
  private readonly doneLabel;
  private readonly action = new Container();
  private state = '';
  private availableDay?: number;
  private watching = false;
  private bump?: number;
  private shownDay = -1;
  private videoAlias = 'boost-video';
  private badge?: Sprite;
  private isOpen = false;

  constructor(parent: Container, private readonly kit: HudKit, private readonly game: GameSession,
    private readonly ads: () => RewardedAds | undefined, private readonly status: ShopStatus,
    private readonly reveal: (y: number, height: number) => void, private readonly flight: RingFlyout) {
    parent.addChild(this.root);
    this.root.pivot.set(width / 2, height / 2);
    // The free gift reads green: a #D2EFBD body under a #EBF8E0 fade from the top, inside a #A6D888 rim.
    shopCard(this.body, kit, width, height);
    this.body.addChild(new Graphics().roundRect(0, 0, width, height, 10).fill(0xd2efbd));
    kit.panel(this.body, 'wash', 0, 0, width, height).tint = 0xebf8e0;
    this.body.addChild(new Graphics().roundRect(1, 1, width - 2, height - 2, 9).stroke({ width: 2, color: 0xa6d888 }));
    this.glow = this.body.addChild(new Container());
    shopGlow(this.glow, kit, 0, 0, 0x8fe06e, 96, .14);
    shopGlow(this.glow, kit, 0, 0, 0xffffff, 54, .23);
    this.glow.y = 39;
    this.icon = kit.icon(this.body, 'cash-medium', iconX, 35, 54, 0xffffff);
    this.amount = kit.label(this.body, '', iconX, 71, 17, ink, 'black', .5);
    this.title = kit.label(this.body, '', textX, 34, 20, ink, 'black');
    this.subtitle = kit.label(this.body, '', textX, 58, 14, muted, true);
    this.body.addChild(this.action);
    this.free = kit.finishButton(this.action, t('Free'), 0, 0, buttonWidth, buttonHeight, 19, 0, 'green');
    this.video = kit.dialogButton(this.action, 'video', 0, 0, buttonWidth, buttonHeight, false);
    this.videoIcon = kit.icon(this.video.face, 'boost-video', 0, buttonHeight / 2, 20, 0xffffff);
    this.videoLabel = kit.label(this.video.face, '', 0, buttonHeight / 2, 16, this.video.color, true);
    this.done = kit.dialogButton(this.action, 'continue', 0, 0, buttonWidth, buttonHeight, true);
    this.doneIcon = kit.icon(this.done.face, 'check', 0, buttonHeight / 2, 17, this.done.color);
    this.doneLabel = kit.label(this.done.face, '', 0, buttonHeight / 2, 16, this.done.color, true);
    this.input = new HudInput(this.root);
  }

  /** The badge on the free button follows the same marker as the shop entry. */
  bindMarkers(markers: GameMarkerManager) {
    this.badge = registerMarker(markers, dailyCashMarker, this.kit, this.action, buttonWidth - 2, 0);
  }

  get top() { return this.root.y - height / 2; }

  layout(y: number) {
    this.root.position.set(15 + width / 2, y + height / 2);
  }

  /** Records the impression the first time the row scrolls into view on a claim day. */
  visibleIn(offset: number, viewHeight: number) {
    const top = this.top, now = Date.now(), day = dailyCashDay(now);
    if (top >= offset + viewHeight || top + height <= offset) return;
    if (this.shownDay !== day && this.game.inventory.dailyCash.recordShown()) this.shownDay = day;
    if (this.game.inventory.dailyCash.step(now) === 'ad') this.observeAd(day);
  }

  private observeAd(day: number) {
    if (this.availableDay === day) return;
    const provider = this.ads();
    if (provider?.observe) {
      provider.observe('available', dailyCashRvOffer(day));
      this.availableDay = day;
    }
  }

  update(dt: number) {
    if (this.bump !== undefined) {
      this.bump += dt;
      const phase = Math.min(1, this.bump / bumpSeconds);
      this.root.scale.set(1 + .06 * Math.sin(Math.PI * phase) ** 2);
      if (phase >= 1) this.bump = undefined;
    }
    const now = Date.now(), step = this.game.inventory.dailyCash.step(now);
    // Native readiness is a cached flag refreshed by asking, so keep asking while the ad claim is offered.
    if (step === 'ad') this.ads()?.isReady('daily-cash');
    const reward = rewardAction(this.ads());
    const wait = step === 'done' ? formatEventTime((nextDailyCashDay(now) - now) / 1000) : '';
    const state = [step, wait, reward.icon, this.watching, localeRevision()].join('/');
    if (state === this.state) return;
    this.state = state;
    const rtl = rightToLeft();
    const amount = formatRings(step === 'ad' ? dailyCashRewards.ad : dailyCashRewards.free);
    this.icon.x = this.amount.x = this.glow.x = inlineX(width, iconX);
    this.amount.text = '×' + amount;
    for (const label of [this.title, this.subtitle]) {
      label.x = inlineX(width, textX);
      label.anchor.x = rtl ? 1 : 0;
    }
    this.title.text = t('Daily cash');
    this.subtitle.text = step === 'free' ? t('Free every day') : step === 'ad' ? t('One more claim today') : t('Back in {time}', { time: wait });
    this.title.scale.set(Math.min(1, textWidth / Math.max(1, this.title.getLocalBounds().width)));
    this.subtitle.scale.set(Math.min(1, textWidth / Math.max(1, this.subtitle.getLocalBounds().width)));
    this.action.position.set(inlineX(width, buttonX, buttonWidth), buttonY);
    if (this.badge) this.badge.x = rtl ? 2 : buttonWidth - 2;
    this.free.face.visible = step === 'free';
    this.free.setTitle(t('Free'));
    this.video.face.visible = step === 'ad';
    this.done.face.visible = step === 'done';
    if (reward.icon !== this.videoAlias) {
      this.videoAlias = reward.icon;
      this.kit.setIcon(this.videoIcon, reward.icon, 20);
    }
    this.videoLabel.text = t(reward.cost);
    this.videoLabel.scale.set(Math.min(1, (buttonWidth - 40) / Math.max(1, this.videoLabel.getLocalBounds().width)));
    placeInline([this.videoIcon, this.videoLabel], buttonWidth / 2, buttonHeight / 2, 6, .5);
    this.doneLabel.text = t('Claimed');
    this.doneLabel.scale.set(Math.min(1, (buttonWidth - 36) / Math.max(1, this.doneLabel.getLocalBounds().width)));
    placeInline([this.doneIcon, this.doneLabel], buttonWidth / 2, buttonHeight / 2, 5, .5);
    const cash = { amount };
    this.input.set('shop-daily-cash', { x: 0, y: 0, width, height }, {
      label: step === 'free' ? t('Claim {amount} cash', cash) : step === 'ad'
        ? t(reward.icon === 'ad-ticket' ? 'Use 1 ticket for {amount} cash' : 'Watch ad for {amount} cash', cash)
        : t('Daily cash claimed. Back in {time}', { time: wait }),
      disabled: step === 'done' || this.watching,
      press: down => step === 'free' ? this.free.press(down) : this.video.press(down),
      focus: () => this.reveal(this.top, height),
      activate: () => step === 'free' ? this.claimFree() : void this.watch(),
    });
  }

  private claimFree() {
    try {
      if (!this.game.inventory.dailyCash.claimFree()) return;
    } catch (error) {
      console.error('Daily cash could not be saved', error);
      this.status(() => t('Could not collect the reward. Please try again.'));
      return;
    }
    const claimed = this.game.data.dailyCash;
    if (claimed) this.observeAd(claimed.day);
    this.collected('free');
  }

  private async watch() {
    const ads = this.ads(), day = dailyCashDay(Date.now());
    // The button can outlive its step by a frame at the reset.
    if (this.watching || this.game.inventory.dailyCash.step() !== 'ad') return;
    if (!ads?.isReady('daily-cash')) {
      this.status(() => t('Reward unavailable. Try again shortly.'));
      return;
    }
    this.watching = true;
    try {
      const outcome = await ads.show('daily-cash', day);
      // A provider that hands back 'rewarded' leaves the grant to the caller; 'granted' was already applied.
      if (outcome === 'rewarded' && !this.game.inventory.dailyCash.grantAd(uniqueId(), day)) {
        this.status(() => t('Could not collect the reward. Please try again.'));
      } else if (outcome === 'rewarded' || outcome === 'granted') this.collected('ad');
      else if (this.isOpen) this.status(() => t(outcome === 'dismissed' ? 'Finish the video to collect the reward.' : 'Reward unavailable. Try again shortly.'));
    } catch (error) {
      console.error('Daily cash ad reward could not be saved', error);
      this.status(() => t('Could not collect the reward. Please try again.'));
    } finally {
      this.watching = false;
    }
  }

  private collected(step: 'free' | 'ad') {
    // A video can end after the shop closed; the next visit starts clean.
    if (!this.isOpen) return;
    this.flight.play(this.icon, dailyCashRewards[step]);
    this.status(() => '');
    if (!window.matchMedia('(prefers-reduced-motion: reduce)').matches) this.bump = 0;
  }

  open() { this.isOpen = true; }
  close() { this.isOpen = false; this.bump = undefined; this.root.scale.set(1); }

  destroy() { this.input.destroy(); }
}
