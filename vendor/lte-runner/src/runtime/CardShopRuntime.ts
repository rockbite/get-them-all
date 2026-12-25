import BigNumber from "./LteBigNumber";
import { compileRawhide, type CompiledRawhideExpression } from "./rawhide";
import { nonNegativeDecimal } from "./runtimeValues";
import type { LteBalance, LteCardShopCurrency } from "./types";

export type CardShopRandom = () => number;

export interface CardShopSnapshot {
  version: 1;
  secondsRemaining: number;
  offers: Array<{ assetId: string; numberPurchased: number }>;
}

export interface CardShopSnapshotSource {
  snapshot(): CardShopSnapshot;
}

export interface CardShopOffer {
  assetId: string;
  rarity: number;
  currency: LteCardShopCurrency;
  cost: BigNumber;
  numberPurchased: number;
}

export interface CardShopPurchase extends CardShopOffer {
  quantity: 1;
}

export interface CardShopHost {
  isCardEligible(assetId: string): boolean;
  getCurrency(currency: LteCardShopCurrency): BigNumber;
  spendCurrency(currency: LteCardShopCurrency, amount: BigNumber): void;
  grantCard(assetId: string): void;
  recordPurchase(currency: LteCardShopCurrency, amount: BigNumber): void;
}

interface OfferState {
  assetId: string;
  numberPurchased: number;
}

interface CardDefinition {
  rarity: number;
  cost: CompiledRawhideExpression;
  currency: LteCardShopCurrency;
  requiresUnlockedStation?: boolean;
}

/** Uniform rotating card stock with separate per-card, per-refresh prices. */
export class CardShopRuntime {
  secondsRemaining: number;

  private readonly definitions = new Map<string, CardDefinition>();
  private readonly offerStates: OfferState[] = [];
  private readonly resetIntervalSeconds: number;
  private readonly offerSlots: number;

  constructor(
    private readonly balance: LteBalance,
    private readonly host: CardShopHost,
    private readonly random: CardShopRandom = Math.random,
  ) {
    this.resetIntervalSeconds = balance.settings.cardResetIntervalSeconds;
    this.offerSlots = balance.settings.cardShop.offerSlots;
    this.secondsRemaining = this.resetIntervalSeconds;

    const managerPrices = balance.settings.cardShop.managerCards;
    if (managerPrices) {
      const globalOrAutomation = compileRawhide("card-shop:global-or-automation", managerPrices.globalOrAutomation);
      const other = compileRawhide("card-shop:other-manager", managerPrices.other);
      const automators = new Set(balance.businesses.map(business => business.active.requiredCharacterId));
      for (const character of balance.characters) {
        this.definitions.set(character.id, {
          rarity: character.rarity,
          cost: character.businessInfluence === 2 || automators.has(character.id) ? globalOrAutomation : other,
          currency: "soft",
        });
      }
      if (balance.settings.cardShop.renovationCards !== undefined) {
        const renovation = compileRawhide("card-shop:renovation", balance.settings.cardShop.renovationCards);
        for (const business of balance.businesses) {
          this.definitions.set(business.id, {
            rarity: business.rarity, cost: renovation, currency: "soft", requiresUnlockedStation: true,
          });
        }
      }
      return;
    }

    const costsByRarity = new Map(balance.settings.cardShop.costs.map((cost) => [
      cost.rarity,
      {
        currency: cost.currency,
        expression: compileRawhide(`card-shop:rarity-${cost.rarity}`, cost.expression),
      },
    ]));
    const assetRarities = new Map<string, number>();
    for (const business of balance.businesses) assetRarities.set(business.id, business.rarity);
    for (const character of balance.characters) assetRarities.set(character.id, character.rarity);
    for (const costume of balance.costumes) assetRarities.set(costume.id, costume.rarity);

    for (const assetId of balance.season.storeCardIds) {
      const rarity = assetRarities.get(assetId);
      const cost = rarity === undefined ? undefined : costsByRarity.get(rarity);
      if (rarity === undefined || !cost) {
        throw new Error(`Card shop asset '${assetId}' has no rarity cost definition.`);
      }
      this.definitions.set(assetId, { rarity, cost: cost.expression, currency: cost.currency });
    }
  }

  getOffers(): readonly CardShopOffer[] {
    return this.offerStates.map((offer) => this.publicOffer(offer));
  }

  purchasesInCurrentRotation(assetId: string): number | undefined {
    return this.offerStates.find(offer => offer.assetId === assetId)?.numberPurchased;
  }

  /** Quote successive copies from the visible row without advancing stock or drawing a new rotation. */
  quoteCopies(assetId: string, count: number): readonly CardShopOffer[] {
    const state = this.offerStates.find(offer => offer.assetId === assetId);
    if (!state) return [];
    return Array.from({ length: count }, (_, offset) =>
      this.publicOffer({ assetId, numberPurchased: state.numberPurchased + offset }));
  }

