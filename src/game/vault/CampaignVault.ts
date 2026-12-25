import { BigNumber } from '../../game-data/BigNumber';
import type { GameAnalytics } from '../../analytics/GameAnalytics';
import type { GameSession } from '../GameSession';
import { vaultEnabled } from './VaultFeature';
import { rankEffect, vaultCards, vaultPrice, type VaultId, type VaultMultiplierOrChance } from './VaultCatalog';

export class CampaignVault {
  constructor(private readonly game: GameSession, private readonly telemetry: GameAnalytics, private readonly requireCurrent: () => void) {}

  get enabled() { return vaultEnabled(this.game.data); }
  get available() {
    const { game } = this;
    if (game.suspended || game.levelFinished) return false;
    const reached = game.data.location > 0 || game.levelIndex > 3 || (game.levelIndex === 3 && game.run.stationLevels[1] > 0);
    return reached && this.enabled;
  }

  rank(id: VaultId) { return this.game.data.vaultRanks[id] ?? 0; }
  effect(id: VaultMultiplierOrChance) {
    const rank = this.rank(id);
    return rankEffect(id, rank && this.enabled ? rank : 0);
  }
  get next() { return vaultCards.find(card => !this.rank(card.id))?.id; }

  price(id: VaultId) {
    const rank = this.rank(id);
    if (!rank && id !== this.next) return;
    return vaultPrice(id, rank);
  }

  buy(id: VaultId) {
    if (!this.available) return false;
    const { game } = this;
    const { data } = game;
    const price = this.price(id);
    if (!price || data.gems.compareTo(price) < 0) return false;

    this.requireCurrent();
    const previousGems = data.gems, previousRanks = data.vaultRanks, pending = data.analytics.pending.length;
    const rank = this.rank(id) + 1;
    data.vaultRanks = { ...previousRanks, [id]: rank };
    data.gems = new BigNumber().set(previousGems).sub(price).round();
    try {
      this.telemetry.record('vault_purchase', { action: rank === 1 ? 'unlock' : 'upgrade', item_id: id, rank,
        price_currency: 'gems', price: price.toSaveString(), gems_remaining: data.gems.toSaveString() });
      this.telemetry.gems('sink', 'upgrade', 'vault_' + id, price);
      game.flush();
    } catch (error) {
      data.gems = previousGems;
      data.vaultRanks = previousRanks;
      data.analytics.pending.length = pending;
      throw error;
    }
    game.upgradeRevision++;
    game.revision++;
    return true;
  }
}
