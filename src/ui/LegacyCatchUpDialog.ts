import { t } from '../localization';
import { HudDialog } from './HudDialog';
import { type HudKit, ink } from './HudKit';
import { HudModal } from './HudModal';

export interface LegacyCatchUpChoice {
  readonly legacyCatchUpIndex?: number;
  chooseLegacyCatchUp(accept: boolean): boolean;
}

/** One invitation per session. Escape and Later leave the saved choice open. */
export class LegacyCatchUpDialog {
  private readonly dialog: HudDialog;
  private offered = false;
  get root() { return this.dialog.root; }

  constructor(private readonly kit: HudKit, private readonly game: LegacyCatchUpChoice,
    private readonly isBusy: () => boolean) {
    this.dialog = new HudDialog(kit, 'legacy-catch-up', .58, () => this.dialog.close());
  }

  update(dt: number, height: number, top: number, bottom: number, blocked: boolean) {
    const target = this.game.legacyCatchUpIndex;
    if (!this.offered && !blocked && !this.isBusy() && !HudModal.active && target !== undefined) {
      this.offered = true;
      const { dialog, kit } = this;
      const width = 340;
      kit.dialogPanel(dialog.face, 0, width, 335, t('Your original gate'));
      const body = kit.label(dialog.face, t('Your old gate unlocked Venue {venue}. Move there with your items and finish rewards? Stations and rings start fresh.', { venue: target + 1 }),
        width / 2, 119, 16, ink, false, .5);
      body.style.align = 'center';
      body.style.wordWrap = true;
      body.style.wordWrapWidth = width - 42;
      if (body.height > 90) body.scale.set(90 / body.height);
      const error = kit.label(dialog.face, '', width / 2, 317, 13, ink, true, .5);
      const choices = [
        { label: t('Move to Venue {venue}', { venue: target + 1 }), value: true },
        { label: t('Decline the move'), value: false },
        { label: t('Later'), value: undefined },
      ];
      choices.forEach(({ label, value }, i) => {
        const x = 20, y = 173 + 45 * i, w = width - 2 * x, h = 38;
        const button = kit.dialogButton(dialog.face, i === 0 ? 'primary' : 'continue', x, y, w, h, false);
        const text = kit.label(button.face, label, width / 2, y + h / 2, 17, button.color, true, .5);
        if (text.width > w - 20) text.scale.set((w - 20) / text.width);
        dialog.input.set(value === undefined ? 'close' : 'legacy-choice-' + i, { x, y, width: w, height: h }, {
          label, press: button.press, activate: () => {
            try {
              if (value !== undefined && (this.isBusy() || !this.game.chooseLegacyCatchUp(value))) {
                error.text = t('Try again.');
                return;
              }
              dialog.close();
            } catch { error.text = t('Try again.'); }
          },
        });
      });
      dialog.open();
    }
    if (this.dialog.modal.open) {
      this.dialog.layout(340, 335, height, top, bottom);
      this.dialog.update(dt);
    }
  }

  destroy() { this.dialog.destroy(); }
}
