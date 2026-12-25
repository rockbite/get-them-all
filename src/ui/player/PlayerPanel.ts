import type { LocaleId } from '../../localization';
import { inlineX, rightToLeft } from '../../localization/direction';
import { t } from '../../localization';
import { Container, Graphics } from 'pixi.js';
import { EventDialog } from '../lte/EventDialog';
import { ink, type ClayColor, type HudKit } from '../HudKit';

/** Player screens share the game's paper, inset and primary surfaces. The X overlaps the top edge. */
export class PlayerPanel extends EventDialog {
  width = 340;
  alignment = 0.5;
  private overhang = false;
  /** Figma keeps the close tile inside the panel, level with the title. */
  private titleY = 9;
  private readonly reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  private readonly motions = new Map<
    string,
    {
      from: number;
      value: number;
      target: number;
      start: number;
      duration: number;
      paint?: (value: number) => void;
    }
  >();

  // Controls bind again on a data refresh. Keep their displayed position while replacing the Pixi artwork.
  motion(id: string, initial: number, paint: (value: number) => void, duration = 140) {
    const state = this.motions.get(id) ?? {
      from: initial,
      value: initial,
      target: initial,
      start: 0,
      duration,
    };
    Object.assign(state, { paint, duration });
    this.motions.set(id, state);
    paint(state.value);
    const move = (target: number) => {
      if (state.target === target) return;
      state.from = state.value;
      state.target = target;
      state.start = performance.now();
      if (this.reducedMotion.matches) paint((state.value = target));
    };
    move(initial);
    return move;
  }
  private unbindMotion() {
    for (const state of this.motions.values()) state.paint = undefined;
  }
  override close() {
    if (!this.root.visible) return;
    this.dialog.close();
    if (!this.root.visible) this.clearHiddenPage();
  }
  private clearHiddenPage() {
    for (const child of this.face.removeChildren()) child.destroy({ children: true });
    this.motions.clear();
  }

  constructor(kit: HudKit) {
    super(kit, t('Player menu'));
  }

