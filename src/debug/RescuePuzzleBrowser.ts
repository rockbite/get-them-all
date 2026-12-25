import { Container } from 'pixi.js';
import { rescueLayouts } from '../game/minigame/RescueLayout';
import { localeRevision, t } from '../localization';
import { HudDialog } from '../ui/HudDialog';
import { hudBottomInset } from '../ui/hudBottomInset';
import { HudKit, ink, muted, type ClayColor } from '../ui/HudKit';
import { RescuePuzzleFeedback, type RescueRating } from './RescuePuzzleFeedback';

/** A single Pixi page for the ten selected puzzles and device-local playtest ratings. */
export class RescuePuzzleBrowser {
  readonly dialog: HudDialog;
  readonly feedback = new RescuePuzzleFeedback(localStorage);
  private last?: number;
  private pending?: number;
  private language = -1;
  private error = false;
  private width = 0;
  private height = 0;
  private top = 0;
  private bottom = 0;

  constructor(private readonly kit: HudKit, private readonly host: HTMLElement, stage: Container,
    private readonly play: (id: number, done: () => void) => void) {
    this.dialog = new HudDialog(kit, 'Puzzle browser', .45, () => this.dialog.close(), () => {
      const id = this.pending; this.pending = undefined;
      if (id !== undefined) { this.last = id; this.play(id, () => this.open()); }
    });
    stage.addChild(this.dialog.root);
  }

  open() {
    this.error = false; this.draw();
    const root = this.dialog.root;
    root.parent?.setChildIndex(root, root.parent.children.length - 1);
    this.width = 0; this.update(0); this.dialog.open();
  }

  private launch(id: number) {
    if (this.dialog.closing || this.pending !== undefined) return;
    this.pending = id; this.dialog.close();
  }

  private button(id: string, label: string, x: number, y: number, width: number, height: number,
    color: ClayColor, activate: () => void, disabled = false) {
    const face = this.dialog.face.addChild(new Container());
    const plate = this.kit.clay(face, color, x, y, width, height);
    const text = this.kit.label(face, label, x + width / 2, y + height / 2 - 2, 15, ink, true, .5);
    text.scale.set(Math.min(1, (width - 10) / Math.max(1, text.width)));
    this.dialog.input.set(id, { x, y, width, height }, { label, activate, disabled,
      press: down => { face.y = down ? 2 : 0; plate.tint = down ? 0xe4e0dc : 0xffffff; } });
    if (disabled) face.alpha = .45;
  }

  private rate(rating: RescueRating) {
    if (this.last === undefined) return;
    try { this.feedback.set(this.last, rating); this.error = false; }
    catch { this.error = true; }
    this.draw();
  }

  private draw() {
    this.language = localeRevision();
    const face = this.dialog.face;
    for (const child of face.removeChildren()) child.destroy({ children: true });
    this.dialog.input.begin();
    this.kit.panel(face, 'panel', 0, 0, 340, 452);
    const title = this.kit.label(face, t('Puzzle lab'), 158, 32, 26, ink, 'black', .5);
    title.scale.set(Math.min(1, 240 / Math.max(1, title.width)));
    this.dialog.closeButton(309, 28, t('Close'), () => this.dialog.close());
    const layouts = rescueLayouts;
    layouts.forEach((layout, i) => this.button(`puzzle-${layout.id}`, t('Puzzle {id}', { id: layout.id }),
      24 + i % 2 * 150, 70 + Math.floor(i / 2) * 43, 142, 36, 'blue', () => this.launch(layout.id)));
    this.button('random', t('Random puzzle'), 24, 295, 292, 44, 'yellow', () => {
      const choices = layouts.filter(layout => layout.id !== this.last);
      this.launch(choices[Math.floor(Math.random() * choices.length)].id);
    });
    const last = this.last;
    const prompt = this.kit.label(face, last === undefined ? t('Play a puzzle to rate it.') : t('Rate puzzle {id}', { id: last }),
      170, 367, 15, muted, true, .5);
    prompt.scale.set(Math.min(1, 292 / Math.max(1, prompt.width)));
    const labels = [t('Too easy'), t('Just right'), t('Too hard')];
    (['easy', 'right', 'hard'] as const).forEach((rating, i) => this.button(`rate-${rating}`, labels[i],
      24 + i * 100, 386, 92, 34, last !== undefined && this.feedback.get(last) === rating ? 'yellow' : 'gray',
      () => this.rate(rating), last === undefined));
    if (this.error || last !== undefined && this.feedback.get(last)) {
      const message = this.error ? t('Could not save your choice. Please try again.') : t('Saved on device');
      const label = this.kit.label(face, message, 170, 438, 12, muted, false, .5);
      label.scale.set(Math.min(1, 300 / Math.max(1, label.width)));
    }
    this.dialog.input.end();
  }

  update(dt: number) {
    const width = this.host.clientWidth, height = this.host.clientHeight;
    if (width !== this.width || height !== this.height) {
      this.width = width; this.height = height;
      const scale = Math.max(1, width) / 390, style = getComputedStyle(this.host);
      this.top = parseFloat(style.getPropertyValue('--hud-top')) / scale || 0;
      this.bottom = hudBottomInset(style, scale);
      this.dialog.layout(340, 452, height / scale, this.top, this.bottom);
    }
    if (!this.dialog.root.visible) return;
    if (this.language !== localeRevision()) this.draw();
    this.dialog.update(dt);
  }
  destroy() { this.pending = undefined; this.dialog.destroy(); }
}
