import { Container } from 'pixi.js';
import { BigNumber } from '../../game-data/BigNumber';
import { formatRings } from '../../game-data/formatAmount';
import type { RescueBestReward, RescuePuzzle } from '../../game/minigame/RescuePuzzle';
import { t } from '../../localization';
import type { GameLabel } from '../GameLabel';
import { HudKit, ink, muted } from '../HudKit';
import { RingMesh } from '../RingMesh';

/** Current-attempt progress, kept separate from the best reward across retries. */
export class RescueResultContent {
  readonly root = new Container({ eventMode: 'none', visible: false });
  private readonly ring = new RingMesh('progress', 17);
  private readonly icon;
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

  constructor(private readonly kit: HudKit) {
    this.icon = kit.icon(this.root, 'gem', 195, 30, 38, 0xffffff);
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
    this.target = puzzle.rescued / puzzle.survivors.length;
    this.maximum.set(puzzle.survivors.length).mul(puzzle.rewardPerSurvivor);
    this.missing.set(this.maximum).sub(puzzle.reward);
    const stranded = mode === 'result' && puzzle.stranded, outOfEnergy = stranded && !!puzzle.energy;
    this.kit.setIcon(this.icon, outOfEnergy ? 'energy' : stranded ? 'lock' : 'gem', 38);
    this.icon.tint = stranded && !outOfEnergy ? muted : 0xffffff;
    this.label(this.title, mode === 'exit' ? t('Exit') : outOfEnergy ? t('Out of energy!') : stranded ? t('Rusted shut!') : t(puzzle.lost ? 'Rescue complete' : 'All survivors rescued!'), 302);
    this.label(this.attempt, t(outOfEnergy ? 'Find a way with fewer turns.' : stranded ? 'Plan where each rusty door stops!' : 'This attempt'), 290);
    this.label(this.count, t('{saved}/{total}', { saved: formatRings(puzzle.reward), total: formatRings(this.maximum) }), 110);
    this.label(this.missed, puzzle.rescued < puzzle.survivors.length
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
