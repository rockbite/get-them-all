import { BigNumber } from '../../game-data/BigNumber';
import { formatRings } from '../../game-data/formatAmount';
import { localeRevision, t } from '../../localization';
import type { HudKit } from '../HudKit';
import { PlayerPanel } from '../player/PlayerPanel';
import type { BuildModel } from './BuildScreen';
import type { HomeFrame } from './HomeLayout';

/** A rejected build offers a route to Rescue without spending or starting a puzzle. */
export class ParkGemShortfallDialog {
  private readonly panel: PlayerPanel;
  private readonly cost = new BigNumber();
  private readonly missing = new BigNumber();
  private revision = -1;
  private language = -1;
  get root() { return this.panel.root; }

  constructor(kit: HudKit, private readonly model: BuildModel, private readonly rescue: () => void) {
    this.panel = new PlayerPanel(kit);
    this.root.label = 'Park gem shortfall';
  }

  show(cost: BigNumber) {
    this.cost.set(cost);
    if (!this.refresh()) return;
    this.panel.open();
  }

  private refresh() {
    this.missing.set(this.cost).sub(this.model.gems);
    if (this.missing.compareTo(BigNumber.ZERO) <= 0) { this.close(); return false; }
    this.revision = this.model.revision;
    this.language = localeRevision();
    const p = this.panel;
    p.frame(340, 330, t('Not enough gems'), 33);
    p.kit.icon(p.face, 'gem', 170, 100, 62, 0xffffff);
    p.text(t('Need {amount} more gems', { amount: formatRings(this.missing) }), 170, 155, 21, 294, true);
    const explanation = p.text(t('Play new puzzles or improve your best to earn gems.'), 170, 211, 15, 292);
    explanation.scale.set(1);
    explanation.style.wordWrap = true;
    explanation.style.wordWrapWidth = 292;
    explanation.style.lineHeight = 19;
    explanation.style.align = 'center';
    explanation.scale.set(Math.min(1, 292 / Math.max(1, explanation.width), 66 / Math.max(1, explanation.height)));
    p.tile('shortfall-rescue', t('Play Rescue'), 28, 266, 284, 44, () => {
      this.close(); this.rescue();
    }, { clay: 'yellow' });
    p.finish();
    return true;
  }

  update(dt: number, frame: HomeFrame) {
    if (!this.root.visible) return;
    if (this.revision !== this.model.revision || this.language !== localeRevision()) this.refresh();
    this.panel.layout(dt, frame.height, frame.top + 8, frame.bottom + 10);
  }

  close() { this.panel.dialog.closeImmediately(); }
  inspect() { return { open: this.root.visible, missing: this.missing.toSaveString() }; }
  destroy() { this.panel.destroy(); }
}
