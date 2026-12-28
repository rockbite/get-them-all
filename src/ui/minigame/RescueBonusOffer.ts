import { Container, Sprite, Texture } from 'pixi.js';
import type { WebGPURenderer } from 'three/webgpu';
import { formatRings } from '../../game-data/formatAmount';
import { RescueDemo } from '../../game/minigame/RescueDemo';
import { RescueDemoScene, revolvingDoorStage } from '../../game/minigame/RescueDemoScene';
import { rescueMaximumReward, type RescueLayout } from '../../game/minigame/RescueLayout';
import type { SceneSettings } from '../../game/settings';
import type { World } from '../../game/World';
import { localeRevision, t } from '../../localization';
import { HudDialog } from '../HudDialog';
import { HudKit, ink, muted, placeInline, type ClayColor } from '../HudKit';

/** A campaign invitation. Selection completes once, after the modal has released input. */
export class RescueBonusOffer {
  readonly dialog: HudDialog;
  private readonly scene: RescueDemoScene<RescueDemo>;
  private readonly live: Texture;
  private readonly title;
  private readonly reward = new Container({ eventMode: 'none' });
  private readonly gem;
  private readonly amount;
  private readonly description;
  private readonly play;
  private readonly next;
  private language = -1;
  private maximum = '';
  private playBonus?: () => void;
  private nextLevel?: () => void;
  private selected?: () => void;
  private onChoice?: (play: boolean) => boolean | void;

  constructor(kit: HudKit, world: World, settings: SceneSettings) {
    this.scene = new RescueDemoScene(world, settings, new RescueDemo(), revolvingDoorStage);
    this.live = Texture.from(this.scene.canvas);
    this.scene.onDraw = () => this.live.source.update();
    this.dialog = new HudDialog(kit, 'Bonus level offer', .45, () => this.choose(false), () => {
      const selected = this.selected;
      this.selected = this.playBonus = this.nextLevel = undefined;
      this.onChoice = undefined;
      selected?.();
    });
    const face = this.dialog.face;
    kit.panel(face, 'panel', 0, 0, 340, 510);
    this.title = kit.label(face, '', 170, 37, 30, ink, 'black', .5);
    const preview = face.addChild(new Sprite(this.live));
    preview.position.set(20, 62); preview.width = 300; preview.height = 210;
    kit.panel(face, 'panel', 28, 276, 284, 54);
    face.addChild(this.reward);
    this.reward.position.set(170, 303);
    this.gem = kit.icon(this.reward, 'gem', 0, 0, 36, 0xffffff);
    this.amount = kit.label(this.reward, '', 0, 0, 21, ink, true);
    this.description = kit.label(face, '', 170, 356, 16, muted, true, .5);
    this.description.style.wordWrap = true; this.description.style.wordWrapWidth = 286;
    this.description.style.lineHeight = 20; this.description.style.align = 'center';
    this.play = this.button(kit, 'play-bonus', 388, 'yellow', () => this.choose(true));
    this.next = this.button(kit, 'next-level', 446, 'blue', () => this.choose(false));
  }

  private button(kit: HudKit, id: string, y: number, color: ClayColor, activate: () => void) {
    const face = this.dialog.face.addChild(new Container());
    face.position.set(28, y);
    const plate = kit.clay(face, color, 0, 0, 284, 46);
    const label = kit.label(face, '', 142, 21, 21, ink, true, .5);
    this.dialog.input.set(id, { x: 28, y, width: 284, height: 46 }, {
      label: '', activate,
      press: down => { face.y = y + (down ? 2 : 0); plate.tint = down ? 0xe4e0dc : 0xffffff; },
    });
    return label;
  }

  get active() { return this.dialog.root.visible; }

  open(layout: RescueLayout, play: () => void, next: () => void, onChoice: (play: boolean) => boolean | void) {
    if (this.active) return false;
    this.playBonus = play; this.nextLevel = next; this.selected = undefined;
    this.maximum = formatRings(rescueMaximumReward(layout));
    this.scene.demo.showProtection(); this.scene.invalidate();
    this.refreshCopy();
    const root = this.dialog.root;
    root.parent?.setChildIndex(root, root.parent.children.length - 1);
    this.dialog.open();
    this.dialog.input.focus('play-bonus');
    this.onChoice = onChoice;
    return true;
  }

  private choose(play: boolean) {
    if (!this.active || this.dialog.closing || this.selected) return;
    // A failed save keeps the invitation actionable and must not open an unrecorded puzzle.
    if (this.onChoice?.(play) === false) return;
    this.selected = play ? this.playBonus : this.nextLevel;
    this.dialog.close();
  }

  private refreshCopy() {
    this.language = localeRevision();
    this.title.text = t('Bonus Level!');
    this.title.scale.set(1); this.title.scale.set(Math.min(1, 300 / Math.max(1, this.title.width)));
    this.amount.text = t('Up to {amount} gems', { amount: this.maximum });
    const span = placeInline([this.gem, this.amount], 0, 0, 10, .5);
    this.reward.scale.set(Math.min(1, 252 / span));
    this.description.text = t('Keep survivors safe. Collect their gems.');
    this.description.scale.set(1); this.description.scale.set(Math.min(1, 42 / Math.max(1, this.description.height)));
    this.play.text = t('Play bonus'); this.next.text = t('Next level');
    for (const label of [this.play, this.next]) {
      label.scale.set(1); label.scale.set(Math.min(1, 252 / Math.max(1, label.width)));
    }
    this.dialog.input.describe('play-bonus', this.play.text);
    this.dialog.input.describe('next-level', this.next.text);
  }

  update(dt: number, height: number, top: number, bottom: number) {
    if (!this.active) return;
    this.dialog.layout(340, 510, height, top, bottom);
    if (this.language !== localeRevision()) this.refreshCopy();
    this.dialog.update(dt);
  }

  render(renderer: WebGPURenderer) { if (this.active) this.scene.render(renderer); }
  destroy() {
    this.selected = this.playBonus = this.nextLevel = undefined;
    this.onChoice = undefined;
    this.dialog.destroy(); this.live.destroy(true); this.scene.destroy();
  }
}
