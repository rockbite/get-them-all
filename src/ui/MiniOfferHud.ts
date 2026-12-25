import { twoLines } from './twoLines';
import { Container } from 'pixi.js';
import type { RvOffer } from '../analytics/RvFunnel';
import { miniRvOffer } from '../game/offers/CampaignRvOffers';
import type { RewardedAds, RewardedPlacement } from '../app/RewardedAds';
import { rewardPayload } from '../game/rewards/RewardPayload';
import { consumables } from '../game/rewards/Consumables';
import type { CampaignMiniOffers } from '../game/offers/CampaignMiniOffers';
import { miniOfferItem, type MiniQuote } from '../game/offers/MiniOfferPolicy';
import { localeRevision, t } from '../localization';
import { uniqueId } from '../platform/UniqueId';
import type { VideoOffer } from './AdBreakDialog';
import { HudInput } from './HudInput';
import type { HudKit } from './HudKit';
import { HudTile, tileSize } from './hud/HudTile';
import { formatEventTime } from '../lte/formatEventTime';

const iconSize = 34;

interface OfferSchedule<Q extends MiniQuote> {
  readonly state: { play: number; due: number };
  readonly active?: { quote: Q; remaining: number };
  tick(dt: number, canSee: boolean, adReady: boolean): void;
  pass(id: string): void;
}
type OpenOffer = (offer: VideoOffer, source?: Container) => void;
type Pay<Q> = (ads: RewardedAds, quote: Q) => Promise<'granted' | 'unavailable' | 'dismissed' | 'failed'>;

export class MiniOfferHud<Q extends MiniQuote = MiniQuote> {
  readonly root = new Container({ label: 'Mini offer' });
  private readonly input = new HudInput(this.root);
  private readonly tile: HudTile;
  private readonly icon;
  private second = -1;
  private progress = 0;
  private quote?: MiniQuote;
  private availableId?: string;
  private language = -1;
  private readonly reduced = window.matchMedia('(prefers-reduced-motion: reduce)');

  static campaign(offers: CampaignMiniOffers, kit: HudKit, ads: () => RewardedAds | undefined, open: OpenOffer) {
    return new MiniOfferHud(offers, kit, ads, open, 'mini-offer', async (provider, quote) => {
      const outcome = await provider.show('mini-offer', quote);
      if (outcome !== 'rewarded') return outcome;
      return offers.claim(quote, uniqueId(), 'rewarded_ad') ? 'granted' : 'failed';
    }, miniRvOffer);
  }

  private observeAvailable(quote: Q) {
    if (quote.id === this.availableId || !this.rvOffer) return;
    const provider = this.ads();
    if (provider?.observe) {
      provider.observe('available', this.rvOffer(quote));
      this.availableId = quote.id;
    }
  }

  constructor(private readonly offers: OfferSchedule<Q>, private readonly kit: HudKit, private readonly ads: () => RewardedAds | undefined,
    private readonly open: OpenOffer, private readonly placement: RewardedPlacement, private readonly pay: Pay<Q>,
    private readonly rvOffer?: (quote: Q) => RvOffer) {
    // HUD tile "Mini offer": an offer tile with the reward art, the video badge and its timer.
    const tile = this.tile = new HudTile(kit, 'offer');
    this.root.addChildAt(tile.root, 0);
    this.icon = tile.setIcon(consumables.superDoor.icon, iconSize, 24, 23);
    tile.setCorner('video');
    tile.setStatus({ kind: 'timer', text: '' });
    this.root.visible = false;
    this.input.set('mini-offer', { x: 0, y: 0, width: tileSize, height: tile.height }, {
      label: t('Mini offer'), press: down => { tile.root.y = down ? 2 : 0; },
      activate: source => { const active = this.offers.active; if (active) this.present(active.quote, source); },
    });
  }

  /** Whether the tile takes a slot in the left column. */
  get shown() { return this.root.visible; }
  get height() { return this.tile.height; }
  private x = 16;
  /** Places the tile in its column slot. It slides in from the left edge. */
  place(x: number, y: number) {
    this.x = x;
    this.root.y = y;
  }

  /** `room` is whether the tile's slot is free. Without it the offer waits out of sight with its clock stopped. */
  update(dt: number, enabled: boolean, room = true) {
    const { offers } = this;
    enabled &&= room;
    const due = !offers.active && offers.state.play + dt >= offers.state.due;
    offers.tick(dt, enabled, enabled && due && !!this.ads()?.isReady(this.placement));
    const active = offers.active;
    const shown = !!active && room;
    const target = shown ? 1 : 0;
    this.progress = this.reduced.matches ? target : shown ? Math.min(1, this.progress + dt / .3) : Math.max(0, this.progress - dt / .24);
    const eased = this.progress * this.progress * (3 - 2 * this.progress);
    this.root.visible = eased > 0;
    this.root.alpha = eased;
    this.root.x = this.x - (1 - eased) * (tileSize + this.x);
    this.root.interactiveChildren = enabled && !!active;
    if (active) {
      if (enabled && !document.hidden) this.observeAvailable(active.quote);
      if (active.quote !== this.quote || this.language !== localeRevision()) {
        this.quote = active.quote;
        this.language = localeRevision();
        const reward = rewardPayload(miniOfferItem(active.quote));
        // The shop ticket has a transparent border baked into its artwork; it draws 20% under its old 44.
        this.kit.setIcon(this.icon, reward.icon, active.quote.kind === 'doubleIncome' ? 35 : iconSize);
        this.second = -1;
        this.input.describe('mini-offer', t('{action}: {title}', { action: t('Mini offer'), title: active.quote.kind === 'gems' ? reward.label : reward.name }));
      }
      const second = Math.ceil(active.remaining);
      if (second !== this.second) {
        this.second = second;
        this.tile.setStatus({ kind: 'timer', text: formatEventTime(second) });
      }
    }
  }

  private present(quote: Q, source: Container) {
    const { offers } = this;
    const isActive = () => offers.active?.quote.id === quote.id;
    const payload = rewardPayload(miniOfferItem(quote));
    const payout = quote.kind === 'gems' ? { currency: 'gems' as const, amount: payload.quantity } : undefined;
    this.open({
      onOpened: () => {
        this.observeAvailable(quote);
        if (this.rvOffer) this.ads()?.observe?.('opened', this.rvOffer(quote));
      },
      get title() { return t('Mini offer'); },
      get reward() { return payout ? payload.label : payload.name; },
      icon: payload.icon, payout,
      detail: '',
      get description() {
        if (quote.kind === 'gems') return payload.description;
        const minutes = quote.seconds / 60;
        return quote.kind === 'superDoor' ? twoLines(t('Spin faster and vacuum the crowd into your door for {minutes} min.', { minutes }))
          : t('{minutes} min', { minutes });
      },
      isActive, isReady: () => isActive() && !!this.ads()?.isReady(this.placement),
      dismiss: () => offers.pass(quote.id),
      watch: async () => {
        const provider = this.ads();
        if (!isActive() || !provider?.isReady(this.placement)) return 'Reward unavailable. Try again shortly.';
        const outcome = await this.pay(provider, quote);
        if (outcome === 'dismissed') return 'Finish the video to collect the reward.';
        if (outcome === 'unavailable') return 'Reward unavailable. Try again shortly.';
        if (outcome === 'failed')
          return 'Could not collect the reward. Please try again.';
      },
    }, source);
  }

  destroy() { this.input.destroy(); this.root.destroy({ children: true }); }
}