  purchase(assetId: string): CardShopPurchase | null {
    const state = this.offerStates.find((offer) => offer.assetId === assetId);
    if (!state) throw new Error(`Card '${assetId}' is not in the current shop stock.`);
    const offer = this.publicOffer(state);
    if (this.host.getCurrency(offer.currency).isLessThan(offer.cost)) return null;
    this.host.spendCurrency(offer.currency, offer.cost);
    this.host.grantCard(assetId);
    this.host.recordPurchase(offer.currency, offer.cost);
    state.numberPurchased += 1;
    return { ...offer, quantity: 1 };
  }

  tick(deltaSeconds: number): boolean {
    if (!Number.isFinite(deltaSeconds) || deltaSeconds < 0) {
      throw new Error("Card shop tick delta must be a finite non-negative number.");
    }
    if (deltaSeconds < this.secondsRemaining) {
      this.secondsRemaining -= deltaSeconds;
      return false;
    }
    const overflow = deltaSeconds - this.secondsRemaining;
    this.refresh();
    this.secondsRemaining = this.resetIntervalSeconds - (overflow % this.resetIntervalSeconds);
    return true;
  }

  reset(): void {
    this.refresh();
    this.secondsRemaining = this.resetIntervalSeconds;
  }

  snapshot(): CardShopSnapshot {
    return {
      version: 1,
      secondsRemaining: this.secondsRemaining,
      offers: this.offerStates.map((offer) => ({ ...offer })),
    };
  }

  restore(snapshot: unknown, elapsedEventSeconds = 0): void {
    if (!snapshot || typeof snapshot !== "object" || Array.isArray(snapshot)) {
      throw new Error("LTE card shop save must be an object.");
    }
    const saved = snapshot as Partial<CardShopSnapshot>;
    if (saved.version !== 1) throw new Error("LTE card shop save has an unsupported version.");
    const secondsRemaining = saved.secondsRemaining;
    if (typeof secondsRemaining !== "number" || !Number.isFinite(secondsRemaining) || secondsRemaining <= 0 || secondsRemaining > this.resetIntervalSeconds) {
      throw new Error("LTE card shop save has an invalid refresh timer.");
    }
    if (!Array.isArray(saved.offers) || saved.offers.length > this.offerSlots) {
      throw new Error("LTE card shop save has invalid offers.");
    }

    const restored: OfferState[] = [];
    const seen = new Set<string>();
    for (const row of saved.offers) {
      const assetId = row?.assetId;
      // Keep already-issued stock valid; the station unlock gate applies to the next draw.
      if (typeof assetId !== "string" || !this.definitions.has(assetId) || !this.isEligible(assetId)) {
        throw new Error(`LTE card shop save contains ineligible card '${assetId ?? "missing"}'.`);
      }
      if (seen.has(assetId)) throw new Error(`LTE card shop save repeats card '${assetId}'.`);
      if (!Number.isSafeInteger(row.numberPurchased) || row.numberPurchased < 0) {
        throw new Error(`LTE card shop save has invalid purchases for '${assetId}'.`);
      }
      seen.add(assetId);
      restored.push({ assetId, numberPurchased: row.numberPurchased });
    }

    this.offerStates.length = 0;
    this.offerStates.push(...restored);
    this.secondsRemaining = secondsRemaining;
    this.tick(elapsedEventSeconds);
  }

  private refresh(): void {
    const candidates = this.balance.season.storeCardIds.filter((assetId) => {
      const definition = this.requiredDefinition(assetId);
      if (definition.requiresUnlockedStation && !this.host.isCardEligible(assetId)) return false;
      return this.isEligible(assetId) && !(
        this.balance.season.filterEpicCardsFromStore && definition.rarity === 2
      );
    });
    for (let index = candidates.length - 1; index > 0; index -= 1) {
      const random = this.random();
      if (!Number.isFinite(random) || random < 0 || random >= 1) {
        throw new Error("Card shop random source must return a number in [0, 1).");
      }
      const swapIndex = Math.floor(random * (index + 1));
      [candidates[index], candidates[swapIndex]] = [candidates[swapIndex], candidates[index]];
    }
    this.offerStates.length = 0;
    for (const assetId of candidates.slice(0, this.offerSlots)) {
      this.offerStates.push({ assetId, numberPurchased: 0 });
    }
  }

  private publicOffer(state: OfferState): CardShopOffer {
    const definition = this.requiredDefinition(state.assetId);
    const cost = nonNegativeDecimal(
      definition.cost.evaluate({ numberPurchased: state.numberPurchased }),
      `card shop '${state.assetId}' cost`,
    );
    if (!cost.isInteger() || !cost.isGreaterThan(0)) {
      throw new Error(`Card shop '${state.assetId}' cost must be a positive integer.`);
    }
    return {
      assetId: state.assetId,
      rarity: definition.rarity,
      currency: definition.currency,
      cost,
      numberPurchased: state.numberPurchased,
    };
  }

  private requiredDefinition(assetId: string): CardDefinition {
    const definition = this.definitions.get(assetId);
    if (!definition) throw new Error(`Card shop has no definition for '${assetId}'.`);
    return definition;
  }

  private isEligible(assetId: string): boolean {
    return this.balance.settings.cardShop.managerCards !== undefined || this.host.isCardEligible(assetId);
  }
}
