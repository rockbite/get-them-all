import { currentLocale, t, type LocaleId } from '../../localization';
import { fontFamilies } from '../../localization/hudFonts';
import { Container, Graphics, Sprite, Text, type Texture } from 'pixi.js';
import { HudInput } from '../HudInput';
import { cream, HudKit, ink, orange } from '../HudKit';
import { HudTile, tileSize } from '../hud/HudTile';
import { hudColumns } from '../hud/hudColumns';
import { entryCapsule } from '../../lte/content/eventEntryFrames';

// Figma "Event entry" (1108:10078, polished art in 1193:9047): a 62-unit art capsule with alternating 12 and 24
// corners and a soft drop shadow, the 48 × 14 timer status at (10, 55) and the 18-unit "!" alert at (48, 0).
// Its right edge lines up with the right column.
const capsule = entryCapsule.size, nameY = 49, timerX = 10, timerY = 55, timerWidth = 48, timerHeight = 14;
/** The event's name over the art. Hidden for now: the art carries the event. */
const showName = false;

function capsuleShape(graphics: Graphics, grow = 0) {
  const { topLeft, topRight, bottomRight, bottomLeft } = entryCapsule.corners;
  const x0 = -grow, y0 = -grow, x1 = capsule + grow, y1 = capsule + grow;
  return graphics.roundShape([
    { x: x0, y: y0, radius: topLeft + grow }, { x: x1, y: y0, radius: topRight + grow },
    { x: x1, y: y1, radius: bottomRight + grow }, { x: x0, y: y1, radius: bottomLeft + grow },
  ], 0);
}

/**
 * The campaign's event entry, and the event's "Event home" tile (`home`): a plain HUD tile with the house and
 * the time left in a Timer status pill.
 */
export class EventEntryButton {
  readonly root = new Container();
  private readonly input: HudInput;
  private readonly resizeInput: () => void;
  private readonly tile?: HudTile;
  private readonly picture = new Sprite();
  private readonly fallback = new Graphics();
  private readonly gift?: Graphics;
  private readonly name?: Text;
  private eventName = '';
  private nameLocale?: LocaleId;
  private readonly upcoming?: Container;
  private readonly upcomingLabel?: ReturnType<HudKit['label']>;
  private readonly timer = new Container();
  private readonly plate?: ReturnType<HudKit['panel']>;
  private readonly time?: ReturnType<HudKit['label']>;
  private readonly clock?: ReturnType<HudKit['icon']>;
  private readonly marker?: ReturnType<HudKit['icon']>;
  private shownTime = '';

  get available() { return this.input.available('lte-entry'); }
  get height() { return this.home ? this.tile!.height : timerY + timerHeight; }

