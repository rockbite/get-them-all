import { Container } from 'pixi.js';
import { t } from '../localization';
import { remoteConfig } from '../remote-config/RemoteConfig';
import type { HudPlatform } from './HudPlatform';
import { emailSupport } from '../platform/support/SupportService';
import { nativeStoreServices } from '../platform/native/StoreServices';
import { HudDialog } from './HudDialog';
import { type HudKit, ink } from './HudKit';

const width = 330, height = 268, starPitch = 49;

type Destination = 'support' | 'store';

export function rateUsDestination(support?: HudPlatform['support']) {
  return (destination: Destination) => {
    if (destination === 'store') {
      void nativeStoreServices.requestReview().catch(error => console.warn('Store review unavailable.', error));
    } else if (support) void support.show('chat');
    else emailSupport();
  };
}

/**
 * Figma "Rate Us" (138:32080). The player picks a star; the button follows the selected star and the launch config.
 * The button stays gray until a star is chosen.
 */
export class RateUsDialog {
  private readonly dialog: HudDialog;
  private rating = 0;
  private allRatingsToStore = false;
  get root() { return this.dialog.root; }
  get open() { return this.dialog.modal.open; }

  constructor(private readonly kit: HudKit, private readonly finish?: (confirmed: boolean) => boolean,
    private readonly handOff = rateUsDestination()) {
    this.dialog = new HudDialog(kit, 'rate-us', .58, () => this.dismiss());
  }

  show() {
    if (this.dialog.modal.open) return;
    this.rating = 0;
    this.allRatingsToStore = remoteConfig.flag('rate_us_all_ratings_to_store', false);
    this.draw();
    this.dialog.open();
  }

  private dismiss() {
    if (!this.open || this.dialog.closing) return;
    this.finish?.(false);
    this.dialog.close();
  }

  private draw() {
    const { dialog, kit } = this;
    dialog.face.removeChildren().forEach(child => child.destroy({ children: true }));
    dialog.input.begin();
    kit.dialogPanel(dialog.face, 0, width, height, t('Rate Us'));
    dialog.closeButton(width - 34, 32, t('Close'), () => this.dismiss());
    [t('Enjoying Get Them Out?'), t('Tap a star to rate the game.')].forEach((line, index) => {
      const label = kit.label(dialog.face, line, width / 2, 84 + 18 * index, 16, ink, false, .5);
      label.scale.set(Math.min(1, (width - 46) / Math.max(1, label.width)));
    });
    for (let index = 0; index < 5; index++) {
      const x = width / 2 + (index - 2) * starPitch, y = 158, lit = index < this.rating;
      const star = dialog.face.addChild(new Container());
      star.position.set(x, y);
      // Chosen stars are Figma's two-tone orange star; unchosen ones the dark glyph at 40% over the cream panel.
      kit.icon(star, lit ? 'star-orange' : 'guests', 0, 0, 40, ink).alpha = lit ? 1 : .4;
      dialog.input.set('star-' + (index + 1), { x: x - starPitch / 2, y: y - 26, width: starPitch, height: 52 }, {
        label: t('{rating} out of 5 stars', { rating: index + 1 }),
        press: down => star.scale.set(down ? .9 : 1),
        activate: () => { this.rating = index + 1; this.draw(); },
      });
    }
    const disabled = this.rating === 0;
    const destination: Destination = !disabled && this.rating < 5 && !this.allRatingsToStore ? 'support' : 'store';
    const action = destination === 'support' ? t('Contact support') : t('Leave a review');
    const button = kit.dialogButton(dialog.face, 'primary', 16, 206, width - 32, 42, disabled);
    const caption = kit.label(button.face, action, width / 2, 227, 18, button.color, true, .5);
    caption.scale.set(Math.min(1, (width - 52) / Math.max(1, caption.width)));
    dialog.input.set('leave-review', { x: 16, y: 206, width: width - 32, height: 46 }, {
      label: action, disabled, press: button.press,
      activate: () => {
        if (disabled || !this.open || dialog.closing || this.finish?.(true) === false) return;
        dialog.close();
        this.handOff(destination);
      },
    });
    dialog.input.end();
  }

  update(dt: number, viewHeight: number, top: number, bottom: number) {
    if (!this.dialog.modal.open) return;
    this.dialog.layout(width, height, viewHeight, top, bottom);
    this.dialog.update(dt);
  }

  destroy() { this.dialog.destroy(); }
}
