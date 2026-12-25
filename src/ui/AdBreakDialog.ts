import { TutorialFinger } from './TutorialFinger';
import { inlineX, rightToLeft } from '../localization/direction';
import { wrapToFit } from './twoLines';
import { localeRevision, t, type Message } from '../localization';
import { Container, Graphics, type Sprite } from 'pixi.js';
import { drawWash } from './boxes/ShopTile';
import type { BalloonCurrency } from '../game/session/BalloonOffer';
import type { BigNumber } from '../game-data/BigNumber';
import type { RewardedAds } from '../app/RewardedAds';
import type { TicketPackStore } from '../platform/billing/TicketPackStore';
import { rewardAction } from './RewardAction';
import { drawTicketAddition, InlineTicketCheckout } from './TicketAddition';
import { HudDialog } from './HudDialog';
import { adPanelWidth, drawAdBreakChoice, fitAdLabel } from './AdBreakChoice';
import { adBreakOfferWidth, drawAdBreakOffer } from './AdBreakOfferPanel';
import { dialogTitleY, HudKit, ink, muted, placeInline } from './HudKit';
import {
  buttonHeight, buttonWidth, buttonX, cardWidth, cardX, centreX, closeX, detailCard, detailHeight, detailWell, detailWidth, detailY, heroGlow, heroRays, infoPill, sparkle,
} from './boxes/OfferDetail';

export interface VideoOffer {
  title: string;
  reward: string;
  icon?: string;
  /** 'balloon': Figma's violet "Hero · Balloon rings" card, with the detail in a pill under a white headline. */
  hero?: 'balloon';
  /** Shows the detail in a plain pill under the headline in place of the description. */
  detailPill?: boolean;
  /** The displayed payout flies to its currency counter after settlement. */
  payout?: { currency: BalloonCurrency; amount: BigNumber };
  detail: string;
  /** A duration shown in a clock pill under the headline in place of the description. */
  duration?: string;
  description: string;
  descriptionParts?: readonly { text: string; color?: number }[];
  /** Replaces only the ready video caption; ticket costs and pending states keep their normal labels. */
  watchLabel?: string;
  onOpened?(): void;
  dismiss?(): void;
  isActive?(): boolean;
  isReady(): boolean;
  watch(): Promise<Message | void>;
}
type FreeBoostOffer = Omit<VideoOffer, 'isReady' | 'watch' | 'payout'> & { activate(): boolean };
export type RewardOffer = VideoOffer | FreeBoostOffer;
export type AdBreakPage = 'choice' | 'offer' | RewardOffer;
export interface AdBreakOffer {
  playWithAds?(): (() => void) | void;
  price?(): Promise<string | undefined>;
  owned?(): boolean;
  available?(): void;
  shown?(): void;
  buy?(standalone?: boolean): Promise<Message | void>;
}

const titles = { choice: 'Ad breaks', offer: 'Remove ad breaks' } as const;

export class AdBreakDialog {
  private readonly dialog: HudDialog;
  get root() { return this.dialog.root; }
  private get face() { return this.dialog.face; }
  private get input() { return this.dialog.input; }
  private get modal() { return this.dialog.modal; }
  private offer?: AdBreakOffer;
  private rewardIcon?: Sprite;
  private boostFinger?: TutorialFinger;
  private page: AdBreakPage = 'choice';
  private height = 0;
  private top = 0;
  private bottom = 0;
  private message?: Message;
  private language = -1;
  private videoReady = false;
  private readonly tickets?: InlineTicketCheckout;
  private ticketRevision = -1;
  private rewardMode = rewardAction();
  private pending = false;
  private fromChoice = false;
  private afterChoiceClosed?: () => void;
  private price?: string;
  private loadingPrice = false;
  private quoteRequest = 0;

  constructor(private readonly kit: HudKit,
    private readonly flyReward: (source: Container, amount: BigNumber, currency: BalloonCurrency) => void,
    private readonly ads: () => RewardedAds | undefined = () => undefined, store?: TicketPackStore) {
    this.dialog = new HudDialog(kit, t('Ad breaks'), .5, () => this.back(), () => {
      const afterClose = this.afterChoiceClosed;
      this.afterChoiceClosed = undefined;
      afterClose?.();
    });
    if (store) this.tickets = new InlineTicketCheckout(store, kit, this.root, () => ads()?.ticketBalance);
  }

