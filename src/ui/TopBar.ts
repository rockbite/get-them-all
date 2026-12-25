import { t } from '../localization';
import { Container, Graphics, Rectangle } from 'pixi.js';
import { HudInput } from './HudInput';
import { HudKit, ink } from './HudKit';

const walletWidth = 110;
/** The widest a balance may draw: it keeps two units clear of the currency icon and four of the plus button. */
const balanceWidth = 36;
const counterWidth = 143;
const centerY = 30;
export const menuX = 357;
const releaseTime = .18;
const popTime = .35;

export class TopBar {
  readonly root = new Container();
  readonly ring;
  readonly gem;
  readonly cashIcon;
  private readonly gemScale: number;
  private gemPop = 1;
  private readonly funds;
  private readonly gems;
  private readonly cash;
  private fundsScale = 1;
  private pop = 1;
  private readonly strip = new Rectangle(0, 0, 390, 54);
  private readonly input: HudInput;
  private readonly buttons;
  constructor(kit: HudKit,
    getRings: () => void, getCash: () => void, getGems: () => void, openMenu?: () => void) {
    // Three 100-unit chips from the left margin, 8 apart, then the menu button.
    const rings = currencyCounter(this.root, kit, 'ring', '', walletWidth);
    rings.panel.x = 11;
    this.ring = rings.icon;
    this.funds = rings.label;
    const cash = currencyCounter(this.root, kit, 'cash', '0', walletWidth);
    cash.panel.x = rings.panel.x + walletWidth - 2;
    this.cash = cash.label;
    this.cashIcon = cash.icon;
    const gems = currencyCounter(this.root, kit, 'gem', '0', walletWidth);
    gems.panel.x = cash.panel.x + walletWidth - 2;
    this.gem = gems.icon;
    this.gemScale = gems.icon.scale.x;
    this.gems = gems.label;
    const settings = this.root.addChild(new Container());
    settings.position.set(menuX, centerY);
    kit.pill(settings, -17, -17, 34);
    kit.icon(settings, openMenu ? 'menu' : 'gear', 0, 0, 21);
    this.root.eventMode = 'static';
    this.root.hitArea = this.strip;
    this.input = new HudInput(this.root);
    this.buttons = [
      this.button('add-rings', 'Add rings', rings.plus, rings.panel, walletWidth, getRings),
      this.button('add-cash', 'Add cash', cash.plus, cash.panel, walletWidth, getCash),
      this.button('add-gems', 'Add gems', gems.plus, gems.panel, walletWidth, getGems),
      this.button(openMenu ? 'menu' : 'settings', openMenu ? 'Player menu' : 'Settings', settings, settings, 44, openMenu),
    ];
  }

  get menuButton() { return this.input.get('menu'); }

  private button(id: string, label: Parameters<typeof t>[0], face: Container, panel: Container, width: number,
    action?: (source: Container) => void) {
    let held = false, release = releaseTime;
    const press = (down: boolean) => {
      if (held === down) return;
      held = down;
      release = 0;
      face.scale.set(.86);
    };
    const activate = (source: Container) => {
      release = 0;
      face.scale.set(.86);
      action?.(source);
    };
    const update = (dt: number) => {
      if (held || release >= releaseTime) return;
      release = Math.min(releaseTime, release + dt);
      const left = 1 - release / releaseTime;
      face.scale.set(1 - .14 * left * left * Math.cos(Math.PI * (1 - left) * 1.5));
    };
    return { id, label, panel, width, control: { label: t(label), press, activate }, update };
  }

  layout(scale: number, top: number) {
    this.root.y = top;
    this.strip.y = -top;
    this.strip.height = top + 54;
    this.input.begin(scale);
    for (const { id, label, panel, width, control } of this.buttons) {
      if (!panel.visible) continue;
      const left = id === 'settings' || id === 'menu' ? panel.x - width / 2 : panel.x;
      control.label = t(label);
      this.input.set(id, { x: left, y: 8, width, height: 44 }, control);
    }
    this.input.end();
  }

  update(dt: number) {
    for (const button of this.buttons) button.update(dt);
    if (this.gemPop < 1) {
      this.gemPop = Math.min(1, this.gemPop + dt / .20);
      this.gem.scale.set(this.gemScale * (1 + .16 * (1 - this.gemPop) ** 2));
    }
    if (this.pop === 1) return;
    this.pop = Math.min(1, this.pop + dt / popTime);
    this.funds.scale.set(this.fundsScale * (1 + .09 * Math.sin(Math.PI * this.pop) * (1 - this.pop)));
  }

  destroy() { this.input.destroy(); }

  /** The balance as the player reads it. The counter pops when the text changes. */
  setRings(text: string) {
    if (text === this.funds.text) return;
    const first = !this.funds.text;
    this.funds.text = text;
    this.fundsScale = Math.min(1, balanceWidth / this.funds.getLocalBounds().width);
    this.funds.scale.set(this.fundsScale);
    if (!first) this.pop = 0;
  }

  /** A short pop of the ring counter, for a flying ring that has just landed on it. */
  popRings() {
    this.pop = 0;
  }

  popGem() { this.gemPop = 0; }

  setCash(text: string) {
    if (text === this.cash.text) return;
    this.cash.text = text;
    this.cash.scale.set(Math.min(1, balanceWidth / this.cash.getLocalBounds().width));
  }

  setGems(text: string) {
    if (text === this.gems.text) return;
    this.gems.text = text;
    this.gems.scale.set(Math.min(1, balanceWidth / this.gems.getLocalBounds().width));
  }

  attachToPage(root: Container) {
    const parent = this.root.parent!;
    const index = parent.getChildIndex(this.root);
    root.addChild(this.root);
    return () => parent.addChildAt(this.root, index);
  }
}

/** A cream pill with the currency, its balance and a plus button. `width` includes five units of shadow at each side. */
export function currencyCounter(parent: Container, kit: HudKit, currency: 'ring' | 'gem' | 'cash' | 'cash-blue', value: string, width = counterWidth) {
  const panel = parent.addChild(new Container());
  kit.pill(panel, 5, centerY - 17, width - 10);
  const narrow = width < counterWidth;
  const icon = kit.icon(panel, currency, narrow ? 21 : 26, centerY, narrow ? 24 : 26, 0xffffff);
  const label = kit.label(panel, value, narrow ? width / 2 - 2 : width / 2 + 2, centerY, narrow ? 16 : 20, ink, true, .5);
  const plus = panel.addChild(new Container());
  plus.position.set(width - 21.5, centerY);
  plusButton(kit, plus);
  return { panel, icon, label, plus, width };
}

/**
 * Figma "HUD/Plus button" (13:19): a 28-unit cream circle with its soft shadow and a 16-unit ink plus
 * of two 5.3-wide rounded bars, centred on the parent's origin.
 */
function plusButton(kit: HudKit, parent: Container) {
  kit.pill(parent, -14, -14, 28, 28);
  const bar = 5.3, length = 16;
  const glyph = new Graphics();
  glyph.roundRect(-bar / 2, -length / 2, bar, length, bar / 2).fill({ color: 0x000000, alpha: .18 });
  glyph.roundRect(-length / 2, -bar / 2, length, bar, bar / 2).fill({ color: 0x000000, alpha: .18 });
  glyph.y = .8;
  const face = new Graphics();
  face.roundRect(-bar / 2, -length / 2, bar, length, bar / 2).fill(ink);
  face.roundRect(-length / 2, -bar / 2, length, bar, bar / 2).fill(ink);
  parent.addChild(glyph, face);
}
