import { Container } from 'pixi.js';
import type { LteOfferAnalytics } from '../../analytics/LteAnalytics';
import { localeRevision, t } from '../../localization';
import type { EventEconomy } from '../../lte/economy/EventEconomy';
import type { OfferSummary } from '../../lte/economy/EventOffers';
import { formatEventTime } from '../../lte/formatEventTime';
import type { EventOfferStore } from '../../platform/billing/EventOfferStore';
import { HudInput } from '../HudInput';
import { ink, type HudKit } from '../HudKit';
import { HudTile, tileSize } from '../hud/HudTile';
import { offerPages, offerSlot, offerHeight, offerWidth } from './eventDockLayout';
import type { EventOfferPage } from './EventOfferPage';
import { drawOfferBag, offerBag } from './offerBagArt';
import { offerStation, offerTitle } from './offerCopy';

const packEmblems: Record<string, string> = { bus: 'bus', ferry: 'ferry', starship: 'quest-starship', disc: 'quest-station-disc' };

interface Timer {
  id: string;
  title: string;
  expires: number;
  tile: HudTile;
  text: string;
}

export class EventOfferHud {
  readonly root = new Container({ label: 'Timed event offers' });
  private readonly face = this.root.addChild(new Container());
  private readonly input = new HudInput(this.root);
  private timers: Timer[] = [];
  private occupiedSlots = 0;
  private pageIndex = 0;
  private nextCheck = 0;
  private key = '';
  private room = Infinity;
  private clockSecond = -1;

  constructor(private kit: HudKit, private economy: EventEconomy, private page: EventOfferPage,
    private now: () => number, private preview: boolean, private store?: EventOfferStore, private analytics?: LteOfferAnalytics) {}

  /** `room` is how many slots the left column has free for the offers, the pager and the closing sale. */
  refresh(allowAutoOpen: boolean, room = Infinity) {
    const now = this.now();
    if (now < this.nextCheck && room === this.room) return;
    this.room = room;
    this.nextCheck = now + 250;
    const eligible = this.economy.contextualOffers();
    if (eligible.some(o => o.storeReference)) void this.store?.refreshPrices(now);
    // All unclaimed packs are reachable via the pager or sale tile, even when several share one tile.
    const canObserve = this.analytics && allowAutoOpen && !document.hidden && this.analytics.canObserveOffers?.() !== false;
    const offers: OfferSummary[] = [];
    for (const offer of eligible) {
      const quote = offer.storeReference ? this.store?.quote(this.economy, offer) : undefined;
      if (canObserve && offer.purchase !== 'test' && (offer.gems || quote))
        this.analytics?.offerAvailable(offer, quote?.productId);
      if (!offer.closing && (this.preview || offer.showWithoutQuote || offer.purchase !== 'unavailable' || quote))
        offers.push(offer);
    }
    const closingEnd = this.economy.closingOffersEnd();
    const opening = allowAutoOpen && offers.find(o => o.autoOpen);
    if (opening) this.page.show(opening.id);
    // On a short screen the pages shrink so the column stays under the balloon offer.
    const { size, closingPaged } = offerPages(room, offers.length, closingEnd !== null);
    const pages = Math.ceil((offers.length + (closingPaged ? 1 : 0)) / size);
    this.pageIndex = Math.min(this.pageIndex, Math.max(0, pages - 1));
    const visible = offers.slice(this.pageIndex * size, (this.pageIndex + 1) * size);
    // A paged closing sale is the last page.
    const salePage = closingPaged && this.pageIndex === pages - 1;
    const key = [localeRevision(), this.pageIndex, pages, closingEnd, closingPaged, ...visible.map(o => [o.id, o.expiresAtMs, o.presentation, o.valueMultiplier].join(':'))].join('/');
    if (key === this.key) return;
    this.key = key;
    this.clockSecond = -1;
    this.face.removeChildren().forEach(c => c.destroy({ children: true }));
    this.input.begin();
    this.timers = visible.map((offer, index) => this.tile(index, offer.expiresAtMs, offer));
    if (salePage && closingEnd !== null) this.timers.push(this.tile(visible.length, closingEnd));
    this.occupiedSlots = this.timers.length;
    if (pages > 1) {
      const { x, y } = offerSlot(this.occupiedSlots);
      this.occupiedSlots++;
      // The offer pager takes the next slot as a plain tile with a Count pill: "1 / 2" under the arrow.
      const pager = new HudTile(this.kit, 'plain', { alias: 'arrow-right', extent: 16, y: 20, tint: ink });
      this.face.addChild(pager.root).position.set(x, y);
      pager.setInner({ kind: 'count', text: (this.pageIndex + 1) + ' / ' + pages });
      this.input.set('more-promos', { x, y, width: tileSize, height: tileSize }, {
        label: t('Next offers'), activate: () => { this.pageIndex = (this.pageIndex + 1) % pages; this.nextCheck = 0; },
      });
    }
    if (closingEnd !== null && !closingPaged) {
      // The closing sale takes the next free slot in the left column.
      this.timers.push(this.tile(this.occupiedSlots, closingEnd));
      this.occupiedSlots++;
    }
    this.input.end();
  }