  open(page: AdBreakPage, offer: AdBreakOffer, source?: Container) {
    if (this.modal.open) return;
    this.offer = offer;
    this.fromChoice = page === 'choice';
    if (typeof page === 'object' && 'watch' in page) this.tickets?.open();
    this.show(page);
    this.dialog.open(source);
    if (typeof page === 'object') page.onOpened?.();
    if (this.fromChoice) offer.available?.();
  }

  private show(page: AdBreakPage) {
    this.page = page;
    const request = ++this.quoteRequest;
    this.price = undefined;
    this.rewardMode = rewardAction(this.ads());
    this.videoReady = typeof page === 'object' && ('activate' in page || page.isReady());
    this.loadingPrice = page === 'offer';
    this.message = undefined;
    this.layout();
    if (this.loadingPrice && this.offer?.price) void this.offer.price().catch(() => undefined).then(price => {
      if (!this.offer || request !== this.quoteRequest) return;
      this.price = price;
      this.loadingPrice = false;
      this.layout();
      if (price && this.fromChoice && this.modal.open && this.page === 'offer') this.offer?.shown?.();
    });
  }

  update(dt: number, height: number, top: number, bottom: number) {
    this.tickets?.update(dt, top);
    this.dialog.update(dt);
    if (!this.offer) return;
    const owned = !!this.offer.owned?.();
    const video = typeof this.page === 'object' ? this.page : undefined;
    if ((owned && !video) || (!this.pending && video?.isActive?.() === false)) { this.close(); return; }
    const ready = !!video && ('activate' in video || video.isReady());
    this.boostFinger?.pointAt(0, 0, dt);
    const mode = this.pending ? this.rewardMode : rewardAction(this.ads());
    if (this.language !== localeRevision() || ready !== this.videoReady || mode !== this.rewardMode || (this.tickets?.revision ?? -1) !== this.ticketRevision ||
        height !== this.height || top !== this.top || bottom !== this.bottom) {
      this.videoReady = ready; this.rewardMode = mode; this.ticketRevision = this.tickets?.revision ?? -1;
      this.height = height; this.top = top; this.bottom = bottom;
      this.layout();
    }
  }

  private layout() {
    const offer = this.offer;
    if (!offer || !this.height) return;
    this.boostFinger = undefined;
    this.face.removeChildren().forEach(child => child.destroy({ children: true }));
    this.language = localeRevision();
    const choice = this.page === 'choice';
    const video = typeof this.page === 'object' ? this.page : undefined;
    const title = typeof this.page === 'string' ? t(titles[this.page]) : this.page.title;
    let h = (typeof this.page === 'object' ? detailHeight(304) : 248) + (this.message ? 24 : 0);
    this.root.label = title;
    this.input.begin();
    const { kit } = this;
    const message = this.message ? t(this.message) : '';
    if (video) {
      this.drawVideoOffer(h, video);
      if (this.tickets && 'watch' in video) h = drawTicketAddition(kit, this.face, this.input, this.tickets, 0, h, detailWidth, this.pending);
    } else if (choice) {
      h = drawAdBreakChoice(kit, this.dialog, () => this.chooseAds(), () => {
        this.show('offer');
        this.dialog.revealPage();
      }, message);
    } else {
      h = drawAdBreakOffer(kit, this.dialog, this.price, this.loadingPrice, this.pending, message,
        () => void this.buy(), () => this.back(), this.fromChoice);
    }
    const width = video ? detailWidth : choice ? adPanelWidth : adBreakOfferWidth;
    this.dialog.layout(width, h, this.height, this.top, this.bottom);
    this.input.end();
  }

