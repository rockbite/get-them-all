import { Container, type Sprite } from 'pixi.js';
import { BigNumber } from '../../game-data/BigNumber';
import { formatRings } from '../../game-data/formatAmount';
import type { RescuePuzzle } from '../../game/minigame/RescuePuzzle';
import { t } from '../../localization';
import { rightToLeft } from '../../localization/direction';
import type { GameLabel } from '../GameLabel';
import { HudKit, ink, muted, placeInline } from '../HudKit';
import { RingMesh } from '../RingMesh';

/** A result receipt keeps collected gems distinct from the durable wallet payout. */
export class RescueResultContent {
  readonly root = new Container({ eventMode: 'none', visible: false });
  private readonly ring = new RingMesh('progress', 17);
  private readonly title: GameLabel;
  private readonly attempt: GameLabel;
  private readonly count: GameLabel;
  private readonly previous: RewardRow;
  private readonly added: RewardRow;
  private readonly explanation: GameLabel;
  private readonly maximum = new BigNumber();
  private readonly paidBest = new BigNumber();
  private readonly reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
  private puzzle?: RescuePuzzle;
  private target = 0;
  private elapsed = 0;

  constructor(kit: HudKit) {
    kit.icon(this.root, 'gem', 195, 30, 38, 0xffffff);
    this.title = kit.label(this.root, '', 195, 66, 23, ink, 'black', .5);
    this.attempt = kit.label(this.root, '', 195, 98, 15, muted, true, .5);
    this.ring.position.set(195, 184);
    this.root.addChild(this.ring);
    kit.icon(this.root, 'gem', 195, 160, 40, 0xffffff);
    this.count = kit.label(this.root, '', 195, 211, 31, ink, 'black', .5);
    kit.panel(this.root, 'panel', 53, 260, 284, 84);
    kit.panel(this.root, 'pill-gold', 55, 302, 280, 40).alpha = .35;
    this.previous = new RewardRow(kit, this.root, 282);
    this.added = new RewardRow(kit, this.root, 322);
    this.explanation = kit.label(this.root, '', 195, 378, 14, muted, true, .5);
    this.explanation.style.wordWrap = true;
    this.explanation.style.wordWrapWidth = 284;
    this.explanation.style.lineHeight = 18;
    this.explanation.style.align = 'center';
  }

  private label(label: GameLabel, text: string, width: number) {
    label.text = text; label.scale.set(1);
    label.scale.set(Math.min(1, width / Math.max(1, label.width)));
  }

  show(puzzle: RescuePuzzle, previous: BigNumber, added: BigNumber, cssScale: number, mode: 'result' | 'exit' = 'result') {
    if (this.puzzle !== puzzle) { this.puzzle = puzzle; this.elapsed = 0; }
    this.target = puzzle.rescued / puzzle.survivors.length;
    this.maximum.set(puzzle.survivors.length).mul(puzzle.rewardPerSurvivor);
    this.label(this.title, mode === 'exit' ? t('Exit') : t(puzzle.lost ? 'Rescue complete' : 'All survivors rescued!'), 302);
    this.label(this.attempt, t('Collected this attempt'), 290);
    this.label(this.count, t('{saved}/{total}', { saved: formatRings(puzzle.reward), total: formatRings(this.maximum) }), 110);
    this.previous.show(t('Previous best'), formatRings(previous));
    this.added.show(mode === 'exit' ? t('New gems') : t('Added to bank'), '+' + formatRings(added));
    const paid = previous.compareTo(BigNumber.ZERO) > 0;
    const improved = added.compareTo(BigNumber.ZERO) > 0;
    this.paidBest.set(previous).add(added);
    this.explanation.text = previous.compareTo(this.maximum) >= 0 ? t('All rewards already claimed.')
      : improved && this.paidBest.compareTo(puzzle.reward) > 0 ? t('Your best result across retries is kept.')
      : paid && !improved ? t('You already earned {amount} gems here.', { amount: formatRings(previous) })
        + '\n' + t('Beat {amount} to earn more.', { amount: formatRings(previous) })
      : paid ? t('Only your improvement adds new gems.')
      : t("Each level's gems can be earned once.");
    this.explanation.scale.set(1);
    this.explanation.scale.set(Math.min(1, 284 / Math.max(1, this.explanation.width), 62 / Math.max(1, this.explanation.height)));
    this.ring.setRing(63, 63, cssScale, -Math.PI / 2, this.fraction());
  }

  private fraction() {
    return this.target * (this.reduced.matches ? 1 : 1 - (1 - Math.min(1, this.elapsed / .55)) ** 3);
  }

  update(dt: number) {
    if (!this.root.visible || this.elapsed >= .55) return;
    this.elapsed = Math.min(.55, this.elapsed + dt);
    this.ring.fill = this.fraction();
  }

  destroy() { this.root.destroy({ children: true }); }
}

/** Retained, mirrored label/value columns using the normal atlas gem. */
class RewardRow {
  private readonly title: GameLabel;
  private readonly value: GameLabel;
  private readonly icon: Sprite;

  constructor(kit: HudKit, parent: Container, private readonly y: number) {
    this.title = kit.label(parent, '', 0, y, 17, ink, true);
    this.value = kit.label(parent, '', 0, y, 20, ink, 'black');
    this.icon = kit.icon(parent, 'gem', 0, y, 24, 0xffffff);
  }

  show(title: string, value: string) {
    const rtl = rightToLeft();
    this.title.text = title;
    this.value.text = value;
    this.value.scale.set(1);
    this.value.scale.set(Math.min(1, 90 / Math.max(1, this.value.width)));
    const width = placeInline([this.icon, this.value], rtl ? 65 : 325, this.y, 7, rtl ? 0 : 1);
    this.title.anchor.set(rtl ? 1 : 0, .5);
    this.title.x = rtl ? 325 : 65;
    this.title.scale.set(1);
    this.title.scale.set(Math.min(1, (248 - width) / Math.max(1, this.title.width)));
  }
}
