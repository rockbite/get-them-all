import { localeRevision, t, type Message } from '../localization';
import { Container } from 'pixi.js';
import type { RewardedAds } from '../app/RewardedAds';
import { rewardAction } from './RewardAction';
import { uniqueId } from '../platform/UniqueId';
import { balance } from '#rules/UpgradeCatalog';
import type { GameSession } from '#rules/GameSession';
import { TutorialFinger } from './TutorialFinger';
import type { CampaignIncomeBoost } from '../game/session/CampaignIncomeBoost';
import type { RewardOffer } from './AdBreakDialog';
import { HudInput } from './HudInput';
import { HudKit, hudOfferSize as size, ink, orange } from './HudKit';

const actionLabel = 'Open income boost options';
const countdownHeight = 22;

export interface BoostSource {
  readonly secondsLeft: number;
  readonly durationSeconds: number;
  readonly claimSeconds: number;
  readonly multiplier: number;
  readonly tutorialSeconds?: number;
  offer(): RewardOffer;
}

export type BoostGame = Pick<GameSession, 'incomeBoostSecondsLeft' | 'grantIncomeBoostAd'> & {
  readonly incomeBoost?: CampaignIncomeBoost;
};

export function campaignBoost(game: BoostGame, ads: () => RewardedAds | undefined, disposed: () => boolean) {
  const boost = game.incomeBoost;
  const offerMultiplier = () => boost && !boost.tutorialSeconds ? boost.claimMultiplier : 2;
  return {
    get secondsLeft() { return game.incomeBoostSecondsLeft; },
    get durationSeconds() { return boost?.durationSeconds ?? balance.incomeBoostSeconds; },
    get claimSeconds() { return boost?.tutorialSeconds || boost?.claimSeconds || balance.incomeBoostSeconds; },
    get tutorialSeconds() { return boost?.tutorialSeconds ?? 0; },
    get multiplier() {
      const active = boost?.multiplier(Date.now()) ?? 1;
      return active > 1 ? active : offerMultiplier();
    },
    offer(): RewardOffer {
      const freeSeconds = boost?.tutorialSeconds;
      const minutes = (freeSeconds || boost?.claimSeconds || balance.incomeBoostSeconds) / 60;
      const multiplier = offerMultiplier();
      const action = boost && freeSeconds ? {
        isActive: () => !!boost.tutorialSeconds,
        activate: () => !disposed() && boost.activateTutorial(),
      } : {
        isReady: () => !!ads()?.isReady('income-boost'),
        watch: async (): Promise<Message | void> => {
          const provider = ads();
          if (!provider?.isReady('income-boost')) return 'Reward unavailable. Try again shortly.';
          const outcome = await provider.show('income-boost');
          if (outcome === 'dismissed') return 'Finish the video to activate your boost.';
          if (outcome === 'unavailable') return 'Reward unavailable. Try again shortly.';
          if (outcome === 'rewarded' && !disposed()) game.grantIncomeBoostAd(uniqueId());
        },
      };
      return {
        get title() { return t('Income boost'); },
        get reward() { return t('×{multiplier} ring income', { multiplier }); },
        get detail() { return t('{minutes} min', { minutes }); },
        get duration() { return t('{minutes} min', { minutes }); },
        get description() {
          return t('×{multiplier} ring income for {minutes} min', { multiplier, minutes });
        },
        ...action,
      };
    },
  };
}

export class IncomeBoostButton {
  readonly root = new Container();
  private readonly face = new Container();
  private readonly setCountdown;
  private readonly setValue;
  private readonly runner;
  private readonly setRewardBadge;
  private readonly finger: TutorialFinger;
  private readonly input: HudInput;
  private shownSeconds = -1;
  private shownMultiplier = -1;
  private press = 1;
  private language = -1;

  constructor(private readonly source: BoostSource, kit: HudKit,
    private readonly ads: () => RewardedAds | undefined, private readonly open: (offer: RewardOffer, source?: Container) => void) {
    this.input = new HudInput(this.root);
    this.root.addChild(this.face);
    const tile = kit.offerTile(this.face, 'runner', 'after');
    this.runner = tile.icon;
    this.setRewardBadge = tile.setRewardBadge;
    this.setValue = tile.setValue;
    const countdown = this.root.addChild(new Container());
    countdown.y = -size - countdownHeight;
    this.setCountdown = kit.offerCountdown(countdown);
    this.finger = this.root.addChild(new TutorialFinger(kit));
  }

  get guidingTutorial() { return this.root.visible && !!this.source.tutorialSeconds; }

  get top() {
    const timerHeight = this.root.visible && this.shownSeconds > 0 ? countdownHeight : 0;
    return this.root.y - size / 2 - timerHeight;
  }

  layout(left: number, dockTop: number, visible: boolean) {
    this.root.visible = visible;
    this.root.position.set(left + size / 2, dockTop - size / 2);
    this.input.begin();
    if (!visible) {
      this.input.end();
      return;
    }
    const target = this.input.set('income-boost', { x: -size / 2, y: -size / 2, width: size, height: size }, {
      label: t(actionLabel),
      activate: source => {
        this.press = 0;
        this.open(this.source.offer(), source);
      },
    });
    if (this.source.tutorialSeconds) this.finger.includeInHitArea(target);
    this.input.end();
    this.shownSeconds = -1;
  }

  update(dt: number, hintsBlocked = false) {
    if (!this.root.visible) return;
    const reward = rewardAction(this.ads());
    const tutorial = !!this.source.tutorialSeconds;
    this.setRewardBadge(reward.icon, reward.tint, !tutorial);
    if (tutorial && (!hintsBlocked || this.finger.visible)) this.finger.pointAt(12, -15, dt);
    else this.finger.visible = false;
    if (this.press < 1) {
      this.press = Math.min(1, this.press + dt / .18);
      this.face.scale.set(1 - .07 * (1 - this.press) ** 2);
    }
    const remaining = this.source.secondsLeft;
    const seconds = Math.ceil(remaining);
    const multiplier = this.source.multiplier;
    if (this.shownMultiplier !== multiplier || this.language !== localeRevision()) {
      this.shownMultiplier = multiplier;
      this.setValue(t('{multiplier}×', { multiplier }));
    }
    if (seconds === this.shownSeconds && this.language === localeRevision()) return;
    this.language = localeRevision();
    this.shownSeconds = seconds;
    this.runner.tint = seconds > 0 ? orange : ink;
    const time = this.setCountdown(remaining, this.source.durationSeconds);
    this.input.describe('income-boost', seconds > 0 ? t('Open income boost options, {time} remaining', { time }) : t(actionLabel));
  }

  destroy() { this.input.destroy(); }
}
