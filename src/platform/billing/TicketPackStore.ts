import { inlineTicketPack, shopTicketPacks } from '../../game/boxes/TicketPacks';
import type { GameSession } from '../../game/GameSession';
import type { BillingProduct } from './StoreBilling';
import { CurrencyPackStore, type PackCheckout } from './CurrencyPackStore';

export function ticketProducts(game: GameSession): BillingProduct[] {
  return [...shopTicketPacks, inlineTicketPack].map(({ productId, amount, listPriceUsd }) => ({
    productId, listPriceUsd, consumable: true, skuGroup: 'ad_tickets',
    async grant(transactionId) { return game.grantCurrencyPurchase(transactionId, 'adTickets', amount); },
  }));
}

export class TicketPackStore extends CurrencyPackStore {
  constructor(billing: PackCheckout) { super(billing, '{amount} ad tickets added.'); }
}
