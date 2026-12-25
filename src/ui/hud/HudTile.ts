import { Container, NineSliceSprite, Sprite } from 'pixi.js';
import type { GameLabel } from '../GameLabel';
import type { HudKit } from '../HudKit';

/**
 * One HUD tile, built as Figma's "HUD tile" sheet builds it (page 📱 UI Screens, "HUD tile system · final"):
 * a 48 × 48 background, an icon or a full-tile art, offer sparkles, then widgets on their own layers.
 * The root's origin is the tile's top-left corner. Widgets may hang outside the 48 × 48 face.
 * See docs/hud-widget-rules.md.
 */
export const tileSize = 48;
/** Room the baked plates leave around the tile for its shadow (tools/bake-hud-tiles.mjs). */
const adBadge = 20;
const tilePad = { left: 7, top: 5 }, alertPad = { left: 3, top: 2 }, ribbonPad = { left: 3, top: 2 }, saleTagPad = { left: 5, top: 3 };
const innerPillPad = { left: 3, top: 2, right: 3, bottom: 5 };
/** `offer-2` is the event action's offer (HUD/Tile bg · Offer-2): a pink wash where `offer` has a yellow one. */
export type TileBg = 'plain' | 'offer' | 'offer-2' | 'shop' | 'round' | 'active';
const offerBg = (bg: TileBg) => bg === 'offer' || bg === 'offer-2';
/** The one widget in the top-right corner, in priority order. */
export type TileCorner = 'action' | 'upgrade' | 'video' | 'ticket';
export type TileStatus = { kind: 'timer' | 'price' | 'progress' | 'text'; text: string; progress?: number };
/**
 * `width` widens the pill past its kind's default, as Figma's 32-wide "1 / 5" Count does. `accent` draws
 * `text[accent[0]..accent[1])` in the accent orange, such as the done count in "1 / 5".
 */
export type TileInner = { kind: 'count' | 'level' | 'rank' | 'timer'; text: string; width?: number; accent?: readonly [number, number] };
const accentOrange = 0xfda140;
const cornerRank: Record<TileCorner, number> = { action: 0, upgrade: 1, video: 2, ticket: 2 };
const innerWidth = { count: 22, level: 29.5, rank: 34, timer: 46 } as const;
const statusTop = 41, statusHeight = 14;

function plate(kit: HudKit, parent: Container, alias: string, x: number, y: number) {
  const sprite = new Sprite(kit.texture(alias));
  sprite.eventMode = 'none';
  sprite.position.set(x, y);
  parent.addChild(sprite);
  return sprite;
}

export class HudTile {
  readonly root = new Container();
  /** The background and art. Callers scale it for the press feedback. */
  readonly face = this.root.addChild(new Container());
  private readonly bg: Sprite;
  private bgType: TileBg;
  private icon?: Sprite;
  private iconAlias = '';
  private readonly sparkles = this.face.addChild(new Container());
  private readonly widgets = this.root.addChild(new Container());
  private cornerType?: TileCorner;
  private readonly corners = new Map<TileCorner, Container>();
  private readonly ribbon = this.widgets.addChild(new Container());
  private ribbonType?: 'free' | 'new';
  private readonly ribbonPlate: Sprite;
  private readonly ribbonLabel: GameLabel;
  private readonly amount = this.widgets.addChild(new Container());
  private readonly amountLabel: GameLabel;
  private readonly sale = this.widgets.addChild(new Container());
  private readonly saleLabel: GameLabel;
  private saleText?: string;
  private readonly status = this.widgets.addChild(new Container());
  private readonly statusFill: NineSliceSprite;
  private readonly statusIcon: Sprite;
  private readonly statusLabel: GameLabel;
  private statusValue?: TileStatus;
  private readonly inner = this.widgets.addChild(new Container());
  private readonly innerPlate: NineSliceSprite;
  private readonly innerIcon: Sprite;
  private readonly innerLabel: GameLabel;
  /** The text before and after the accent, made on first use. `innerLabel` then holds the accent. */
  private innerParts?: [GameLabel, GameLabel];
  private innerValue?: TileInner;
  private readonly fade = this.widgets.addChild(new Container());
  private readonly fadeLabel: GameLabel;
  private nameText?: string;