  frame(width: number, height: number, title: string, titleY: number) {
    this.unbindMotion();
    this.alignment = 0.5;
    this.width = width;
    this.overhang = true;
    this.titleY = titleY;
    this.height = height;
    for (const old of this.face.removeChildren()) old.destroy({ children: true });
    this.dialog.input.begin();
    this.kit.panel(this.face, 'panel', 0, 0, width, height);
    this.text(title, width / 2, titleY, 24, width - 110, true);
    this.dialog.input.set('panel-surface', { x: 0, y: 0, width, height }, { label: title, activate() {} });
  }
  override begin(height: number, title?: string) {
    this.unbindMotion();
    this.overhang = false;
    this.width = 340;
    this.alignment = 0.5;
    super.begin(height, title);
    this.dialog.input.describe('panel-surface', title ?? t('Player menu'));
  }
  override finish(close = true) {
    for (const [id, state] of this.motions) if (!state.paint) this.motions.delete(id);
    if (!this.overhang) {
      super.finish(close);
      return;
    }
    if (close) this.dialog.closeButton(inlineX(this.width, this.width - 29), this.titleY, t('Close'), () => this.cancel());
    this.dialog.input.end();
  }
  override layout(dt: number, h: number, top: number, bottom: number) {
    // Leave room for the overlapping close tile on short or landscape screens.
    this.dialog.layout(
      this.width,
      this.height,
      h,
      top + (this.overhang && h - top - bottom < this.height + 24 ? 10 : 0),
      bottom,
      this.alignment,
    );
    const wasOpen = this.root.visible;
    this.dialog.update(dt);
    if (wasOpen && !this.root.visible) {
      this.clearHiddenPage();
      return;
    }
    const now = performance.now();
    for (const state of this.motions.values()) {
      if (!state.paint || state.value === state.target) continue;
      const t = this.reducedMotion.matches ? 1 : Math.min(1, (now - state.start) / state.duration);
      state.value = t === 1 ? state.target : state.target + (state.from - state.target) * (1 - t) ** 3;
      state.paint(state.value);
    }
  }
  paragraph(value: string, x: number, y: number, size: number, width: number, bold = false) {
    const label = this.kit.label(this.face, value, x, y, size, ink, bold, 0.5);
    label.style.wordWrap = true;
    label.style.wordWrapWidth = width;
    label.style.align = 'center';
  }
  well(x: number, y: number, w: number, h: number) {
    const plate = this.kit.panel(this.face, 'quiet', x, y, w, h);
    plate.alpha = 0.53;
  }
  line(y: number, margin = 17) {
    this.kit.rule(this.face, margin, y, this.width - margin * 2, 1, 0xcdb9a6);
  }
  control(
    id: string,
    label: string,
    x: number,
    y: number,
    w: number,
    h: number,
    action: () => void,
    face?: Container,
    disabled = false,
  ) {
    const press =
      face &&
      this.motion(
        'press-' + id,
        0,
        (value) => {
          face.y = value * 1.75;
          face.alpha = 1 - value * 0.16;
        },
        85,
      );
    return this.dialog.input.set(
      id,
      { x, y, width: w, height: h },
      {
        label,
        disabled,
        activate: action,
        press: (down) => press?.(down ? 1 : 0),
      },
    );
  }
  checkbox(
    id: string,
    label: string,
    x: number,
    y: number,
    checked: boolean,
    disabled: boolean,
    toggle: () => void,
  ) {
    const face = this.face.addChild(new Container());
    face.addChild(
      new Graphics()
        .roundRect(x + 2, y + 2, 29, 29, 6)
        .fill(0xf8ebdc)
        .stroke({ width: 1.5, color: 0x907e6a }),
    );
    const active = face.addChild(new Graphics().roundRect(x + 2, y + 2, 29, 29, 6).fill(0x337eb8));
    const tick = this.kit.icon(face, 'check', x + 16.5, y + 16.5, 17, 0xffffff);
    const scale = tick.scale.x;
    this.motion(id + '-checked', checked ? 1 : 0, (fraction) => {
      active.alpha = tick.alpha = fraction;
      tick.scale.set(scale * (0.8 + fraction * 0.2));
    });
    this.control(id, label, x - 4, y - 4, 41, 41, toggle, face, disabled);
  }
  languageTile(id: string, language: { id: LocaleId; name: string }, x: number, y: number,
    width: number, height: number, select: () => void, selected = false) {
    const face = this.face.addChild(new Container());
    this.kit.panel(face, 'panel', x - 3, y - 3, width + 6, height + 6).tint = 0xfff6ea;
    const flagWidth = height >= 35 ? 26 : 22;
    const middle = y + height / 2 - 1;
    this.kit.icon(face, 'locale-' + language.id, x + 8 + flagWidth / 2, middle, flagWidth, 0xffffff);
    const start = 8 + flagWidth + 7;
    const room = width - start - (id === 'language' ? 8 : 21);
    const label = this.kit.label(face, language.name, x + start, middle, height >= 35 ? 14 : 13, ink, true);
    label.style.align = 'left';
    if (height >= 35 && label.width > room && language.name.includes(' ')) {
      label.style.wordWrap = true;
      label.style.wordWrapWidth = room;
    }
    label.scale.set(Math.min(1, room / Math.max(1, label.width), (height - 5) / Math.max(1, label.height)));
    if (selected) this.kit.icon(face, 'check', x + width - 11, middle, 13, ink);
    this.control(id, language.name, x, y, width, height, select, face);
  }

  tile(
    id: string,
    label: string,
    x: number,
    y: number,
    w: number,
    h: number,
    action: () => void,
    options: { icon?: string; caption?: string; tint?: number; glyphSize?: number; disabled?: boolean; clay?: ClayColor } = {},
  ) {
    const face = this.face.addChild(new Container());
    // A clay tile keeps Figma's raised button edge below the same face.
    if (options.clay) this.kit.clay(face, options.clay, x, y, w, h + 4);
    else this.kit.panel(face, 'panel', x - 3, y - 3, w + 6, h + 6).tint = options.tint ?? 0xfff6ea;
    const caption = options.caption ?? label, textColor = options.clay === 'red' ? 0xffffff : ink;
    const center = x + w / 2,
      middle = y + h / 2 - 1,
      glyph = options.glyphSize ?? 19;
    let iconX = center;
    if (caption) {
      const label = this.kit.label(face, caption, center, middle, 15, textColor, true, 0.5);
      const inset = options.icon ? glyph + 14 : 8;
      const maxWidth = w - inset - 8;
      if (h >= 40 && label.width > maxWidth / 0.82) {
        label.style.wordWrap = true;
        label.style.wordWrapWidth = maxWidth;
        label.style.align = 'center';
      }
      label.scale.set(Math.min(1, maxWidth / Math.max(1, label.width), (h - 6) / Math.max(1, label.height)));
      if (options.icon && w < 200) {
        const groupWidth = glyph + 6 + label.width;
        iconX = center - groupWidth / 2 + glyph / 2;
        label.x = iconX + glyph / 2 + 6 + label.width / 2;
      } else if (options.icon) iconX = x + 22;
      if (rightToLeft()) {
        iconX = 2 * center - iconX;
        label.x = 2 * center - label.x;
      }
    }
    if (options.icon) this.kit.icon(face, options.icon, iconX, middle, glyph, textColor);
    this.control(id, label, x, y, w, h, action, face, options.disabled);
  }
}
