import { formatRings } from '../../game-data/formatAmount';
import { rescueLayouts } from '../../game/minigame/RescueLayout';
import { localeRevision, t } from '../../localization';
import { HudKit, muted } from '../HudKit';
import { KeyboardViewport } from '../KeyboardViewport';
import { PlayerPanel } from '../player/PlayerPanel';
import { PlayerTextEntry } from '../player/PlayerTextEntry';
import { homeFrame, type HomeFrame } from './HomeLayout';
import type { HomeCallbacks, HomeModel } from './HomeModel';

/** Local profile retains the original editing and modal behavior without online account links. */
export class HomeProfile {
  private readonly panel: PlayerPanel;
  private readonly entry: PlayerTextEntry;
  private readonly keyboard: KeyboardViewport;
  private editing = false;
  private language = -1;
  private revision = -1;
  private error = false;
  private frame: HomeFrame;
  get root() { return this.panel.root; }

  constructor(kit: HudKit, host: HTMLElement, private readonly model: HomeModel, private readonly callbacks: HomeCallbacks) {
    this.panel = new PlayerPanel(kit);
    this.frame = homeFrame(host);
    this.keyboard = new KeyboardViewport(host, () => {});
    this.entry = new PlayerTextEntry(host, this.panel, () => this.draw(), name => {
      try {
        this.callbacks.setProfileName?.(name);
        this.entry.stop(); this.editing = false; this.error = false;
      } catch { this.error = true; }
      this.draw();
    });
    this.panel.cancel = () => {
      if (this.editing) {
        this.entry.stop(); this.editing = false; this.error = false;
        this.draw(); this.panel.dialog.revealPage();
      } else this.panel.close();
    };
  }

  open() {
    this.entry.stop();
    this.editing = false;
    this.error = false;
    this.draw();
    this.panel.open();
  }

  private draw() {
    this.language = localeRevision();
    this.revision = this.model.revision;
    const p = this.panel;
    if (this.editing) {
      this.entry.draw(false, this.error ? t('Could not save. Tap to retry.') : '');
      p.finish();
      return;
    }
    p.begin(318, t('Profile'));
    p.kit.icon(p.face, 'people', 170, 92, 38);
    p.text(this.model.profileName || t('Player'), 170, 134, 23, 290, true);
    p.text(t('Saved on device'), 170, 160, 12, 290, false, muted);
    p.well(20, 181, 300, 38);
    p.text(t('{count}/{total} levels completed', { count: this.model.completedCount, total: rescueLayouts.length }), 170, 200, 14, 280, true);
    p.text(t('Gems: {amount}', { amount: formatRings(this.model.gems) }), 170, 237, 15, 280, true);
    if (this.callbacks.setProfileName) p.button('edit-name', t('Edit username'), 24, 263, 292, 38, () => {
      this.editing = true; this.error = false;
      this.entry.start('name', this.model.profileName ?? '');
      this.draw();
      // Mobile keyboard focus must begin at the new panel's final bounds during this tap.
      this.panel.layout(0, this.frame.height, this.frame.top, Math.max(this.frame.bottom, this.keyboard.bottom));
      this.entry.focus();
    }, false, true);
    p.finish();
  }

  update(dt: number, frame: HomeFrame) {
    this.frame = frame;
    if (!this.root.visible) return;
    if (this.language !== localeRevision() || this.revision !== this.model.revision) this.draw();
    this.panel.layout(dt, frame.height, frame.top, Math.max(frame.bottom, this.keyboard.bottom));
  }

  destroy() { this.entry.stop(); this.keyboard.destroy(); this.panel.destroy(); }
}
