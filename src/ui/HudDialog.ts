import { playSound } from '../audio/GameSound';
import { Container, Rectangle } from 'pixi.js';
import { HudInput } from './HudInput';
import { HudModal } from './HudModal';
import { HudKit } from './HudKit';

/** The art and the controls share a transform throughout the panel transition. */
export class HudDialog {
  readonly root = new Container();
  private readonly panelArea = new Rectangle();
  readonly face = new Container({ eventMode: 'static', hitArea: this.panelArea, interactiveChildren: false });
  readonly modal: HudModal;
  readonly input: HudInput;
  private readonly shade;
  private readonly reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  private source?: Container;
  private origin?: { x: number; y: number; width: number };
  private closeFace?: Container;
  private pressed = false;
  private pressScale = 1;
  private extent = { width: 1, height: 1, fit: 1, x: 0, y: 0 };
  private phase: 'idle' | 'enter' | 'exit' = 'idle';
  private transitionStart = 0;
  private progress = 1;
  private exitFrom = 1;
  private changingPage = false;

  constructor(private readonly kit: HudKit, title: string,
    private readonly dim: number, cancel: () => void, private readonly closed?: () => void) {
    this.shade = kit.rule(this.root, 0, 0, 390, 1, 0x241d17);
    this.root.addChild(this.face);
    this.root.visible = false;
    this.root.label = title;
    this.input = new HudInput(this.root);
    this.modal = new HudModal(this.root, () => { if (!this.closing) cancel(); });
    this.input.bindBackdrop(this.modal.shield, 'close');
  }

  get closing() { return this.phase === 'exit'; }

  open(source?: Container) {
    if (this.modal.open) return;
    this.changingPage = false;
    this.source = source;
    this.origin = undefined;
    this.measureSource();
    this.progress = this.reducedMotion.matches ? 1 : 0;
    this.phase = this.progress === 1 ? 'idle' : 'enter';
    this.transitionStart = performance.now();
    this.root.visible = true;
    this.input.root.eventMode = 'passive';
    this.modal.showModal();
    this.place();
  }

  /** Reuse the entrance motion for a new page inside the same modal, keeping the backdrop steady. */
  revealPage() {
    if (!this.modal.open || this.closing) return;
    playSound('tab');
    if (this.reducedMotion.matches) return;
    this.changingPage = true;
    this.origin = undefined;
    this.progress = 0;
    this.phase = 'enter';
    this.transitionStart = performance.now();
    this.place();
  }

  /** Native text focus must start at the final position, inside the opening tap. */
  finishEntrance() {
    if (this.phase !== 'enter') return;
    this.progress = 1;
    this.phase = 'idle';
    this.place();
  }

  private measureSource() {
    const source = this.source;
    if (!source?.parent || source.destroyed) return;
    const bounds = source.getBounds();
    if (!bounds.width || !bounds.height) return;
    const start = this.root.toLocal({ x: bounds.minX, y: bounds.minY });
    const end = this.root.toLocal({ x: bounds.maxX, y: bounds.maxY });
    this.origin = { x: (start.x + end.x) / 2, y: (start.y + end.y) / 2,
      width: Math.min(end.x - start.x, end.y - start.y) };
  }

  layout(width: number, height: number, viewHeight: number, top: number, bottom: number, alignment = .5) {
    const space = viewHeight - top - bottom;
    const fit = Math.min(1, Math.max(1, space - 12) / height);
    const x = (390 - width * fit) / 2;
    const y = top + (space - height * fit) * alignment;
    const last = this.extent;
    if (last.width === width && last.height === height && last.fit === fit && last.x === x && last.y === y &&
        this.shade.height === viewHeight) return;
    this.extent = { width, height, fit, x, y };
    this.panelArea.width = width;
    this.panelArea.height = height;
    this.shade.height = viewHeight;
    this.measureSource();
    this.place();
  }

  private place() {
    const { width, height, fit, x, y } = this.extent;
    const t = this.progress;
    const restX = x + width * fit / 2, restY = y + height * fit / 2;
    const startScale = this.origin ? Math.min(fit, this.origin.width / Math.max(width, height)) : fit * .97;
    const scale = startScale + (fit - startScale) * t;
    const left = restX + ((this.origin?.x ?? restX) - restX) * (1 - t) - width * scale / 2;
    const top = restY + ((this.origin?.y ?? restY + 6) - restY) * (1 - t) - height * scale / 2;
    this.face.position.set(left, top);
    this.face.scale.set(scale);
    this.face.alpha = Math.min(1, t * 2);
    this.shade.alpha = this.dim * (this.changingPage ? 1 : t);
    this.input.root.position.set(left, top);
    this.input.root.scale.set(scale);
  }

  close() {
    if (!this.modal.open || this.closing) return;
    this.measureSource();
    if (this.modal === HudModal.top) playSound('close');
    this.exitFrom = this.changingPage ? 1 : this.progress;
    this.changingPage = false;
    this.transitionStart = performance.now();
    this.phase = 'exit';
    this.input.root.eventMode = 'none';
    if (this.reducedMotion.matches || !this.exitFrom) this.finish();
  }

  closeImmediately() { if (this.modal.open) this.finish(); }

  private finish() {
    this.phase = 'idle';
    this.root.visible = false;
    this.modal.close(false);
    this.source = undefined;
    this.pressed = false;
    this.pressScale = 1;
    this.closed?.();
  }

  update(dt: number) {
    if (!this.modal.open) return;
    if (this.closeFace && !this.closeFace.destroyed && !this.pressed && this.pressScale < 1) {
      this.pressScale = Math.min(1, this.pressScale + dt);
      this.closeFace.scale.set(this.pressScale);
    }
    if (this.phase === 'idle') return;
    const exit = this.closing;
    const durationMs = exit ? 100 * Math.sqrt(this.exitFrom) : 150;
    const t = this.reducedMotion.matches ? 1 : Math.min(1, (performance.now() - this.transitionStart) / durationMs);
    this.progress = exit ? this.exitFrom * (1 - t * t * (3 - 2 * t)) : 1 - (1 - t) ** 3;
    this.place();
    if (t === 1) {
      if (exit) this.finish();
      else this.phase = 'idle';
    }
  }

  closeButton(x: number, y: number, label: string, activate: () => void, disabled = false) {
    const tile = this.face.addChild(new Container());
    this.closeFace = tile;
    tile.position.set(x, y);
    tile.scale.set(this.pressScale);
    this.kit.art(tile, 'close-button', 0, 0);
    this.input.set('close', { x: x - 27, y: y - 27, width: 54, height: 54 }, {
      label, disabled, activate,
      press: down => {
        this.pressed = down;
        tile.alpha = down ? .82 : 1;
        if (down && !this.reducedMotion.matches) { this.pressScale = .92; tile.scale.set(this.pressScale); }
      },
    });
  }

  destroy() {
    this.modal.destroy();
    this.input.destroy();
    this.root.destroy({ children: true });
  }
}
