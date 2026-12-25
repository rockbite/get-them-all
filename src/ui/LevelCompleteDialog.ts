import { localeRevision, plural, t } from '../localization';
import type { BigNumber } from '../game-data/BigNumber';
import { formatRings } from '../game-data/formatAmount';
import { finishLevelMusic, playSound, startNextLevelMusic } from '../audio/GameSound';
import { Container } from 'pixi.js';
import type { CampaignStop } from './CityMapDialog';
import { HudDialog } from './HudDialog';
import { HudKit, ink } from './HudKit';

const width = 296, height = 258, center = width / 2;
const buttonX = 34, buttonY = 192, buttonWidth = width - 2 * buttonX, buttonHeight = 46;
export type VenueReward = { cash: BigNumber; boxes: number };
const badgeY = 71;
const clamp = (t: number) => Math.max(0, Math.min(1, t));

export class LevelCompleteDialog {
  private readonly dialog: HudDialog;
  private readonly medal = new Container();
  private readonly headline = new Container();
  private readonly reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
  private readonly level;
  private readonly complete;
  private result?: { cleared: CampaignStop; reward?: VenueReward };
  private languageRevision = -1;
  private readonly rewards = new Container();
  private readonly button;
  private extraHeight = 0;
  private readonly glints;
  private readonly confetti;
  private elapsed = 0;
  private preview = false;
  private confettiSound?: AbortController;
  get root() { return this.dialog.root; }

  constructor(private readonly kit: HudKit, private readonly onContinue: () => void) {
    this.dialog = new HudDialog(kit, t('Level complete'), .60, () => { if (this.preview) this.continue(); });
    const { face } = this.dialog;
    this.panel = kit.panel(face, 'panel', 0, 0, width, height);
    // Two small fountains lift from the card shoulders, then fall away outside the type.
    const colors = [0xffae39, 0x509fcd, 0xf58a66, 0xffda77];
    this.confetti = Array.from({ length: 30 }, (_, i) => {
      const side = i % 2 ? 1 : -1, spread = (i * 17 % 29) / 29;
      const paper = kit.rule(face, 0, 0, 4 + i % 3, 8 + i % 4, colors[(i + Math.floor(i / 4)) % colors.length]);
      paper.anchor.set(.5);
      return { paper, side, spread, delay: .15 + .07 * (i % 5), rise: 158 + (i * 31 % 117), width: paper.width };
    });
    face.addChild(this.medal, this.headline);

    // Figma "Gameplay art/finish-medal" (427:71629): the finish flag on a gold medal with blue ribbon tails.
    // The 70-unit disc keeps its place; it sits 11/128 above the art's centre.
    kit.icon(this.medal, 'finish-medal', 0, 7.4, 97.4, 0xffffff);
    this.glints = [[-57, -9, 15], [52, -21, 11], [64, 10, 7], [-43, 25, 7]].map(([x, y, size]) => {
      const star = kit.icon(face, 'quest-glint', center + x, badgeY + y, size, 0xe8a23f);
      return { star, scale: star.scale.x };
    });
    this.level = kit.label(this.headline, '', 0, -16, 13, 0x855b32, true, .5);
    this.complete = kit.label(this.headline, '', 0, 11, 38, ink, true, .5);
    face.addChild(this.rewards);
    this.button = kit.finishButton(face, t('Next'), buttonX, buttonY, buttonWidth, buttonHeight, 21);
  }

  private readonly panel;

  open(cleared: CampaignStop, reward?: VenueReward, preview = false) {
    if (this.dialog.modal.open) return;
    this.preview = preview;
    this.result = { cleared, reward };
    this.draw(cleared, reward);
    this.elapsed = this.reduced.matches ? 2 : 0;
    this.pose();
    this.dialog.open();
    finishLevelMusic();
    this.confettiSound?.abort();
    if (!this.reduced.matches) {
      this.confettiSound = new AbortController();
      playSound('completionConfetti', this.confettiSound.signal);
    }
  }

