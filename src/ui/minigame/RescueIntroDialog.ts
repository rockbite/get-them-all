import { Container, Sprite, Texture } from 'pixi.js';
import type { WebGPURenderer } from 'three/webgpu';
import { playSound } from '../../audio/GameSound';
import { RescueDemoScene } from '../../game/minigame/RescueDemoScene';
import type { SceneSettings } from '../../game/settings';
import type { RescueContext } from '../../game/minigame/RescueContext';
import { localeRevision, t } from '../../localization';
import { HudDialog } from '../HudDialog';
import { HudKit, ink, muted } from '../HudKit';
import { HudModal } from '../HudModal';

/** Entry briefing owns its cast and modal; the real puzzle stays untouched underneath. */
export class RescueIntroDialog {
  readonly dialog: HudDialog;
  private readonly scene: RescueDemoScene;
  private readonly live: Texture;
  private readonly title;
  private readonly copy;
  private readonly button = new Container({ visible: false });
  private readonly buttonLabel;
  private readonly gems: Container[] = [];
  private readonly anchor = { x: 0, y: 0 };
  private readonly reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
  private language = -1;
  private copyStage = -1;
  private ready = false;
  private gemSound = false;

  constructor(kit: HudKit, world: RescueContext, settings: SceneSettings, private readonly viewed: () => void) {
    this.scene = new RescueDemoScene(world, settings);
    this.live = Texture.from(this.scene.canvas);
    this.scene.onDraw = () => this.live.source.update();
    this.dialog = new HudDialog(kit, 'Rescue introduction', .45, () => {
      if (this.ready) this.dialog.close();
    });
    const face = this.dialog.face;
    kit.panel(face, 'panel', 0, 0, 340, 450);
    this.title = kit.label(face, '', 170, 38, 23, ink, 'black', .5);
    const movie = face.addChild(new Container({ eventMode: 'none' }));
    movie.position.set(20, 72);
    const image = movie.addChild(new Sprite(this.live));
    image.width = 300; image.height = 210;
    for (let i = 0; i < 2; i++) {
      const gem = movie.addChild(new Container({ visible: false }));
      kit.icon(gem, 'gem', 0, 0, 27, 0xffffff);
      const shine = kit.icon(gem, 'offer-sparkle', 12, -10, 12, 0xffffff);
      shine.alpha = .8;
      this.gems.push(gem);
    }
    this.copy = kit.label(face, '', 170, 326, 17, muted, true, .5);
    this.copy.style.wordWrap = true; this.copy.style.wordWrapWidth = 290;
    this.copy.style.lineHeight = 22; this.copy.style.align = 'center';
    face.addChild(this.button);
    this.button.position.set(28, 389);
    kit.clay(this.button, 'blue', 0, 0, 284, 44);
    this.buttonLabel = kit.label(this.button, '', 142, 20, 18, ink, true, .5);
  }

  get active() { return this.dialog.root.visible; }

  open() {
    this.scene.reset();
    this.ready = this.gemSound = false;
    this.copyStage = -1; this.language = -1;
    this.button.visible = false;
    this.dialog.input.begin(); this.dialog.input.end();
    for (const gem of this.gems) gem.visible = false;
    this.refreshCopy();
    this.dialog.open();
  }

  private refreshCopy() {
    this.language = localeRevision();
    this.title.text = t('Protect the survivors');
    this.title.scale.set(1);
    this.title.scale.set(Math.min(1, 300 / Math.max(1, this.title.width)));
    const stage = this.scene.demo.complete ? 2 : this.scene.demo.showingGems ? 1 : 0;
    this.copyStage = stage;
    this.copy.text = stage === 2 ? t('Keep zombies away from survivors. Turn the doors to rescue them and collect their gems.')
      : stage === 1 ? t('Every survivor carries a gem.') : '';
    this.copy.scale.set(1);
    this.copy.scale.set(Math.min(1, 88 / Math.max(1, this.copy.height)));
    this.buttonLabel.text = t('Got it');
    this.buttonLabel.scale.set(1);
    this.buttonLabel.scale.set(Math.min(1, 250 / Math.max(1, this.buttonLabel.width)));
    this.dialog.input.describe('got-it', t('Got it'));
  }

  update(dt: number, height: number, top: number, bottom: number) {
    if (!this.active) return;
    this.dialog.layout(340, 450, height, top, bottom);
    this.dialog.update(dt);
    if (document.hidden || HudModal.top !== this.dialog.modal || this.dialog.closing) return;
    const demo = this.scene.demo;
    demo.update(dt, this.reduced.matches);
    if (demo.showingGems && !this.gemSound) { this.gemSound = true; playSound('gemCollect'); }
    for (let i = 0; i < this.gems.length; i++) {
      const gem = this.gems[i];
      this.scene.projectPerson(i, this.anchor);
      gem.visible = demo.gemReveal > 0 && demo.gemPocket < 1;
      gem.position.set(this.anchor.x + demo.gemPocket * (i ? -7 : 7),
        this.anchor.y + 20 * demo.gemPocket + (1 - demo.gemReveal) * 12);
      gem.scale.set(demo.gemReveal * (1 - .85 * demo.gemPocket));
      gem.alpha = 1 - demo.gemPocket;
    }
    const stage = demo.complete ? 2 : demo.showingGems ? 1 : 0;
    if (this.language !== localeRevision() || this.copyStage !== stage) this.refreshCopy();
    if (demo.complete && !this.ready) {
      this.viewed();
      this.ready = this.button.visible = true;
      this.dialog.input.begin();
      this.dialog.input.set('got-it', { x: 28, y: 389, width: 284, height: 44 }, {
        label: t('Got it'), activate: () => this.dialog.close(),
        press: down => { this.button.y = down ? 391 : 389; this.button.tint = down ? 0xe4e0dc : 0xffffff; },
      });
      this.dialog.input.end();
      this.dialog.input.focus('got-it');
    }
  }

  render(renderer: WebGPURenderer) { if (this.active) this.scene.render(renderer); }
  close() { this.dialog.closeImmediately(); }
  destroy() { this.dialog.destroy(); this.live.destroy(true); this.scene.destroy(); }
}