  /** Figma "Dialog · Income boost": the art, headline and duration pill on a cream hero card in a tan well, the actions below. */
  private drawVideoOffer(height: number, offer: RewardOffer) {
    const { kit, face } = this;
    const width = detailWidth, inner = cardWidth - 24;
    kit.dialogPanel(face, 0, width, height, offer.title);
    this.drawClose(inlineX(width, closeX), t('Close {title} options', { title: offer.title }));

    detailWell(kit, face, 56, 168);
    const parts = offer.descriptionParts;
    if (offer.hero === 'balloon') this.drawBalloonHero(offer, inner);
    else {
      detailCard(kit, face, 68, 144);
      heroGlow(kit, face, centreX, detailY(103));
      this.rewardIcon = kit.icon(face, offer.icon ?? 'ring', centreX, detailY(114), 64, 0xffffff);
      sparkle(kit, face, centreX + 50, detailY(93), 14);
      const title = kit.label(face, offer.reward, centreX, detailY(162), 20, ink, 'black', .5);
      fitAdLabel(title, inner);
    }
    if (offer.hero === 'balloon' || offer.detailPill) infoPill(kit, face, centreX, detailY(offer.hero ? 190 : 188), undefined, offer.detail, inner);
    else if (offer.duration) infoPill(kit, face, centreX, detailY(188), 'clock', offer.duration, inner);
    else if (parts) {
      const line = face.addChild(new Container());
      const direction = rightToLeft() ? -1 : 1;
      let lineWidth = 0;
      for (const part of parts) {
        const label = kit.label(line, part.text.trim(), 0, 0, 13, part.color ?? muted, true, direction < 0 ? 1 : 0);
        // Bitmap bounds discard trailing spaces; measure them explicitly between colored runs.
        const leading = label.measureWidth(part.text.match(/^\s*/u)![0]);
        const trailing = label.measureWidth(part.text.match(/\s*$/u)![0]);
        label.x = direction * (lineWidth + leading);
        lineWidth += leading + label.measureWidth(label.text) + trailing;
      }
      line.pivot.x = direction * lineWidth / 2;
      line.position.set(centreX, detailY(188));
      if (lineWidth > inner) line.scale.set(inner / lineWidth);
    } else {
      const detail = kit.label(face, offer.description || offer.detail, centreX, detailY(188), 13, muted, true, .5);
      fitAdLabel(detail, inner);
    }
    const y = detailY(236), bh = buttonHeight, bw = (buttonWidth - 8) / 2;
    const first = inlineX(width, buttonX, bw), second = inlineX(width, buttonX + bw + 8, bw);
    const blocked = this.pending || !!this.tickets?.busy;
    const cancel = kit.dialogButton(face, 'continue', first, y, bw, bh, blocked);
    fitAdLabel(kit.label(cancel.face, t('Cancel'), first + bw / 2, y + bh / 2 - 2, 17, cancel.color, true, .5), bw - 16);
    this.hit('reward-cancel', first, y, bw, bh, t('Cancel'), () => this.back(), blocked, cancel.press);
    if ('activate' in offer) {
      const caption = t('Boost ×2');
      const button = kit.dialogButton(face, 'primary', second, y, bw, bh, blocked);
      fitAdLabel(kit.label(button.face, caption, second + bw / 2, y + bh / 2 - 2, 17, button.color, true, .5), bw - 16);
      const target = this.hit('reward-watch', second, y, bw, bh, caption, () => void this.watch(), blocked, button.press);
      const anchor = button.face.addChild(new Container());
      anchor.position.set(second + bw * .72, y + 37);
      this.boostFinger = anchor.addChild(new TutorialFinger(kit));
      this.boostFinger.pointAt(0, 0, 0);
      this.boostFinger.includeInHitArea(target);
    } else {
      const disabled = !this.videoReady || blocked;
      const caption = this.pending ? t(this.rewardMode.icon === 'ad-ticket' ? 'Using 1 ticket...' : 'Playing ad...')
        : !this.videoReady ? t('Unavailable')
        : this.rewardMode.icon === 'boost-video' && offer.watchLabel ? offer.watchLabel : t(this.rewardMode.cost);
      const video = kit.dialogButton(face, 'video', second, y, bw, bh, disabled);
      const icon = kit.icon(video.face, this.rewardMode.icon, 0, 0, 23, this.rewardMode.icon === 'ad-ticket' ? 0xffffff : video.color);
      const text = kit.label(video.face, '', 0, 0, 16, video.color, true);
      text.style.align = 'center';
      // A long caption drops to a smaller size on two lines rather than shrinking on one.
      if (wrapToFit(text, caption, bw - icon.width - 18)) {
        text.style.fontSize = 13;
        text.style.lineHeight = 13;
        wrapToFit(text, caption, bw - icon.width - 18);
      }
      placeInline([icon, text], second + bw / 2, y + bh / 2 - 2, 6, .5);
      this.hit('reward-watch', second, y, bw, bh, caption, () => void this.watch(), disabled, video.press);
    }
    if (this.message) {
      const status = kit.label(face, t(this.message), centreX, height - 19, 13, muted, false, .5);
      if (status.width > inner) status.scale.set(inner / status.width);
    }
  }

