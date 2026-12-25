import { inlineX, rightToLeft } from '../../localization/direction';
import { t } from '../../localization';
import { Sprite, type Texture } from 'pixi.js';
import { HudDialog } from '../HudDialog';
import { HudKit, ink } from '../HudKit';

/** Event panels reuse the campaign dialog's focus trap, shield, press handling and safe-area fit. */
export class EventDialog {
  readonly dialog: HudDialog;
  readonly root;
  readonly face;
  height = 472;
  cancel: () => void = () => this.close();
  constructor(readonly kit: HudKit, title: string) {
    this.dialog = new HudDialog(kit, title, 0.52, () => this.cancel());
    this.root = this.dialog.root;
    this.face = this.dialog.face;
  }
  begin(height: number, title?: string) {
    this.height = height;
    for (const child of this.face.removeChildren()) child.destroy({ children: true });
    this.dialog.input.begin();
    if (title) this.kit.dialogPanel(this.face, 0, 340, height, title);
    else this.kit.panel(this.face, 'panel', 0, 0, 340, height);
    this.dialog.input.set(
      'panel-surface',
      { x: 0, y: 0, width: 340, height },
      { label: t('Event dialog'), activate() {} }
    );
  }
  text(value: string, x: number, y: number, size = 14, width = 300, bold = false, color = ink, anchor = 0.5) {
    // The slot also contains independent icons or a button. Align inside its existing bounds.
    const edge = rightToLeft() ? 1 - anchor : anchor;
    const label = this.kit.label(this.face, value, x + (edge - anchor) * width, y, size, color, bold, edge);
    label.scale.set(Math.min(1, width / Math.max(1, label.getLocalBounds().width)));
    return label;
  }
  image(texture: Texture | undefined, x: number, y: number, width: number, height: number) {
    if (!texture) return;
    const image = this.face.addChild(new Sprite(texture));
    image.position.set(x, y);
    image.width = width;
    image.height = height;
    return image;
  }
  button(
    id: string,
    title: string,
    x: number,
    y: number,
    width: number,
    height: number,
    action: () => void,
    disabled = false,
    primary = false,
    labelColor?: number,
    /** Figma draws secondary actions such as Cancel, Retry and paging on peach clay. */
    tone: 'buy' | 'continue' = 'buy',
    /** The clay of a primary button: blue, or green for Figma's "Okay". */
    primaryColor: 'blue' | 'green' = 'blue',
  ) {
    let press: (down: boolean) => void;
    if (primary && !disabled) {
      press = this.kit.finishButton(this.face, title, x, y, width, height, primaryColor === 'green' ? 18 : 17, 0, primaryColor).press;
    } else {
      const control = this.kit.dialogButton(this.face, disabled ? 'continue' : tone, x + 2, y + 2, width - 4, height - 4, disabled);
      const label = this.kit.label(control.face, title, x + width / 2, y + height / 2, 14, labelColor ?? control.color, true, .5);
      label.scale.set(Math.min(1, (width - 12) / Math.max(1, label.width)));
      press = control.press;
    }
    this.dialog.input.set(id, { x, y, width, height }, { label: title, disabled, activate: action, press });
  }
  finish(close = true) {
    if (close) this.dialog.closeButton(inlineX(340, 310), 32, t('Close'), () => this.cancel());
    this.dialog.input.end();
  }
  layout(dt: number, h: number, top: number, bottom: number) {
    this.dialog.layout(340, this.height, h, top, bottom);
    this.dialog.update(dt);
  }
  open() {
    this.dialog.open();
  }
  close() {
    this.dialog.closeImmediately();
  }
  destroy() {
    this.dialog.destroy();
  }
}