  constructor(private readonly kit: HudKit, bg: TileBg, icon?: { alias: string; extent?: number; x?: number; y?: number; tint?: number }) {
    this.bgType = bg;
    this.bg = plate(kit, this.face, 'tile-' + bg, -tilePad.left, -tilePad.top);
    this.face.setChildIndex(this.sparkles, this.face.children.length - 1);
    if (icon) this.setIcon(icon.alias, icon.extent, icon.x, icon.y).tint = icon.tint ?? 0xffffff;
    // Offer sparkles: three sparkles placed from the tile origin (HUD/Offer sparkles, 1049:104867).
    for (const [x, y, size] of [[4, 4, 8], [9.5, 9.5, 5], [40.5, 32, 10]] as const) kit.icon(this.sparkles, 'offer-sparkle', x, y, size, 0xffffff);
    this.sparkles.visible = offerBg(bg);

    this.ribbonPlate = plate(kit, this.ribbon, 'ribbon-green', -3 - ribbonPad.left, -2.5 - ribbonPad.top);
    this.ribbonLabel = this.badgeLabel(this.ribbon, -3 + 29.5 / 2, -2.5 + 6.25, 25);
    this.ribbon.visible = false;
    plate(kit, this.amount, 'amount-green-short', -3 - ribbonPad.left, 12.5 - ribbonPad.top);
    this.amountLabel = this.badgeLabel(this.amount, -3 + 17.5 / 2, 12.5 + 6.25, 15);
    this.amount.visible = false;

    plate(kit, this.sale, 'sale-tag', -saleTagPad.left, -saleTagPad.top);
    this.saleLabel = this.badgeLabel(this.sale, 6 + 27.8 / 2, 6.25, 25.5);
    this.sale.visible = false;

    this.status.position.set(0, statusTop);
    kit.panel(this.status, 'status-dark', 0, 0, tileSize, statusHeight);
    this.statusFill = kit.panel(this.status, 'status-orange', 0, 0, tileSize, statusHeight);
    this.statusIcon = kit.icon(this.status, 'clock', 8, 7, 10, 0xffffff);
    this.statusLabel = kit.label(this.status, '', 29.5, 7, 10.4, 0xffffff, true, .5);
    this.status.visible = false;

    this.innerPlate = kit.panel(this.inner, 'pill-blue', -innerPillPad.left, -innerPillPad.top, 22 + innerPillPad.left + innerPillPad.right,
      11 + innerPillPad.top + innerPillPad.bottom);
    this.innerIcon = kit.icon(this.inner, 'clock', 8, 5.5, 8, 0xffffff);
    this.innerLabel = this.badgeLabel(this.inner, 11, 5, 30);
    this.inner.visible = false;

    this.fadeLabel = this.badgeLabel(this.fade, tileSize / 2, 29 + 7.25, 56);
    this.fadeLabel.style.fontFamily = 'Gate name';
    this.fade.visible = false;
  }

  private badgeLabel(parent: Container, x: number, y: number, maxWidth: number) {
    const label = this.kit.label(parent, '', x, y, 10, 0xffffff, 'black', .5);
    label.style.letterSpacing = .8;
    label.scale.set(Math.min(1, maxWidth / Math.max(1, label.width)));
    return label;
  }

  private static fit(label: GameLabel, text: string, width: number) {
    label.text = text;
    label.scale.set(1);
    label.scale.set(Math.min(1, width / Math.max(1, label.width)));
  }

  get background() { return this.bgType; }
  setBackground(bg: TileBg) {
    if (bg === this.bgType) return;
    this.bgType = bg;
    this.bg.texture = this.kit.texture('tile-' + bg);
    this.sparkles.visible = this.sparkleOverride ?? offerBg(bg);
  }

  private sparkleOverride?: boolean;
  /** Shows the offer sparkles on any background, as Figma's Special Delivery tile does. */
  setSparkles(visible?: boolean) {
    this.sparkleOverride = visible;
    this.sparkles.visible = visible ?? offerBg(this.bgType);
  }

