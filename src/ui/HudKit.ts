import { rightToLeft } from '../localization/direction';
import { GameLabel } from './GameLabel';
import { Assets, BitmapFontManager, Container, Graphics, Mesh, NineSliceGeometry, NineSliceSprite, PerspectiveMesh, Sprite, type ColorSource, type Spritesheet } from 'pixi.js';
import { ensureHudFonts, hudFontFamilies, hudFontWeight } from '../localization/hudFonts';
import { hudGlyphs } from '../localization/fontCoverage';
import { prepareCanvasUi } from './prepareCanvasUi';

export const ink = 0x352f2a, muted = 0x756658, orange = 0xfe790d, cream = 0xfff5e8;
// Shortage text on cream panels and on clay buttons. The name of the second predates the light buttons.
export const shortOnLight = 0xa32c21, shortOnDark = 0xe84c4c;
// Shortage text on the remaining dark plates ('action' panels and timer chips).
export const shortOnPlate = 0xffb4a5;
// Labels on a disabled (gray) clay button.
export const lockedText = 0x605c59;
/** Text on the flat green Active plate. */
export const activeText = 0x669a4a;
export const rewardDialogWidth = 332;
export const hudOfferSize = 62, hudLeftInset = 8;
export const captionedTile = { size: 56, captionY: 60, height: 69 } as const;
// These white atlas glyphs also appear in slots that otherwise show full-colour artwork.
const itemGlyphs = new Set(['event-trade', 'lock']);
// Full-colour artwork that replaced white glyphs. A tint meant for the old glyph does not apply to it.
const colourIcons = new Set(['automate', 'balloon-offer', 'blade', 'boost-video', 'bus', 'drum', 'ears', 'ferry', 'flywheel',
  'gear', 'group', 'guide', 'idol', 'metro', 'motor', 'people', 'plane', 'promo', 'rewarded-video', 'robot', 'runner', 'size',
  'skate', 'star-orange', 'station-renovations', 'ticket', 'time-forward', 'train',
  'train-engine', 'train-coach', 'train-crane', 'train-station', 'train-bridge', 'train-bridge-span',
  'train-tunnel', 'train-radio', 'train-track', 'train-person']);
export const itemTintOnPanel = (alias: string) => itemGlyphs.has(alias) ? ink : 0xffffff;
const headerBottom = 59; // A 54-unit title band below the panel's five-unit shadow margin.
export const dialogTitleY = (5 + headerBottom) / 2;
export const dialogHeaderBottom = headerBottom;
type PanelTexture = 'panel' | 'card-shadow' | 'card-shadow-r12' | 'quest-collect' | 'finish-blue' | 'action' | 'quiet' | 'meter' | 'bar-track' | 'bar-orange'
  | 'bar-green' | 'hint' | 'well' | 'banner' | 'wash' | 'status-dark' | 'status-orange' | 'pill-blue' | 'pill-gold' | 'pill-dark'
  | 'balloon-plate';
type FlatPanel = { radius: number; color: number };
export type ClayColor = 'green' | 'yellow' | 'blue' | 'gray' | 'peach' | 'red' | 'max' | 'active';
// Room that tools/bake-clay.mjs leaves around the coloured clay plates for their drop shadow: left, top, right, bottom.
const clayShadow = [4, 2, 4, 5] as const;
const dialogColors = { continue: 'peach', primary: 'blue', video: 'yellow', buy: 'green' } as const satisfies Record<string, ClayColor>;
export const pressedTint = 0xe4e0dc;