  constructor(kit: HudKit, activate: () => void, private readonly home = false) {
    const face = this.root.addChild(new Container());
    if (home) {
      // HUD tile "Event home": the orange house on a plain tile, the time left under it.
      this.tile = new HudTile(kit, 'plain');
      face.addChild(this.tile.root);
      this.tile.setIcon('event-home', 32).tint = orange;
      this.tile.setStatus({ kind: 'timer', text: '' });
      this.root.x = hudColumns.right;
    } else {
      const art = face.addChild(new Container());
      // Figma's drop shadow, 0 3 6 at 35% of the ink brown, as soft layers under the capsule.
      for (const [grow, y, alpha] of [[2.5, 4, .08], [1.2, 3, .12], [0, 1.5, .18]] as const)
        capsuleShape(art.addChild(new Graphics()), grow).fill({ color: 0x362e29, alpha }).position.set(0, y);
      art.addChild(capsuleShape(this.fallback).fill(0xe5d8cb));
      // The texture is already framed and clipped to the capsule (eventIconTexture).
      art.addChild(this.picture);
      this.picture.anchor.set(.5);
      this.picture.position.set(capsule / 2, capsule / 2);
      // A wrapped gift stays recognizable while event artwork is downloading.
      this.gift = art.addChild(new Graphics()
        .ellipse(-6, -10, 7, 4).stroke({ width: 4, color: 0xc6473f })
        .ellipse(6, -10, 7, 4).stroke({ width: 4, color: 0xc6473f })
        .roundRect(-14, -5, 28, 22, 3).fill(0xf6b34a).stroke({ width: 2, color: ink })
        .roundRect(-16, -8, 32, 8, 2).fill(0xffcf72).stroke({ width: 2, color: ink })
        .rect(-3, -8, 6, 25).fill(0xc6473f));
      this.gift.position.set(capsule / 2, capsule / 2 - 6);
      this.gift.visible = false;
      this.upcoming = face.addChild(new Container());
      this.upcoming.addChild(new Graphics().roundRect(6, 24, capsule - 12, 12, 5).fill({ color: ink, alpha: .9 }));
      this.upcomingLabel = kit.label(this.upcoming, '', capsule / 2, 30, 9, cream, true, .5);
      this.upcoming.visible = false;
      // The shared HUD glyphs are single-color. Bake the white name and its dark edge into one caption texture.
      this.name = face.addChild(new Text({ text: '', resolution: 2, style: {
        fontFamily: fontFamilies(currentLocale()), fontWeight: '900', fontSize: 12,
        fill: 0xffffff, stroke: { color: ink, width: 3, join: 'round' }, align: 'center',
      } }));
      this.name.anchor.set(.5);
      this.name.position.set(capsule / 2, nameY);
      this.name.visible = showName;
      face.addChild(this.timer);
      this.timer.position.set(timerX, timerY);
      this.plate = kit.panel(this.timer, 'status-dark', 0, 0, timerWidth, timerHeight);
      this.clock = kit.icon(this.timer, 'clock', 8, timerHeight / 2, 10, 0xffffff);
      this.time = kit.label(this.timer, '', 30, timerHeight / 2, 10.4, 0xffffff, true, .5);
      this.marker = kit.icon(face, 'upgrade-marker', 57, 9, 18, 0xffffff);
      this.root.x = hudColumns.right + tileSize - capsule;
    }
    this.input = new HudInput(this.root);
    const control = {
      label: home ? t('Return home') : t('Event briefing'),
      activate,
      press: (held: boolean) => { face.y = held ? 2 : 0; },
    };
    this.resizeInput = () => this.input.set('lte-entry', { x: 0, y: 0, width: home ? tileSize : capsule, height: this.height }, control);
    this.resizeInput();
  }

  set(name: string, time: string, badge: boolean, stale: boolean, texture?: Texture, upcoming = '', gift = false) {
    if (this.tile) {
      if (time !== this.shownTime) this.tile.setStatus({ kind: 'timer', text: time });
      this.shownTime = time;
      this.tile.setCorner(badge && 'action');
      this.tile.root.alpha = stale ? .75 : 1;
      this.input.describe('lte-entry', t('Return home'));
      return;
    }
    if (this.name && (this.eventName !== name || this.nameLocale !== currentLocale())) {
      this.eventName = name;
      if (this.nameLocale !== currentLocale()) {
        this.nameLocale = currentLocale();
        this.name.style.fontFamily = fontFamilies(this.nameLocale);
      }
      this.name.text = this.nameLocale === 'ar' ? '⁧' + name + '⁩' : name;
      this.name.scale.set(Math.min(1, (capsule - 2) / Math.max(1, this.name.getLocalBounds().width)));
    }
    if (this.upcoming && this.upcomingLabel) {
      this.upcoming.visible = !!upcoming;
      if (this.upcomingLabel.text !== upcoming) {
        this.upcomingLabel.text = upcoming;
        this.upcomingLabel.scale.set(Math.min(1, (capsule - 16) / Math.max(1, this.upcomingLabel.getLocalBounds().width)));
      }
    }
    if (this.time && this.clock && (this.time.text !== time || (this.gift && this.clock.visible === gift))) {
      this.time.text = time;
      this.clock.visible = !gift;
      const room = this.clock.visible ? timerWidth - 19 : timerWidth - 6;
      this.time.scale.set(Math.min(1, room / Math.max(1, this.time.getLocalBounds().width)));
      this.time.x = this.clock.visible ? 15 + room / 2 : timerWidth / 2;
    }
    if (this.marker) this.marker.visible = badge;
    // A stale clock reads quieter until the calendar refreshes.
    if (this.plate) this.plate.alpha = stale ? .55 : 1;
    if (this.gift) this.gift.visible = gift;
    this.picture.visible = !gift && !!texture;
    this.fallback.visible = !gift && !texture;
    if (texture && this.picture.texture !== texture) {
      this.picture.texture = texture;
      this.picture.scale.set(Math.max(capsule / texture.width, capsule / texture.height));
    }
    this.input.describe('lte-entry', name + ', ' + (upcoming ? upcoming + ', ' : '') + time);
  }

  destroy() {
    this.input.destroy();
    this.root.destroy({ children: true });
  }
}
