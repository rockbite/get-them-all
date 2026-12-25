import { localeRevision, t } from '../localization';
import { gameTime } from '#rules/GameActivity';
import { Container } from 'pixi.js';
import type { RewardedAds } from '../app/RewardedAds';
import type { RvOffer } from '../analytics/RvFunnel';
import { balloonRvOffer } from '../game/offers/CampaignRvOffers';
import type { BalloonCurrency } from '../game/session/BalloonOffer';
import type { GameSession } from '#rules/GameSession';
import type { BigNumber } from '../game-data/BigNumber';
import { formatRings } from '../game-data/formatAmount';
import { uniqueId } from '../platform/UniqueId';
import type { VideoOffer } from './AdBreakDialog';
import { rewardAction } from './RewardAction';
import { HudModal } from './HudModal';
import { HudInput } from './HudInput';
import type { HudKit } from './HudKit';
import { hudColumns } from './hud/hudColumns';
import { balloonOfferTile, balloonTileBounds, balloonTileCapsuleLeft, balloonTileDrop } from './BalloonOfferTile';
import { haykBalloonEnabled } from '../experiments/hayk-balloon/HaykBalloonExperiment';
import { haykBalloonDialog } from '../experiments/hayk-balloon/HaykBalloonDialog';

interface BalloonSource {
  readonly world: { readonly balloonOfferVisible: boolean };
  readonly balloonCurrency?: BalloonCurrency;
  readonly balloonOfferAmount?: BigNumber;
  openBalloonOffer(until: number): BigNumber | undefined;
  readonly balloonOfferUntil: number;
  readonly balloonOfferSeconds: number;
}
type OpenVideo = (offer: VideoOffer, source?: Container) => void;
type BalloonPayment = (ads: RewardedAds, amount: BigNumber, until: number, currency: BalloonCurrency) => Promise<'granted' | 'dismissed' | 'unavailable' | 'failed'>;

export class BalloonOfferButton {
  readonly root = new Container();
  private readonly face = this.root.addChild(new Container());
  private readonly input: HudInput;
  private readonly tile;
  private readonly centerX: number;
  private reveal = 0;
  /** When the offer on the button ends. An offer is known by it. 0 is no offer. */
  private until = -1;
  private shownUntil = 0;
  private availableUntil = 0;
  private disposed = false;
  private top = 0;
  private language = -1;
  private displayedAmount?: BigNumber;

  static campaign(game: GameSession, kit: HudKit, ads: () => RewardedAds | undefined, open: OpenVideo) {
    const button: BalloonOfferButton = new BalloonOfferButton(game, kit, ads, open, 'balloon-offer', async (provider, amount, until, currency) => {
      const result = await provider.show('balloon-offer', amount);
      if (result !== 'rewarded') return result;
      return button.disposed || game.grantBalloonOfferAd(uniqueId(), amount, undefined, until, currency) ? 'granted' : 'failed';
    }, haykBalloonEnabled(game.data), undefined, balloonRvOffer);
    return button;
  }

  constructor(private readonly game: BalloonSource, kit: HudKit,
    private readonly ads: () => RewardedAds | undefined, private readonly open: OpenVideo,
    private readonly placement: 'balloon-offer' | 'event-balloon', private readonly pay: BalloonPayment,
    private readonly treatment = false, private readonly finalizeOnDisplay = treatment,
    private readonly rvOffer?: (until: number, currency: BalloonCurrency) => RvOffer) {
    // Line the capsule up with the left tile column, in the campaign and in events (docs/hud-widget-rules.md).
    const capsuleLeft = hudColumns.left;
    this.centerX = capsuleLeft - balloonTileCapsuleLeft;
    this.input = new HudInput(this.root);
    this.tile = balloonOfferTile(kit, this.face);
    this.root.visible = false;
  }

  layout(top: number, minimumY = 0) {
    const y = Math.max(top + 145, minimumY);
    if (this.top === y) return;
    this.top = y;
    this.until = -1;
  }

  private observeAvailable(until: number) {
    if (this.availableUntil === until || !this.rvOffer) return;
    const provider = this.ads();
    if (provider?.observe) {
      provider.observe('available', this.rvOffer(until, this.game.balloonCurrency ?? 'rings'));
      this.availableUntil = until;
    }
  }

