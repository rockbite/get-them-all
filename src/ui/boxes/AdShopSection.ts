import { Container } from 'pixi.js';
import { BigNumber } from '../../game-data/BigNumber';
import { formatRings } from '../../game-data/formatAmount';
import { shopTicketPacks } from '../../game/boxes/TicketPacks';
import { localeRevision, t } from '../../localization';
import { inlineX } from '../../localization/direction';
import type { TicketPackStore } from '../../platform/billing/TicketPackStore';
import type { GameLabel } from '../GameLabel';
import { HudInput } from '../HudInput';
import { HudKit, ink, muted } from '../HudKit';
import { RingFlyout } from '../RingFlyout';
import { TicketCheckout } from '../TicketCheckout';
import type { ShopStatus } from './GemPackSection';
import { refreshCopy, refreshLabel } from './refreshCopy';
import { shopSectionHeading } from './RingShopSection';
import { ownedChip, shopCard } from './ShopTile';

// Figma: a pill heading with the ticket balance chip at its end, then three 114 by 142 pack cards.
const packWidth = 114, packHeight = 142, packX = (i: number) => 15 + i * 123;
const ticketPackArt = ['ad-ticket', 'ad-ticket-fan', 'ad-ticket-booklets'] as const;
const packTop = 42;

/** The ticket currency section sits directly above gem packs in both stores. */
export class AdShopSection {
  readonly height = packTop + packHeight + 20;
  private readonly packs: Container;
  private readonly checkout: TicketCheckout;
  private readonly packInput: HudInput;
  private readonly labels: {price: GameLabel; press(down: boolean): void}[] = [];
  private readonly balance;
  private readonly flight: RingFlyout;
  private readonly lastBalance = new BigNumber();
  private lastRevision = -1;
  private language = -1;

  constructor(parent: Container, private readonly page: Container, kit: HudKit, store: TicketPackStore,
    private readonly setStatus: ShopStatus, y: number, private readonly reveal: (y: number, height: number) => void,
    private readonly onPurchased?: () => void) {
    this.packs = parent.addChild(new Container());
    this.packInput = new HudInput(this.packs);
    this.packs.y = y;
    shopSectionHeading(this.packs, kit, 2, () => t('Ad tickets'), 132, undefined, 158);
    const owned = ownedChip(this.packs, kit, 'ad-ticket', 4);
    this.flight = new RingFlyout(kit, owned.icon, 'tickets');
    this.page.addChild(this.flight.root);
    let shown = false;
    this.balance = (amount: BigNumber | undefined, languageChanged: boolean) => {
      if (!amount || (!languageChanged && shown && this.lastBalance.compareTo(amount) === 0)) return;
      shown = true;
      this.lastBalance.set(amount);
      owned.set(t('Owned: {amount}', { amount: formatRings(amount) }));
    };
    this.checkout = new TicketCheckout(store);
    shopTicketPacks.forEach((pack, i) => {
      const card = this.packs.addChild(new Container());
      refreshCopy(card, () => { card.position.set(inlineX(390, packX(i), packWidth), packTop); });
      shopCard(card, kit, packWidth, packHeight);
      refreshLabel(kit.label(card, '', 57, 14, 17, ink, true, .5), () => t('Pack {number}', {number: i + 1}), 104);
      // The shadowless art fills its whole extent, so the taller fan and booklets stay clear of the title and count.
      kit.icon(card, ticketPackArt[i], 57, 49, [60, 54, 48][i], 0xffffff);
      kit.label(card, '×' + pack.amount.toIntegerString(), 57, 81, 15, ink, true, .5);
      const button = kit.dialogButton(card, 'buy', 10, 91, 94, 40, false);
      const price = kit.label(button.face, '', 57, 109, 17, button.color, true, .5);
      this.labels.push({price, press: button.press});
    });
    this.packs.addChild(this.packInput.root);
  }

  open() { this.checkout.open(); }
  close() { this.checkout.close(); this.flight.clear(); }

  update(dt: number, balance?: BigNumber) {
    this.flight.update(dt);
    const languageChanged = this.language !== localeRevision();
    this.language = localeRevision();
    this.balance(balance, languageChanged);
    const checkout = this.checkout;
    if (!languageChanged && this.lastRevision === checkout.revision) return;
    if (this.lastRevision !== checkout.revision && checkout.message) this.setStatus(() => checkout.message);
    this.lastRevision = checkout.revision;
    this.packInput.begin();
    shopTicketPacks.forEach((pack, i) => {
      const {price, press} = this.labels[i], quote = checkout.quote(pack);
      price.text = quote ?? (checkout.loading ? t('Loading…') : t('Unavailable'));
      price.scale.set(Math.min(1, 80 / Math.max(1, price.getLocalBounds().width)));
      price.tint = quote ? ink : muted;
      this.packInput.set(pack.productId, {x: inlineX(390, packX(i), packWidth), y: packTop, width: packWidth, height: packHeight}, {
        label: t('{amount} ad tickets, {price}', {amount: pack.amount.toIntegerString(), price: price.text}),
        disabled: !quote || checkout.busy, press, focus: () => this.reveal(this.packs.y + packTop, packHeight),
        activate: origin => { void checkout.buy(pack, () => {
          this.page.addChild(this.flight.root);
          this.flight.play(origin, pack.amount);
          this.reveal(this.packs.y, packTop + packHeight);
          this.onPurchased?.();
        }); },
      });
    });
    this.packInput.end();
  }

  destroy() { this.close(); this.packInput.destroy(); }
}
