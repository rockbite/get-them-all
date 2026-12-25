import type { GameSession } from '../GameSession';

export function canAffordUpgrade(game: Pick<GameSession, 'run' | 'wallet' | 'data'>, id: string) {
  const price = game.run.upgradePrice(id);
  return game.run.upgradeCurrency(id) === 'gems'
    ? game.data.gems.compareTo(price) >= 0 : game.wallet.canAfford(price);
}