  /** HUD tile "Offer pack": an offer tile with the bag art, sparkles, its name over the timer and a tilted sale tag. */
  private tile(index: number, expires: number, offer?: OfferSummary): Timer {
    const { x, y } = offerSlot(index);
    const tile = new HudTile(this.kit, 'offer');
    this.face.addChild(tile.root).position.set(x, y);
    const station = offer && offerStation(this.economy, offer);
    const kind = station?.type;
    // Figma "Missing gameplay artwork": every offer shows its bag, with the station, stage or sale mark on a label on its front.
    const emblem = kind ? station?.emblem ?? packEmblems[kind] ?? 'evac-' + kind : offer ? 'event-stage' : 'clock';
    drawOfferBag(this.kit, tile.artLayer(), offerBag(kind), emblem, tileSize / 2, 20, 32);
    const caption = !offer ? t('Event Sale') : station?.busCrew ? t('Bus crew') : station ? station.name
      : offer.milestoneIndex >= 0 ? t('Stage {stage}', { stage: offer.milestoneIndex + 1 }) : t('Event pack');
    tile.setStatus({ kind: 'timer', text: '' });
    tile.setName(caption);
    let title = offer ? offerTitle(this.economy, offer) : t('Event Sale');
    if (offer && Number.isFinite(offer.valueMultiplier) && offer.valueMultiplier > 1) {
      tile.setSale(t('{multiplier}×', { multiplier: offer.valueMultiplier }));
      title += ', ' + t('{multiplier}× value', { multiplier: offer.valueMultiplier });
    }
    const id = offer ? 'promo-' + offer.id : 'promo-event-sale';
    this.input.set(id, { x, y, width: offerWidth, height: offerHeight }, {
      label: title,
      press: down => { tile.root.y = y + (down ? 2 : 0); },
      activate: () => {
        if (offer) this.page.show(offer.id);
        else this.page.showClosing();
        this.nextCheck = 0;
      },
    });
    return { id, title, tile, text: '', expires };
  }

  get slotCount() {
    return this.occupiedSlots;
  }

  update(y: number) {
    this.root.visible = this.timers.length > 0;
    this.root.y = y;
    if (!this.root.visible) return;
    const now = this.now();
    const second = Math.floor(now / 1000);
    if (second === this.clockSecond) return;
    this.clockSecond = second;
    for (const timer of this.timers) {
      const text = formatEventTime((timer.expires - now) / 1000);
      if (timer.text === text) continue;
      timer.text = text;
      timer.tile.setStatus({ kind: 'timer', text });
      this.input.describe(timer.id, timer.title + ', ' + text);
    }
  }

  destroy() { this.input.destroy(); this.root.destroy({ children: true }); }
}