  private continue() {
    if (this.dialog.closing) return;
    this.confettiSound?.abort(); this.dialog.close();
    if (!this.preview) this.onContinue();
    startNextLevelMusic();
  }

  private draw(cleared: CampaignStop, reward?: VenueReward) {
    this.languageRevision = localeRevision();
    this.complete.text = t('Complete!');
    this.complete.scale.set(Math.min(1, (width - 24) / this.complete.getLocalBounds().width));
    for (const child of this.rewards.removeChildren()) child.destroy();
    this.extraHeight = 0;
    if (reward) {
      const wallet = this.kit.label(this.rewards, t('+{cash} cash', { cash: formatRings(reward.cash) }), center + 11, 195, 15, ink, true, .5);
      this.kit.icon(this.rewards, 'cash', wallet.x - wallet.width/2 - 15, 195, 21, 0xffffff);
      if (reward.boxes) {
        const label = this.kit.label(this.rewards, plural('{count} small box', '{count} small boxes', reward.boxes), center + 12, 222, 16, ink, true, .5);
        this.kit.icon(this.rewards, 'box-small-mini', label.x-label.width/2-16, 222, 26, 0xffffff);
      }
      this.extraHeight = reward.boxes ? 52 : 26;
    }
    const title = t('Next');
    this.button.setTitle(title);
    this.panel.height = height + this.extraHeight;
    this.button.face.position.y = this.extraHeight;
    const { input } = this.dialog;
    const y = buttonY + this.extraHeight;
    input.begin();
    input.set('continue', { x: buttonX, y, width: buttonWidth, height: buttonHeight }, {
      label: title,
      press: down => { this.button.face.y = this.extraHeight + (down ? 2 : 0); },
      activate: () => {
        if (this.dialog.closing) return;
        this.continue();
      },
    });
    input.end();
    this.level.text = t('LEVEL {level}', { level: cleared.absoluteLevel });
    this.root.label = t('Level {level} complete', { level: cleared.absoluteLevel });
  }

  private pose() {
    const age = this.elapsed;
    const t = clamp(age / .55), rest = 1 - t;
    const spring = 1 - rest ** 3 * Math.cos(t * Math.PI * 2);
    this.medal.position.set(center, badgeY - 21 * rest ** 3);
    this.medal.scale.set(.58 + .42 * spring);
    this.medal.rotation = -.23 * rest ** 2 * Math.cos(t * Math.PI * 2);
    const title = clamp((age - .12) / .31);
    this.headline.position.set(center, 148 + 10 * (1 - title) ** 3);
    this.headline.alpha = 1 - (1 - title) ** 2;
    for (const { paper, side, spread, delay, rise, width: paperWidth } of this.confetti) {
      const t = age - delay;
      paper.visible = t > 0 && t < 1.15;
      if (!paper.visible) continue;
      paper.position.set(center + side * (72 + (spread - .30) * 135 * t), badgeY + 15 - rise * t + 190 * t * t);
      paper.rotation = side * (spread * 5 + 4 * t);
      paper.width = paperWidth * (.24 + .76 * Math.abs(Math.cos(7 * t + spread * 5)));
      paper.alpha = clamp((1.15 - t) / .4);
    }
    for (let i = 0; i < this.glints.length; i++) {
      const { star, scale } = this.glints[i];
      const twinkle = clamp((age - .20 - i * .055) / .42);
      star.scale.set(scale * (twinkle + .65 * Math.sin(Math.PI * twinkle)));
      star.rotation = (1 - twinkle) * .48;
    }
  }

  update(dt: number, viewHeight: number, top: number, bottom: number) {
    if (this.dialog.modal.open && this.result && this.languageRevision !== localeRevision()) {
      this.draw(this.result.cleared, this.result.reward);
    }
    this.dialog.layout(width, height + this.extraHeight, viewHeight, top, bottom);
    this.dialog.update(dt);
    if (!this.root.visible || this.elapsed >= 2) return;
    this.elapsed = this.reduced.matches ? 2 : Math.min(2, this.elapsed + dt);
    this.pose();
  }

  destroy() { this.confettiSound?.abort(); this.dialog.destroy(); }
}
