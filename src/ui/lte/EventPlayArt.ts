import { Container } from 'pixi.js';
import { HudInput } from '../HudInput';
import { HudKit, ink, cream, shortOnDark } from '../HudKit';
import { UpgradeHold } from '../UpgradeHold';
export { portrait } from '../managers/ManagerArt';

export class PlayArt {
  constructor(
    readonly kit: HudKit,
    readonly face: Container,
    readonly input: HudInput
  ) {}
  clear() {
    this.face.removeChildren().forEach((child) => child.destroy({ children: true }));
    this.input.begin();
  }
  text(value: string, x: number, y: number, size: number, width: number, tint = ink) {
    const label = this.kit.label(this.face, value, x, y, size, tint, true, 0.5);
    label.scale.set(Math.min(1, width / Math.max(1, label.width)));
    return label;
  }
  button(
    id: string,
    title: string,
    x: number,
    y: number,
    width: number,
    height: number,
    activate: () => void,
    options: {
      dark?: boolean;
      icon?: string;
      iconOnly?: boolean;
      iconTint?: number;
      iconSize?: number;
      price?: string;
      short?: boolean;
      hold?: UpgradeHold;
      repeat?: () => boolean;
    } = {}
  ) {
    const button = this.face.addChild(new Container());
    button.position.set(x, y);
    this.kit.panel(button, options.dark ? 'action' : 'panel', 0, 0, width, height);
    const color = options.dark ? cream : ink;
    if (options.icon) {
      const y = options.iconOnly ? height / 2 - 1 : height * 0.35;
      this.kit.icon(button, options.icon, width / 2, y, options.iconSize ?? (options.iconOnly ? 27 : height * 0.42), options.iconTint ?? color);
    }
    if (!options.iconOnly) {
      const label = this.kit.label(
        button,
        title,
        width / 2,
        height * (options.icon ? 0.75 : options.price ? 0.32 : 0.5),
        14,
        color,
        true,
        0.5
      );
      label.scale.set(Math.min(1, (width - 12) / Math.max(1, label.width)));
    }
    if (options.price)
      this.kit.label(
        button,
        options.price,
        width / 2,
        height * 0.72,
        13,
        options.short ? shortOnDark : color,
        true,
        0.5
      );
    const press = (down: boolean) => {
      button.alpha = down ? 0.76 : 1;
    };
    const control =
      options.hold && options.repeat ? { hold: options.hold, activate: options.repeat } : { activate };
    this.input.set(
      id,
      { x, y, width, height },
      { label: title + (options.price ? ' ' + options.price : ''), press, ...control }
    );
  }
}
