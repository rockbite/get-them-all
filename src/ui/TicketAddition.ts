import { t } from '../localization';
import { Container } from 'pixi.js';
import type { BigNumber } from '../game-data/BigNumber';
import { formatRings } from '../game-data/formatAmount';
import type { TicketPackStore } from '../platform/billing/TicketPackStore';
import { ownedChip } from './boxes/ShopTile';
import { RingFlyout } from './RingFlyout';
import { inlineTicketPack } from '../game/boxes/TicketPacks';
import type { HudInput } from './HudInput';
import type { HudKit } from './HudKit';
import { drawOfferCard } from './OfferCard';
import { TicketCheckout } from './TicketCheckout';

/** Inline offers have no permanent ticket counter. Show the balance above the dialog during delivery. */
export class InlineTicketCheckout extends TicketCheckout {
  private presentation?: { root: Container; flight: RingFlyout; balance: ReturnType<typeof ownedChip> };
  private remaining = 0;
  private top = 0;

  constructor(store: TicketPackStore, private readonly kit: HudKit, private readonly overlay: Container,
    private readonly balance: () => BigNumber | undefined) { super(store); }

  buyInline(origin: Container) {
    return this.buy(inlineTicketPack, () => {
      if (!this.presentation) {
        const root = this.overlay.addChild(new Container({ label: 'Ticket purchase balance', eventMode: 'none' }));
        const balance = ownedChip(root, this.kit, 'ad-ticket', 6);
        const flight = new RingFlyout(this.kit, balance.icon, 'tickets');
        root.addChild(flight.root);
        this.presentation = { root, balance, flight };
      }
      const { root, balance, flight } = this.presentation;
      root.y = this.top;
      root.visible = true;
      const owned = this.balance();
      balance.set(owned ? t('Owned: {amount}', { amount: formatRings(owned) }) : '+' + formatRings(inlineTicketPack.amount));
      flight.play(origin, inlineTicketPack.amount);
      this.remaining = 2.5;
    });
  }

  update(dt: number, top: number) {
    this.top = top;
    if (!this.presentation || this.remaining <= 0) return;
    this.presentation.root.y = top;
    this.presentation.flight.update(dt);
    this.remaining -= dt;
    if (this.remaining <= 0) this.presentation.root.visible = false;
  }

  override close() {
    super.close();
    this.remaining = 0;
    if (this.presentation) {
      this.presentation.flight.clear();
      this.presentation.root.visible = false;
    }
  }
}

/**
 * The parent lays out this separate pack below its own face, in the same modal input scope. `inputX` is the card's
 * outer edge in the input root, which starts at the panel's edge. `artSize` overrides the ticket art's size.
 */
export function drawTicketAddition(kit: HudKit, parent: Container, input: HudInput, checkout: InlineTicketCheckout,
  left: number, y: number, width: number, blocked: boolean,
  { inputX = 0, artSize }: { inputX?: number; artSize?: number } = {}) {
  const amount = inlineTicketPack.amount.toIntegerString();
  const price = checkout.quote(inlineTicketPack);
  const caption = price ?? t(checkout.loading ? 'Loading price...' : 'Unavailable');
  // The tag reaches above the card, into the gap below the parent's face. The input root starts at the panel's edge.
  return drawOfferCard(kit, parent, input, left, inputX, y + 8, width, {
    tag: t('Skip ads everytime!'), art: 'ad-ticket', artSize, sparkles: true, title: '×' + amount, detail: t('Skip {amount} videos', { amount }),
    note: checkout.message || undefined,
    button: {
      key: 'buy-inline-tickets', caption, disabled: blocked || checkout.busy || !price,
      label: t('Buy {amount} ad tickets, {price}', { amount, price: caption }),
      activate: () => {
        const origin = input.get('buy-inline-tickets');
        if (origin) void checkout.buyInline(origin);
      },
    },
  });
}