  update(dt: number, canSee = true) {
    let amount = this.game.world.balloonOfferVisible ? this.game.balloonOfferAmount : undefined;
    const pendingUntil = amount ? this.game.balloonOfferUntil : 0;
    // Lock display-priced offers when the flight reaches the HUD.
    if (this.finalizeOnDisplay && amount && pendingUntil !== this.shownUntil && !HudModal.fullscreenActive) {
      amount = this.game.openBalloonOffer(pendingUntil);
      if (amount) this.shownUntil = pendingUntil;
    }
    const until = amount ? this.game.balloonOfferUntil : 0;
    if (until) {
      if (canSee && !HudModal.active && !document.hidden) this.observeAvailable(until);
      const reward = rewardAction(this.ads());
      this.tile.setRewardBadge(reward.icon, reward.tint);
    }
    if (until) this.tile.setCountdown((until - gameTime()) / 1000);
    const reveal = until ? Math.min(1, this.reveal + dt / .32) : Math.max(0, this.reveal - dt / .24);
    if (reveal !== this.reveal) {
      this.reveal = reveal;
      const eased = reveal * reveal * (3 - 2 * reveal);
      this.root.alpha = eased;
      this.root.x = this.centerX - (balloonTileBounds.right - balloonTileBounds.left) * .65 * (1 - eased);
    }
    this.root.visible = reveal > 0;
    if (this.root.visible) this.tile.animate(dt);
    if (until && reveal === 0) return;
    const y = this.top + balloonTileDrop;
    if (amount === this.displayedAmount && until === this.until && y === this.root.y && this.language === localeRevision()) return;
    this.displayedAmount = amount;
    this.language = localeRevision();
    this.root.y = y;
    this.until = until;
    this.input.begin();
    if (!amount) {
      this.input.end();
      this.face.scale.set(1);
      return;
    }
    const quote = formatRings(amount);
    const gems = this.game.balloonCurrency === 'gems';
    this.tile.setValue(quote, gems ? 'gem' : 'ring');
    const { left, top, right, bottom } = balloonTileBounds;
    this.input.set('balloon-offer', { x: left, y: top, width: right - left, height: bottom - top }, {
      label: gems ? t('Collect {reward} from this balloon.', { reward: t('{amount} gems', { amount: quote }) })
        : t('Open Balloon offer for {amount} rings', { amount: quote }),
      press: down => { this.face.scale.set(down ? .93 : 1); },
      activate: source => { if (this.game.balloonOfferAmount) this.openOffer(until, source); },
    });
    this.input.end();
  }

  openOffer(offerUntil: number, source?: Container) {
    const amount = this.game.openBalloonOffer(offerUntil);
    if (!amount) return;
    const currency = this.game.balloonCurrency ?? 'rings';
    const copy = this.treatment && currency === 'rings' ? haykBalloonDialog : undefined;
    const isActive = () => offerUntil === this.game.balloonOfferUntil;
    const reward = () => {
      const text = formatRings(amount);
      return t(currency === 'gems' ? '{amount} gems' : text === '1' ? '{amount} ring' : '{amount} rings', { amount: text });
    };
    this.open({
      onOpened: () => {
        // The world balloon can be tapped before the first HUD update for the flight.
        this.observeAvailable(offerUntil);
        if (this.rvOffer) this.ads()?.observe?.('opened', this.rvOffer(offerUntil, currency));
      },
      get title() { return t('Balloon offer'); },
      get reward() { return reward(); },
      icon: currency === 'gems' ? 'gem' : 'ring',
      hero: copy ? undefined : 'balloon',
      payout: { currency, amount },
      get detail() { return t('Balloon delivery'); },
      get description() { return copy?.description ?? t('Collect {reward} from this balloon.', { reward: reward() }); },
      get descriptionParts() { return copy?.descriptionParts; },
      get watchLabel() { return copy?.watchLabel; },
      isActive, isReady: () => isActive() && !!this.ads()?.isReady(this.placement),
      watch: async () => {
        if (!isActive()) return 'This balloon has departed.';
        const ads = this.ads();
        if (!ads?.isReady(this.placement)) return 'Reward unavailable. Try again shortly.';
        const result = await this.pay(ads, amount, offerUntil, currency);
        if (result === 'dismissed') return currency === 'gems' ? 'Finish the video to collect the reward.' : 'Finish the video to collect your rings.';
        if (result === 'unavailable') return 'Reward unavailable. Try again shortly.';
        if (result === 'failed') {
          return 'Could not collect the reward. Please try again.';
        }
      },
    }, source);
  }

  destroy() { this.disposed = true; this.input.destroy(); }
}