  private async watch() {
    if (this.pending || this.tickets?.busy || !this.offer || typeof this.page !== 'object') return;
    const offer = this.offer;
    this.pending = true;
    this.message = undefined;
    this.layout();
    try {
      const page = this.page;
      const message = 'activate' in page
        ? (page.activate() ? undefined : 'Could not collect the reward. Please try again.')
        : await page.watch();
      if (this.offer !== offer) return;
      if (message) this.message = message;
      else {
        if ('payout' in page && page.payout && this.rewardIcon) this.flyReward(this.rewardIcon, page.payout.amount, page.payout.currency);
        this.close();
      }
    } catch { this.message = 'Could not collect the reward. Please try again.'; }
    finally {
      this.pending = false;
      if (this.offer === offer) {
        this.layout();
        this.input.focus('reward-watch');
      }
    }
  }

  private chooseAds() {
    try {
      this.afterChoiceClosed = this.offer?.playWithAds?.() || undefined;
      this.close();
    } catch {
      this.message = 'Could not save your choice. Please try again.';
      this.layout();
    }
  }

  /**
   * Figma "Hero · Balloon rings" (681:14822): a violet-to-pink card with a white rim, warm rays and glow behind the
   * ring pile, a white headline with a plum shadow, and the balloon floating over the well's top corner.
   */
  private drawBalloonHero(offer: RewardOffer, inner: number) {
    const { kit, face } = this, top = detailY(68), height = 144;
    kit.panel(face, 'panel', cardX - 5, top - 5, cardWidth + 10, height + 10);
    face.addChild(drawWash(new Graphics(), cardX, top, cardWidth, height, 12, 0x9b6bff, 0xff7fcb, true))
      .roundRect(cardX + 1.5, top + 1.5, cardWidth - 3, height - 3, 10.5).stroke({ color: 0xffffff, width: 3 });
    const rays = heroRays(kit, face, centreX, detailY(146), 420, top + 3, cardWidth - 6, 95);
    rays.alpha = .4;
    heroGlow(kit, face, centreX, detailY(110));
    this.rewardIcon = offer.icon === 'gem' ? kit.icon(face, 'gem', centreX, detailY(112), 64, 0xffffff)
      : kit.icon(face, 'ring-pile', centreX, detailY(112), 114, 0xffffff);
    for (const [x, y, size] of [[235, 87, 14], [246, 102, 8], [85, 173, 8], [301, 85, 8]] as const) sparkle(kit, face, x + 5, detailY(y), size);
    for (const [dy, color, alpha] of [[1.5, 0x401a4d, .45], [0, 0xffffff, 1]] as const) {
      const title = kit.label(face, offer.reward, centreX, detailY(163.5) + dy, 20, color, 'black', .5);
      title.alpha = alpha;
      fitAdLabel(title, inner);
    }
    kit.icon(face, 'balloon-offer', inlineX(detailWidth, 41, 0), detailY(89), 66, 0xffffff);
    sparkle(kit, face, inlineX(detailWidth, 56, 0), detailY(68), 14);
    sparkle(kit, face, inlineX(detailWidth, 68, 0), detailY(80), 10);
  }

  private hit(id: string, x: number, y: number, w: number, h: number, label: string, activate: () => void, disabled = false, press?: (down: boolean) => void) {
    return this.input.set(id, { x, y, width: w, height: h }, {
      label, disabled: disabled || this.pending, press, activate: () => {
        if (this.pending || !this.offer) return;
        activate();
      },
    });
  }

  private async buy() {
    const offer = this.offer;
    if (!offer?.buy || this.pending) return;
    this.pending = true;
    this.message = 'Contacting store...';
    this.layout();
    try {
      const message = await offer.buy(this.fromChoice);
      if (this.offer === offer && (offer.owned?.() || !message)) this.close();
      else if (message) this.message = message;
    }
    catch { this.message = 'Store unavailable. Please try again later.'; }
    finally {
      this.pending = false;
      if (this.offer === offer) {
        this.layout();
        this.input.focus('ad-buy');
      }
    }
  }

  private drawClose(x: number, label: string) {
    this.dialog.closeButton(x, dialogTitleY, label, () => this.back(), this.pending || !!this.tickets?.busy);
  }

  private back() {
    if (this.pending || this.tickets?.busy || this.page === 'choice') return;
    if (this.fromChoice) { this.show('choice'); this.dialog.revealPage(); this.input.focus('ad-offer'); }
    else {
      if (typeof this.page === 'object') this.page.dismiss?.();
      this.close();
    }
  }

  dismiss() { this.afterChoiceClosed = undefined; this.tickets?.close(); this.offer = undefined; this.dialog.closeImmediately(); }

  private close() {
    this.tickets?.close();
    this.offer = undefined;
    this.dialog.close();
  }

  destroy() {
    this.tickets?.close();
    this.offer = undefined;
    this.dialog.destroy();
  }
}
