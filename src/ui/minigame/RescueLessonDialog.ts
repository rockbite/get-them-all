import { Container, Sprite, Texture } from 'pixi.js';
import type { WebGPURenderer } from 'three/webgpu';
import type { RescueDemoCast, RescueDemoScene } from '../../game/minigame/RescueDemoScene';
import { localeRevision, t } from '../../localization';
import { HudDialog } from '../HudDialog';
import { HudKit, ink, muted } from '../HudKit';
import { HudModal } from '../HudModal';

/** An animated entry briefing owns its cast and modal; the real puzzle stays untouched underneath. */
export abstract class RescueLessonDialog<Demo extends RescueDemoCast & { update(dt: number, reduced?: boolean): void }> {
  readonly dialog: HudDialog;
  protected readonly movie: Container;
  protected readonly anchor = { x: 0, y: 0 };
  private readonly live: Texture;
  private readonly title;
  private readonly copy;
  private readonly button = new Container({ visible: false });
  private readonly buttonLabel;
  private readonly reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
  private language = -1;
  private shownCopy?: string;
  private ready = false;

  constructor(kit: HudKit, name: string, protected readonly scene: RescueDemoScene<Demo>, private readonly viewed: () => void) {
    this.live = Texture.from(this.scene.canvas);
    this.scene.onDraw = () => this.live.source.update();
    this.dialog = new HudDialog(kit, name, .45, () => {
      if (this.ready) this.dialog.close();
    });
    const face = this.dialog.face;
    kit.panel(face, 'panel', 0, 0, 340, 450);
    this.title = kit.label(face, '', 170, 38, 23, ink, 'black', .5);
    this.movie = face.addChild(new Container({ eventMode: 'none' }));
    this.movie.position.set(20, 72);
    const image = this.movie.addChild(new Sprite(this.live));
    image.width = 300; image.height = 210;
    this.copy = kit.label(face, '', 170, 326, 17, muted, true, .5);
    this.copy.style.wordWrap = true; this.copy.style.wordWrapWidth = 290;
    this.copy.style.lineHeight = 22; this.copy.style.align = 'center';
    face.addChild(this.button);
    this.button.position.set(28, 389);
    kit.clay(this.button, 'blue', 0, 0, 284, 44);
    this.buttonLabel = kit.label(this.button, '', 142, 20, 18, ink, true, .5);
  }

  protected abstract titleText(): string;
  /** The line under the animation at this moment. */
  protected abstract copyText(): string;
  /** Overlays and sounds that follow the animation. */
  protected abstract animate(): void;
  protected restart() {}

  get active() { return this.dialog.root.visible; }

  open() {
    this.scene.reset();
    this.ready = false;
    this.language = -1;
    this.button.visible = false;
    this.dialog.input.begin(); this.dialog.input.end();
    this.restart();
    this.refreshCopy();
    this.dialog.open();
  }

  private refreshCopy() {
    const copy = this.copyText();
    if (this.language === localeRevision() && this.shownCopy === copy) return;
    this.language = localeRevision(); this.shownCopy = copy;
    this.title.text = this.titleText();
    this.title.scale.set(1);
    this.title.scale.set(Math.min(1, 300 / Math.max(1, this.title.width)));
    this.copy.text = copy;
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
    this.scene.demo.update(dt, this.reduced.matches);
    this.animate();
    this.refreshCopy();
    if (this.scene.demo.complete && !this.ready) {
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