/** An atlas icon. Full-colour artwork keeps its colours whatever tint the caller asks for. */
class HudIcon extends Sprite {
  private colourArt = false;
  private requested: ColorSource = 0xffffff;
  setColourArt(value: boolean) {
    this.colourArt = value;
    super.tint = value ? 0xffffff : this.requested;
  }
  override get tint(): number { return super.tint; }
  override set tint(value: ColorSource) {
    this.requested = value;
    super.tint = this.colourArt ? 0xffffff : value;
  }
}
let loading: Promise<HudKit> | undefined;
export function loadHudKit() {
  return loading ??= (async () => {
    await prepareCanvasUi();
    const [bundle] = await Promise.all([
      Assets.loadBundle('game-hud'),
      ensureHudFonts().catch(error => console.warn('Packaged HUD font unavailable', error)),
    ]);
    for (const name of ['Gate regular', 'Gate bold'] as const) {
      BitmapFontManager.install({ name, style: { fontFamily: hudFontFamilies(), fontWeight: hudFontWeight(name), fontSize: 32, fill: 'white' },
        chars: hudGlyphs, resolution: 2, padding: 3, skipKerning: true });
    }
    // Dialog titles and bar labels are few: draw their glyphs on demand. Bar labels are white with a soft shadow,
    // baked into the glyphs at the 32-unit base size (about one unit at the bars' 10-unit text).
    BitmapFontManager.install({ name: 'Gate black', style: { fontFamily: hudFontFamilies(), fontWeight: hudFontWeight('Gate black'),
      fontSize: 32, fill: 'white' }, chars: '', resolution: 2, padding: 3, skipKerning: true });
    BitmapFontManager.install({ name: 'Gate medium', style: { fontFamily: hudFontFamilies(), fontWeight: hudFontWeight('Gate medium'),
      fontSize: 32, fill: 'white' }, chars: '', resolution: 2, padding: 3, skipKerning: true });
    BitmapFontManager.install({ name: 'Gate shadow', style: { fontFamily: hudFontFamilies(), fontWeight: hudFontWeight('Gate shadow'),
      fontSize: 32, fill: 'white', dropShadow: { color: 0x000000, alpha: .32, blur: 5, distance: 3, angle: Math.PI / 2 } },
      chars: '', resolution: 2, padding: 6, skipKerning: true });
    // Offer names lie on the tile's art: white Black with a warm outline and a soft shadow, to read on any bag.
    BitmapFontManager.install({ name: 'Gate name', style: { fontFamily: hudFontFamilies(), fontWeight: hudFontWeight('Gate black'),
      fontSize: 32, fill: 'white', stroke: { color: 0x4a2e14, width: 4.5, join: 'round', alpha: .8 },
      dropShadow: { color: 0x2a1808, alpha: .45, blur: 3, distance: 2.5, angle: Math.PI / 2 } },
      chars: '', resolution: 2, padding: 6, skipKerning: true });
    return new HudKit(bundle['hud-atlas'], bundle['train-atlas']);
  })();
}
/** Lay out icon and text runs by their rendered widths on one visual centreline. */
export function placeInline(items: readonly (Sprite | GameLabel)[], x: number, y: number, gap: number, anchor: number) {
  const width = items.reduce((sum, item) => sum + item.width, gap * (items.length - 1));
  let left = x - width * anchor;
  const rtl = rightToLeft();
  for (let index = 0; index < items.length; index++) {
    const item = items[rtl ? items.length - 1 - index : index];
    item.anchor.set(0, .5);
    item.position.set(left, y);
    left += item.width + gap;
  }
  return width;
}

