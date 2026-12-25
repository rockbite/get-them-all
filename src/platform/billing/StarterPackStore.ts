import { gemPacks } from '../../game/boxes/GemPacks';
import { premiumStarterPack, starterPack, type StarterPackChoice } from '../../game/boxes/StarterPack';
import type { GameSession } from '../../game/GameSession';
import type { Message } from '../../localization';
import { premiumStarterEligible, premiumStarterEnabled } from '../../remote-config/PremiumStarterPack';
import type { PackCheckout } from './CurrencyPackStore';
import { StoreError } from './StoreAdapter';
import type { BillingProduct } from './StoreBilling';

export function starterPackProduct(game: GameSession, premium = false): BillingProduct {
  const pack = premium ? premiumStarterPack : starterPack;
  return {
    productId: pack.productId, skuGroup: 'starter_pack', listPriceUsd: pack.priceUsd, consumable: false,
    owned: () => !!(premium ? game.data.premiumStarterReceipt : game.data.starterPackReceipt),
    async grant(id, _test, _contextId, origin) { return game.grantStarterPack(id, premium, origin); },
  };
}

export class StarterPackStore {
  price?: string;
  premiumPrice?: string;
  gemPrice?: string;
  busy = false;
  private refreshAt = 0;
  constructor(
    private readonly checkout: NonNullable<PackCheckout>,
    private readonly game: GameSession,
    private readonly country: () => string | undefined = () => undefined,
  ) {}

  get canOfferChoice() {
    return !!this.price && !!this.premiumPrice && premiumStarterEligible(this.country());
  }

  private variantAt(now: number): StarterPackChoice {
    const data = this.game.data;
    if (data.premiumStarterReceipt) return 'premium';
    if (data.starterPackReceipt || !data.starterPackChoice || now >= (data.premiumStarterEndsAt ?? 0) ||
        !premiumStarterEligible(this.country())) return 'classic';
    return data.starterPackChoice;
  }

  get variant() { return this.variantAt(Date.now()); }

  private deadline(variant: StarterPackChoice) {
    const data = this.game.data;
    return (variant === 'classic' ? data.starterPackEndsAt : data.premiumStarterEndsAt) ?? 0;
  }

  get endsAt() { return this.deadline(this.variant); }

  choose(choice: 'classic' | 'premium') {
    if (this.busy || this.variant !== 'undecided' || !this.price || !this.premiumPrice) return false;
    return this.game.inventory.chooseStarterPack(choice, Date.now());
  }

  refresh(now: number) {
    if (now < this.refreshAt || (this.price && (!premiumStarterEnabled() || this.premiumPrice))) return;
    this.refreshAt = now + 60_000;
    void this.checkout.prices().then(products => {
      this.price = products.find(p => p.productId === starterPack.productId)?.priceLabel;
      this.premiumPrice = products.find(p => p.productId === premiumStarterPack.productId)?.priceLabel;
      this.gemPrice = products.find(p => p.productId === gemPacks[0].productId)?.priceLabel;
    }).catch(() => { /* Retry when the store can supply localized quotes. */ });
  }

  async buy(displayedVariant: 'classic' | 'premium'): Promise<Message | undefined> {
    const { data } = this.game;
    const now = Date.now(), variant = this.variantAt(now), premium = variant === 'premium';
    if (this.busy || data.starterPackReceipt || data.premiumStarterReceipt || variant !== displayedVariant ||
      !(premium ? this.premiumPrice : this.price) || now >= this.deadline(variant))
      return 'Store unavailable. Try again later.';
    this.busy = true;
    try {
      const product = premium ? premiumStarterPack : starterPack;
      if (await this.checkout.buy(product.productId, true) || (premium ? data.premiumStarterReceipt : data.starterPackReceipt)) return;
      return 'Waiting for purchase confirmation.';
    } catch (error) {
      if (premium ? data.premiumStarterReceipt : data.starterPackReceipt) return;
      if (error instanceof StoreError && error.code === 'cancelled') return 'Purchase cancelled.';
      if (error instanceof StoreError && error.code === 'pending') return 'Waiting for purchase confirmation.';
      return 'Purchase unconfirmed. Try again later.';
    } finally {
      this.busy = false;
    }
  }
}
