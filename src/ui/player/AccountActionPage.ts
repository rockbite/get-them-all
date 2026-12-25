import { t } from '../../localization';
import { hudNavigation } from '../HudModal';
import { Graphics, NineSliceSprite } from 'pixi.js';
import type { AccountAction } from '../../accounts/AccountActions';
import { ink, muted } from '../HudKit';
import type { PlayerPanel } from './PlayerPanel';

export class AccountActionPage {
  private confirmed = false;
  private holdStart?: number;
  private showHold?: (progress: number) => void;
  reset() {
    this.confirmed = false;
    this.holdStart = undefined;
    this.showHold = undefined;
  }
  update(submit: () => void) {
    if (this.holdStart === undefined) return;
    const progress = Math.min(1, (performance.now() - this.holdStart) / 5000);
    this.showHold?.(progress);
    if (progress === 1) {
      this.holdStart = undefined;
      hudNavigation.cancel();
      submit();
    }
  }
  draw(p: PlayerPanel, kind: AccountAction, busy: boolean, redraw: () => void, submit: () => void) {
    const deleting = kind === 'delete',
      title = deleting ? t('Delete account') : t('Start over');
    p.frame(360, 454, title, 42);
    p.paragraph(deleting
      ? t('Your player, cloud backup and event progress will be deleted.')
      : t('Restart the campaign from the first venue on every device.'),
      180, 99, 15, 321, true);
    p.paragraph(deleting
      ? t('Your sign-in links and transfer key will stop working.')
      : t('Keep your profile, gems, purchases and event progress. Stations, managers, quests and campaign statistics start fresh.'),
      180, 177, 15, 321);
    p.text(
      deleting ? t('This action is irreversible.') : t('An internet connection is required.'),
      180,
      257,
      14,
      320,
      true,
      0x984437,
    );
    const label = deleting ? t('Delete my account') : t('Start my campaign over');
    const toggle = () => {
      if (!busy) {
        this.confirmed = !this.confirmed;
        redraw();
      }
    };
    p.checkbox('action-checkbox', label, 21, 284, this.confirmed, busy, toggle);
    p.text(label, 66, 300, 15, 263, true, ink, 0);
    p.control('action-ack', label, 57, 279, 279, 44, toggle, undefined, busy);
    if (deleting) p.text(t('Hold the button for 5 seconds.'), 180, 340, 13, 315, false, muted);
    const disabled = busy || !this.confirmed;
    const button = p.kit.dialogButton(p.face, 'buy', 20, 364, 320, 50, disabled);
    (button.face.children[0] as NineSliceSprite).tint = disabled ? 0xdac7c1 : 0xd7887b;
    const caption = p.kit.label(button.face, title, 180, 388, 17, ink, true, 0.5);
    const track = button.face.addChild(new Graphics());
    this.showHold = (fraction) => {
      track.clear();
      if (fraction > 0) track.roundRect(28, 404, Math.max(3, 304 * fraction), 3, 1.5).fill(0x964437);
      const text = fraction > 0 ? t('Keep holding · {seconds}', { seconds: Math.max(1, Math.ceil(5 * (1 - fraction))) }) : title;
      if (caption.text !== text) caption.text = text;
    };
    // HudInput releases the hold on pointer exit, drag, lost focus, key-up or a covered modal.
    p.dialog.input.set(
      'account-action',
      { x: 20, y: 364, width: 320, height: 50 },
      {
        label: deleting ? t('Hold to delete account') : t('Restart campaign'),
        disabled,
        press: (down) => {
          button.face.y = down ? 1.5 : 0;
          if (deleting) {
            this.holdStart = down ? performance.now() : undefined;
            this.showHold?.(0);
          }
        },
        activate: () => {
          if (!deleting) submit();
        },
      },
    );
  }
}
