import { Container } from 'pixi.js';
import { BigNumber } from '../../game-data/BigNumber';
import { formatRings } from '../../game-data/formatAmount';
import { rescueMaximumReward } from '../../game/minigame/RescueLayout';
import type { RescueBestReward, RescuePuzzle } from '../../game/minigame/RescuePuzzle';
import { t } from '../../localization';
import type { GameLabel } from '../GameLabel';
import { HudKit, ink, muted } from '../HudKit';
import { RingMesh } from '../RingMesh';

/** Current-attempt progress, kept separate from the best reward across retries. */
export class RescueResultContent {
  readonly root = new Container({ eventMode: 'none', visible: false });
  private readonly ring = new RingMesh('progress', 17);
  private readonly title: GameLabel;
  private readonly attempt: GameLabel;
  private readonly count: GameLabel;
  private readonly missed: GameLabel;
  private readonly best: GameLabel;
  private readonly maximum = new BigNumber();
  private readonly missing = new BigNumber();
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
    this.missed = kit.label(this.root, '', 195, 279, 20, ink, true, .5);
    this.best = kit.label(this.root, '', 195, 307, 15, muted, true, .5);
  }

  private label(label: GameLabel, text: string, width: number) {
    label.text = text; label.scale.set(1);
    label.scale.set(Math.min(1, width / Math.max(1, label.width)));
  }

  show(puzzle: RescuePuzzle, best: RescueBestReward, cssScale: number, mode: 'result' | 'exit' = 'result') {
    if (this.puzzle !== puzzle) { this.puzzle = puzzle; this.elapsed = 0; }
    this.maximum.set(rescueMaximumReward(puzzle.layout));
    this.missing.set(this.maximum).sub(puzzle.reward);
    // Red-hat rewards shrink with time, so a full rescue can still fall short of every gem.
    const complete = puzzle.reward.compareTo(this.maximum) >= 0;
    this.target = puzzle.layout.vipReward ? new BigNumber().set(puzzle.reward).div(this.maximum).mul(new BigNumber('1000')).toNativeInt() / 1000
      : puzzle.rescued / puzzle.survivors.length;
    this.label(this.title, mode === 'exit' ? t('Exit') : t(puzzle.lost ? 'Rescue complete' : 'All survivors rescued!'), 302);
    this.label(this.attempt, t('This attempt'), 290);
    this.label(this.count, t('{saved}/{total}', { saved: formatRings(puzzle.reward), total: formatRings(this.maximum) }), 110);
    this.label(this.missed, !complete
      ? t('Gems missed: {amount}', { amount: formatRings(this.missing) }) : t('All gems collected!'), 294);
    const bestReward = puzzle.reward.compareTo(best.amount) > 0 ? puzzle.reward : best.amount;
    this.label(this.best, t('Best: {amount}/{total}', { amount: formatRings(bestReward), total: formatRings(this.maximum) }), 290);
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
