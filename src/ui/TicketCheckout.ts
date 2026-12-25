import { t, type Message } from '../localization';
import type { TicketPack } from '../game/boxes/TicketPacks';
import type { TicketPackStore } from '../platform/billing/TicketPackStore';
import { playResourceSound } from '../audio/ResourceSound';

/** One visible purchase surface. Ignore late price/result callbacks from an earlier visit. */
export class TicketCheckout {
  private prices = new Map<string, string>();
  private visit = 0;
  revision = 0;
  busy = false;
  loading = false;
  private status?: Message;
  private amount?: string;

  get message() { return this.status ? t(this.status, { amount: this.amount ?? '' }) : ''; }

  constructor(readonly store: TicketPackStore) {}

  open() {
    const visit = ++this.visit;
    this.prices.clear();
    this.status = undefined;
    this.loading = true;
    this.revision++;
    void this.store.prices().catch(() => new Map<string, string>()).then(prices => {
      if (visit !== this.visit) return;
      this.prices = prices;
      this.loading = false;
      this.revision++;
    });
  }

  close() {
    this.visit++;
    this.status = undefined;
  }

  quote(pack: TicketPack) { return this.prices.get(pack.productId); }

  async buy(pack: TicketPack, onPurchased?: () => void) {
    if (this.busy || !this.quote(pack)) return;
    const visit = this.visit;
    this.busy = true;
    this.amount = pack.amount.toIntegerString();
    this.status = 'Opening store…';
    this.revision++;
    try {
      const message = await this.store.buyMessage(pack);
      if (visit === this.visit) {
        this.status = message;
        if (message === '{amount} ad tickets added.') {
          if (onPurchased) onPurchased();
          else playResourceSound('tickets', 'collect');
        }
      }
    } catch {
      if (visit === this.visit) this.status = 'Store unavailable. Try again later.';
    } finally {
      this.busy = false;
      this.revision++;
    }
  }
}