  /** A 32 × 32 icon at (8, 8) by default, or a full-tile art with `extent` 48 centred on the tile. */
  setIcon(alias: string, extent = 32, x = tileSize / 2, y = tileSize / 2) {
    if (!this.icon) {
      this.icon = this.kit.icon(this.face, alias, x, y, extent, 0xffffff);
      this.face.setChildIndex(this.sparkles, this.face.children.length - 1);
    } else if (alias !== this.iconAlias) this.kit.setIcon(this.icon, alias, extent);
    else this.icon.scale.set(extent / Math.max(this.icon.texture.width, this.icon.texture.height));
    this.iconAlias = alias;
    this.icon.position.set(x, y);
    return this.icon;
  }

  /** A container drawn where the icon goes, for art built from several parts. */
  artLayer() {
    const art = new Container();
    this.face.addChildAt(art, this.face.getChildIndex(this.sparkles));
    return art;
  }

  /** Shows one top-right widget. Pass several and the one with the highest priority wins. */
  setCorner(...wanted: (TileCorner | false | undefined)[]) {
    const type = wanted.filter((value): value is TileCorner => !!value).sort((a, b) => cornerRank[a] - cornerRank[b])[0];
    if (type === this.cornerType) return;
    this.cornerType = type;
    for (const [key, node] of this.corners) node.visible = key === type;
    if (type && !this.corners.has(type)) {
      const node = this.widgets.addChildAt(new Container(), 0);
      node.position.set(34, -4);
      if (type === 'action') this.kit.icon(node, 'upgrade-marker', 9, 9 + .5, 20, 0xffffff);
      else if (type === 'upgrade') plate(this.kit, node, 'alert-upgrade', -alertPad.left, -alertPad.top);
      else {
        plate(this.kit, node, 'ad-badge', -alertPad.left, -alertPad.top);
        this.kit.icon(node, type === 'video' ? 'boost-video' : 'ad-ticket', 9, 9, type === 'video' ? 13 : 17, 0xffffff);
        // The ad badge is 20 × 20, two units over the alerts' 18. It keeps their top-right corner, 4 outside the
        // tile, so ads and alerts on different tiles line up on the right; it grows left and down.
        node.pivot.set(18, 0);
        node.position.set(52, -4);
        node.scale.set(adBadge / 18);
      }
      this.corners.set(type, node);
    }
    this.placeSale();
  }

  get corner() { return this.cornerType; }

  /** A FREE or NEW ribbon in the top-left corner. FREE may carry a short green amount under it, such as "2×". */
  setRibbon(type?: 'free' | 'new', text = '', amount?: string) {
    this.ribbon.visible = !!type;
    if (type && type !== this.ribbonType) this.ribbonPlate.texture = this.kit.texture(type === 'free' ? 'ribbon-green' : 'ribbon-pink');
    this.ribbonType = type;
    if (type) HudTile.fit(this.ribbonLabel, text, 25);
    this.amount.visible = type === 'free' && !!amount;
    if (amount) HudTile.fit(this.amountLabel, amount, 15);
    this.placeSale();
  }

  /** The multiplier, as a sale tag: tilted in the top-right, or flat in the top-left when the top-right is taken. */
  setSale(text?: string) {
    this.saleText = text;
    if (text) HudTile.fit(this.saleLabel, text, 25.5);
    this.placeSale();
  }

  private placeSale() {
    // A tile with a ribbon never has a sale tag: FREE shows its amount under the ribbon instead.
    this.sale.visible = !!this.saleText && !this.ribbon.visible;
    if (!this.sale.visible) return;
    if (this.cornerType) {
      this.sale.rotation = 0;
      this.sale.position.set(-3, -2);
    } else {
      // Tilted: −24° on the top-right corner, its 35.3 × 24.9 box 23 in from the left and 7 above the top.
      // Figma's −24.1° turns the tag clockwise on screen; its top-left corner sits 5.1 into that box.
      this.sale.rotation = 24.1 * Math.PI / 180;
      this.sale.position.set(23 + 5.1, -7);
    }
  }