export class HudKit {
  constructor(private readonly atlas: Spritesheet, private readonly trainAtlas?: Spritesheet) {}
  texture(alias: string) {
    const texture = this.atlas.textures[alias] ?? this.trainAtlas?.textures[alias];
    if (!texture) throw Error('Missing HUD atlas frame ' + alias);
    return texture;
  }
  icon(parent: Container, alias: string, x: number, y: number, extent: number, tint = ink) {
    const texture = this.texture(alias);
    const icon = new HudIcon(texture);
    // Art never takes taps. Under an interactive scroll a passive sprite would still be hit-tested and
    // swallow the tap meant for the HudInput beneath it, as on the shop's cash and box cards.
    icon.eventMode = 'none';
    icon.setColourArt(colourIcons.has(alias));
    icon.anchor.set(.5); icon.position.set(x, y);
    icon.scale.set(extent / Math.max(texture.width, texture.height));
    icon.tint = alias === 'ring' ? 0xffffff : tint;
    parent.addChild(icon);
    return icon as Sprite;
  }
  /**
   * An atlas image laid onto a flat surface seen in perspective, such as a label on a box.
   * `corners` are the image's top-left, top-right, bottom-right and bottom-left in parent units.
   */
  decal(parent: Container, alias: string, corners: readonly [number, number, number, number, number, number, number, number], tint: ColorSource = 0xffffff) {
    // A 6 × 6 grid keeps the projection smooth on these small marks and stays within the batched-mesh limit.
    const decal = new PerspectiveMesh({ texture: this.texture(alias), verticesX: 6, verticesY: 6 });
    decal.setCorners(...corners);
    decal.tint = colourIcons.has(alias) ? 0xffffff : tint;
    parent.addChild(decal);
    return decal;
  }
  /** Width over height of an atlas image. */
  aspect(alias: string) {
    const texture = this.texture(alias);
    return texture.width / texture.height;
  }
  setIcon(icon: Sprite, alias: string, extent: number) {
    icon.texture = this.texture(alias);
    icon.scale.set(extent / Math.max(icon.texture.width, icon.texture.height));
    if (icon instanceof HudIcon) icon.setColourArt(colourIcons.has(alias));
  }
  panel(parent: Container, style: FlatPanel, x: number, y: number, width: number, height: number): Graphics;
  panel(parent: Container, alias: PanelTexture, x: number, y: number, width: number, height: number): NineSliceSprite;
  panel(parent: Container, alias: PanelTexture | FlatPanel, x: number, y: number, width: number, height: number) {
    if (typeof alias !== 'string') {
      const panel = parent.addChild(new Graphics().roundRect(0, 0, width, height, alias.radius).fill(alias.color));
      panel.position.set(x, y);
      return panel;
    }
    const panel = new NineSliceSprite({ texture: this.texture(alias), width, height });
    panel.position.set(x, y); parent.addChild(panel); return panel;
  }
  /**
   * A clay button body at (x, y, width, height). The bottom two units are its darker edge, and the drop shadow
   * spills past the body. The plate's position stays at the body's top-left, so callers move it in body units.
   */
  clay(parent: Container, color: ClayColor, x: number, y: number, width: number, height: number) {
    // The flat Max and Active plates have no shadow.
    const [left, top, right, bottom] = color === 'max' || color === 'active' ? [0, 0, 0, 0] : clayShadow;
    const plate = new NineSliceSprite({ texture: this.texture('clay-' + color), width: width + left + right,
      height: height + top + bottom });
    plate.pivot.set(left, top);
    plate.position.set(x, y);
    parent.addChild(plate);
    return plate;
  }
  progressMeter(parent: Container, x: number, y: number, width: number, height: number, trackTint: number, fillTint: number) {
    // The meter atlas frame has five logical units of height and baked rounded caps.
    const scale = height / 5;
    const track = this.panel(parent, 'meter', x, y, width / scale, 5);
    track.scale.set(scale);
    track.tint = trackTint;
    // Clip a full-size copy of the track. Resizing a nine-slice below its cap width
    // pinches the corners into a vertical line. This 16-vertex mesh stays in the HUD atlas batch.
    const geometry = new NineSliceGeometry();
    geometry.update(track);
    const fill = parent.addChild(new Mesh({ geometry, texture: track.texture, eventMode: 'none' }));
    fill.once('destroyed', () => geometry.destroy(true));
    fill.position.set(x, y);
    fill.scale.set(scale);
    fill.tint = fillTint;
    // Every row uses the same four x/u pairs. Keep the originals so a timer reset can move the cut back.
    const { positions, uvs } = geometry;
    const xs = positions.slice(0, 8), us = uvs.slice(0, 8);
    let lastCut = -1;
    return (fraction: number) => {
      const cut = track.width * Math.max(0, Math.min(1, fraction));
      if (cut === lastCut) return;
      lastCut = cut;
      fill.visible = cut > 0;
      if (!fill.visible) return;
      const left = cut < xs[2] ? 0 : cut < xs[4] ? 2 : 4;
      const t = (cut - xs[left]) / (xs[left + 2] - xs[left]);
      const u = us[left] + t * (us[left + 2] - us[left]);
      for (let i = 0; i < positions.length; i += 2) {
        const column = i % 8;
        positions[i] = Math.min(xs[column], cut);
        uvs[i] = Math.min(us[column], u);
      }
      geometry.getBuffer('aPosition').update();
      geometry.getBuffer('aUV').update();
    };
  }
  /** A cream pill body (34 units tall in the HUD) with its soft shadow. Equal width and height draw a circle. */
  pill(parent: Container, x: number, y: number, width: number, height = 34) {
    const pill = new NineSliceSprite({ texture: this.texture('pill'), width: width + 10, height: height + 12 });
    pill.position.set(x - 5, y - 3);
    parent.addChild(pill);
    return pill;
  }
  /** Fixed-size button art at its native size, centred on its painted body. */
  art(parent: Container, alias: 'close-button' | 'back-button' | 'plus-button', x: number, y: number) {
    const sprite = new Sprite(this.texture(alias));
    const [bodyX, bodyY] = { 'close-button': [24, 21], 'back-button': [27, 25], 'plus-button': [14, 14] }[alias];
    sprite.position.set(x - bodyX, y - bodyY);
    parent.addChild(sprite);
    return sprite;
  }
  finishButton(parent: Container, title: string, x: number, y: number, width: number, height: number, size: number, titleOffset = 0,
    color: 'blue' | 'green' = 'blue') {
    const face = parent.addChild(new Container());
    const plate = this.clay(face, color, x, y, width, height);
    // Figma centres the title two units above the middle of the plate.
    const label = this.label(face, title, x + width / 2, y + (height - 4) / 2 + titleOffset, size, ink, true, .5);
    const fitTitle = () => label.scale.set(Math.min(1, (width - 16) / Math.max(1, label.getLocalBounds().width)));
    fitTitle();
    return { face, setTitle: (value: string) => {
      if (label.text === value) return;
      label.text = value;
      fitTitle();
    }, press: (down: boolean) => {
      face.y = down ? 2 : 0;
      plate.tint = down ? pressedTint : 0xffffff;
    } };
  }
  offerTile(face: Container, iconName: string, ringPosition: 'before' | 'after' = 'before') {
    const half = hudOfferSize / 2;
    this.panel(face, 'panel', -half, -half, hudOfferSize, hudOfferSize);
    const icon = this.icon(face, iconName, 0, -7, 27);
    // The amount rests on the HUD's beige amount pill, as the door dock's prices do: 14 tall, #e8d8c5.
    const amountPill = face.addChild(new Graphics());
    const ring = this.icon(face, 'ring', 0, 13, 10);
    const label = this.label(face, '', 0, 13, 14, ink, true);
    const rewardBadge = this.icon(face, 'boost-video', 18, -18, 18, muted);
    let badgeAlias = 'boost-video';
    const setRewardBadge = (alias: string, tint: number, visible = true) => {
      rewardBadge.visible = visible;
      if (alias === badgeAlias) return;
      badgeAlias = alias;
      this.setIcon(rewardBadge, alias, 18);
      rewardBadge.tint = tint;
    };
    let valueIcon = 'ring';
    const setValue = (text: string, alias = 'ring') => {
      if (alias !== valueIcon) {
        this.setIcon(ring, alias, 10);
        valueIcon = alias;
      }
      label.text = text;
      label.scale.set(Math.min(1, 34 / label.getLocalBounds().width));
      const width = placeInline(ringPosition === 'after' ? [label, ring] : [ring, label], 0, 13, 2, .5);
      const pill = Math.max(36, Math.ceil(width) + 12);
      amountPill.clear().roundRect(-pill / 2, 13 - 7, pill, 14, 7).fill(0xe8d8c5);
    };
    return { icon, setValue, setRewardBadge };
  }
  offerCountdown(parent: Container) {
    const root = parent.addChild(new Container());
    root.visible = false;
    const timer = this.label(root, '', 0, 38, 12, ink, true, .5);
    const width = 42;
    this.panel(root, 'bar-track', -width / 2, 48, width, 5);
    const fill = this.panel(root, 'bar-orange', -width / 2, 48, width, 5);
    let lastSeconds = -1, lastDuration = -1;
    return (remaining: number, duration: number) => {
      const seconds = Math.max(0, Math.ceil(remaining));
      if (seconds !== lastSeconds || duration !== lastDuration) {
        lastSeconds = seconds;
        lastDuration = duration;
        root.visible = seconds > 0;
        timer.text = Math.floor(seconds / 60) + ':' + String(seconds % 60).padStart(2, '0');
        fill.width = duration > 0 ? width * Math.min(1, Math.max(0, remaining / duration)) : 0;
      }
      return timer.text;
    };
  }
  dialogButton(parent: Container, action: keyof typeof dialogColors, x: number, y: number,
    width: number, height: number, disabled: boolean) {
    const face = new Container();
    parent.addChild(face);
    const plate = this.clay(face, disabled ? 'gray' : dialogColors[action], x, y, width, height);
    const press = (down: boolean) => {
      face.y = down && !disabled ? 2 : 0;
      plate.tint = down && !disabled ? pressedTint : 0xffffff;
    };
    return { face, color: disabled ? lockedText : ink, press };
  }
  /** A cream dialog with its title. Most dialogs have a plain header; `band` adds the tan title band. */
  dialogPanel(parent: Container, left: number, width: number, height: number, title: string, band = false) {
    this.panel(parent, 'panel', left, 0, width, height);
    if (band) {
      const header = this.panel(parent, 'panel', left, 0, width, height);
      header.tint = 0xf1dac1;
      header.mask = this.rule(parent, left, 0, width, headerBottom, 0xffffff);
    }
    const heading = this.label(parent, title, left + width / 2, dialogTitleY, 21, ink, 'black', .5);
    // Keep clear of the close button centred 34 from either edge.
    heading.scale.set(Math.min(1, (width - 116) / Math.max(1, heading.width)));
  }
  /** `bold`: true for ExtraBold, 'black' for titles, 'shadow' for white ExtraBold with a drop shadow on bars and art. */
  label(parent: Container, value: string, x: number, y: number, size: number, color = ink, bold: boolean | 'black' | 'shadow' | 'medium' = false,
    anchor = 0) {
    const family = bold === 'medium' ? 'Gate medium' : bold === 'black' ? 'Gate black' : bold === 'shadow' ? 'Gate shadow' : bold ? 'Gate bold' : 'Gate regular';
    const label = new GameLabel({ text: value, style: { fontFamily: family, fontSize: size } });
    label.anchor.set(anchor, .5); label.position.set(x, y); label.tint = color;
    parent.addChild(label); return label;
  }
  rule(parent: Container, x: number, y: number, width: number, height: number, tint: number) {
    const line = new Sprite(this.texture('line'));
    line.position.set(x, y); line.width = width; line.height = height; line.tint = tint;
    parent.addChild(line); return line;
  }
}
