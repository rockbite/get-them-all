import { Container } from 'pixi.js';
import publisher from '../../config/publisher.json';
import { t } from '../localization';
import { inlineX } from '../localization/direction';
import { HudDialog } from './HudDialog';
import type { HudKit } from './HudKit';
import { linkedParagraph, linkRuns } from './LinkedParagraph';
import type { UiViewport } from './UiViewport';

const width = 340, side = 22, box = 26, gap = 10, textSize = 15;
const checkGreen = 0x3f9a45;

function openInBrowser(url: string) {
  // The native shells hand a new window to the system browser, and the game stays where it was.
  window.open(url, '_blank', 'noopener,noreferrer');
}

/**
 * AppQuantum's legal agreement. It has no close button and ignores Escape, Back and taps outside it:
 * only "I accept" closes it. Both statements start ticked; untick either and "I accept" turns gray until it is ticked again.
 */
export class LegalAgreementDialog {
  private readonly dialog: HudDialog;
  private height = 0;
  private readonly ticked = [true, true];
  get root() { return this.dialog.root; }

  constructor(private readonly kit: HudKit, accepted: () => void, private readonly openLink = openInBrowser) {
    this.dialog = new HudDialog(kit, 'legal-agreement', .58, () => {}, accepted);
  }

  show() {
    this.draw();
    this.dialog.open();
    this.dialog.input.focus('accept');
  }

  private draw() {
    const { dialog, kit } = this;
    dialog.face.removeChildren().forEach(child => child.destroy({ children: true }));
    dialog.input.begin();
    const body = new Container();
    let y = 70;
    y += linkedParagraph(kit, body, [{ text: t('To continue playing, you need to confirm that you have read and agree to our Terms of Service.') }],
      side, y, width - side * 2, 16).height + 20;
    const textWidth = width - side * 2 - box - gap;
    const links = { terms: t('Terms of Service'), privacy: t('Privacy Policy') };
    const urls: Record<string, string> = { terms: publisher.termsOfServiceUrl, privacy: publisher.privacyPolicyUrl };
    const rows = [
      // The placeholders stay in the translated sentence: each becomes a link run.
      linkRuns(t('I fully and freely agree with the {terms} and {privacy}'), links),
      [{ text: t('I am 16+ (or holding parental responsibility)') }],
    ];
    let linkIndex = 0;
    rows.forEach((runs, index) => {
      const row = body.addChild(new Container());
      const paragraph = linkedParagraph(kit, row, runs, inlineX(width, side + box + gap, textWidth), 0, textWidth, textSize);
      const rowHeight = Math.max(box, paragraph.height);
      row.y = y + (rowHeight - paragraph.height) / 2;
      const boxX = inlineX(width, side, box), boxY = y + (rowHeight - box) / 2;
      kit.panel(body, 'well', boxX, boxY, box, box);
      if (this.ticked[index]) kit.icon(body, 'check', boxX + box / 2, boxY + box / 2, 18, checkGreen);
      // The whole statement toggles its tick. Its links are added later, so they sit above it and take their own taps.
      const statement = paragraph.areas.length ? t('I fully and freely agree with the {terms} and {privacy}', links) : runs[0].text;
      dialog.input.set('tick-' + index, { x: side - 6, y: y - 6, width: width - (side - 6) * 2, height: rowHeight + 12 }, {
        label: statement, activate: () => { this.ticked[index] = !this.ticked[index]; this.draw(); },
      });
      for (const area of paragraph.areas) {
        const label = links[area.link as keyof typeof links];
        dialog.input.set('link-' + linkIndex++, { ...area, y: area.y + row.y },
          { label, activate: () => this.openLink(urls[area.link]) });
      }
      y += rowHeight + 14;
    });
    const buttonWidth = 200, buttonY = y + 8;
    const disabled = !this.ticked.every(Boolean);
    const button = kit.dialogButton(body, 'buy', (width - buttonWidth) / 2, buttonY, buttonWidth, 46, disabled);
    const caption = kit.label(button.face, t('I accept'), width / 2, buttonY + 21, 19, button.color, 'black', .5);
    caption.scale.set(Math.min(1, (buttonWidth - 24) / Math.max(1, caption.width)));
    dialog.input.set('accept', { x: (width - buttonWidth) / 2, y: buttonY, width: buttonWidth, height: 50 }, {
      label: t('I accept'), disabled, press: button.press,
      activate: () => { if (!disabled) dialog.close(); },
    });
    this.height = buttonY + 46 + 26;
    kit.dialogPanel(dialog.face, 0, width, this.height, t('Notice'));
    dialog.face.addChild(body);
    dialog.input.end();
  }

  update(dt: number, viewHeight: number, top: number, bottom: number) {
    if (!this.dialog.modal.open) return;
    this.dialog.layout(width, this.height, viewHeight, top, bottom);
    this.dialog.update(dt);
  }

  destroy() { this.dialog.destroy(); }
}

/**
 * Shows the agreement above the loading screen, before the game's own loop starts, and resolves once the player
 * accepts and the window has closed. The HUD canvas is lifted over the loading canvas only for that time.
 */
export function presentLegalAgreement(host: HTMLElement, ui: UiViewport, kit: HudKit) {
  return new Promise<void>(resolve => {
    let accepted = false, previous = performance.now();
    const dialog = new LegalAgreementDialog(kit, () => { accepted = true; });
    const tick = (now: number) => {
      const dt = Math.min(.1, (now - previous) / 1000);
      previous = now;
      const { clientWidth, clientHeight } = host;
      if (clientWidth && clientHeight) {
        const scale = clientWidth / 390, style = getComputedStyle(host);
        const inset = (name: string) => (parseFloat(style.getPropertyValue(name)) || 0) / scale;
        dialog.update(dt, clientHeight / scale, inset('--hud-top'), inset('--hud-bottom'));
      }
      if (accepted) {
        ui.stage.removeChild(dialog.root);
        dialog.destroy();
        ui.raiseAboveLoading(false);
      }
      ui.render();
      if (accepted) resolve();
      else requestAnimationFrame(tick);
    };
    ui.stage.addChild(dialog.root);
    ui.raiseAboveLoading(true);
    dialog.show();
    requestAnimationFrame(tick);
  });
}