  /** The status pill hanging 7 below the tile: a timer, a ring price, a progress fill under a timer, or plain text. */
  setStatus(status?: TileStatus) {
    this.statusValue = status;
    this.status.visible = !!status;
    if (!status) return this.placeName();
    const icon = status.kind === 'timer' || status.kind === 'progress' ? 'clock' : status.kind === 'price' ? 'ring' : '';
    this.statusIcon.visible = !!icon;
    if (icon) this.kit.setIcon(this.statusIcon, icon, 10);
    this.statusFill.visible = status.kind === 'progress';
    if (status.kind === 'progress') this.statusFill.width = Math.max(14, tileSize * Math.min(1, Math.max(0, status.progress ?? 0)));
    HudTile.fit(this.statusLabel, status.text, icon ? 31 : 44);
    this.statusLabel.x = icon ? 29.5 : tileSize / 2;
    this.placeName();
  }

  /** A small pill inside the tile: a count (no "×"), a level, a rank or a timer. */
  setInner(inner?: TileInner) {
    this.innerValue = inner;
    this.inner.visible = !!inner;
    if (!inner) return;
    const width = HudTile.innerWidth(inner);
    this.innerPlate.texture = this.kit.texture(inner.kind === 'rank' ? 'pill-gold' : inner.kind === 'timer' ? 'pill-dark' : 'pill-blue');
    this.innerPlate.width = width + innerPillPad.left + innerPillPad.right;
    this.innerIcon.visible = inner.kind === 'timer';
    const room = inner.kind === 'timer' ? 30 : width - 4, center = inner.kind === 'timer' ? 28 : width / 2;
    if (inner.accent) this.setAccentedInner(inner.text, inner.accent, room, center);
    else {
      if (this.innerParts) for (const part of this.innerParts) part.visible = false;
      this.innerLabel.anchor.set(.5, .5);
      this.innerLabel.tint = 0xffffff;
      HudTile.fit(this.innerLabel, inner.text, room);
      this.innerLabel.x = center;
    }
    this.placeInner();
  }

  private static innerWidth(inner: TileInner) { return inner.width ?? innerWidth[inner.kind]; }

  /** Three labels in a row, left to right as the digits read, scaled together to fit `room`. */
  private setAccentedInner(text: string, [start, end]: readonly [number, number], room: number, center: number) {
    this.innerParts ??= [this.badgeLabel(this.inner, 0, this.innerLabel.y, room), this.badgeLabel(this.inner, 0, this.innerLabel.y, room)];
    const [before, after] = this.innerParts;
    const parts = [before, this.innerLabel, after];
    const texts = [text.slice(0, start), text.slice(start, end), text.slice(end)];
    parts.forEach((part, index) => {
      part.visible = true;
      part.text = texts[index];
      part.scale.set(1);
      part.anchor.set(0, .5);
      part.tint = index === 1 ? accentOrange : 0xffffff;
    });
    const natural = parts.reduce((sum, part) => sum + (part.text ? part.width : 0), 0);
    const scale = Math.min(1, room / Math.max(1, natural));
    let x = center - natural * scale / 2;
    for (const part of parts) {
      part.scale.set(scale);
      part.x = x;
      if (part.text) x += part.width;
    }
  }

  /** The tile's name: a dark name pill in the status slot, or white text on the tile's lower part above a timer. */
  setName(text?: string) {
    this.nameText = text;
    this.placeName();
  }

  private placeName() {
    const text = this.nameText;
    const overTimer = !!text && !!this.statusValue;
    this.fade.visible = overTimer;
    if (overTimer) HudTile.fit(this.fadeLabel, text, 56);
    if (text && !this.statusValue) {
      this.status.visible = true;
      this.statusIcon.visible = false;
      this.statusFill.visible = false;
      HudTile.fit(this.statusLabel, text, 44);
      this.statusLabel.x = tileSize / 2;
    } else if (!this.statusValue) this.status.visible = false;
    this.placeInner();
  }

  private placeInner() {
    const inner = this.innerValue;
    if (!inner) return;
    const round = this.bgType === 'round';
    const top = round ? 32 : this.nameText && !this.statusValue ? 28 : 34.5;
    this.inner.position.set((tileSize - HudTile.innerWidth(inner)) / 2, top);
  }

  /** How far the tile reaches below its top, including a hanging status or name pill. */
  get height() { return this.status.visible ? statusTop + statusHeight : tileSize; }
}
