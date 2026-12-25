import { Container, Sprite, type Texture } from 'pixi.js';
import { HudKit, cream } from '../HudKit';
import { HudModal } from '../HudModal';

export class EventCover {
  readonly root = new Container();
  private modal: HudModal;
  private field;
  private image = new Sprite();
  private text;
  constructor(kit: HudKit) {
    this.modal = new HudModal(this.root, () => {}, 'fullscreen');
    this.field = kit.rule(this.root, 0, 0, 390, 1, cream);
    this.root.addChild(this.image);
    this.image.anchor.set(0.5);
    this.text = kit.label(this.root, '', 195, 0, 20, undefined, true, 0.5);
    this.root.visible = false;
  }
  show(title: string, texture: Texture | undefined, height: number) {
    this.root.visible = true;
    this.root.renderable = true;
    this.field.height = height;
    this.text.text = title;
    this.text.y = height / 2 + 66;
    this.image.visible = !!texture;
    if (texture) {
      this.image.texture = texture;
      this.image.width = 360;
      this.image.height = 144;
      this.image.position.set(195, height / 2 - 36);
    }
    this.modal.showModal(false);
  }
  hide() {
    this.modal.close(false);
    this.root.visible = false;
  }
  destroy() {
    this.modal.destroy();
    this.root.destroy({ children: true });
  }
}
