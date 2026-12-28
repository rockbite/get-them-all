import { Container } from 'pixi.js';
import { playSound } from '../../audio/GameSound';
import { formatRings } from '../../game-data/formatAmount';
import { rescueGroups } from '../../game/minigame/RescueGroups';
import type { RescuePuzzle } from '../../game/minigame/RescuePuzzle';
import type { HudKit } from '../HudKit';
import { ink } from '../HudKit';
import { RingMesh } from '../RingMesh';

/** What a red-hat person is worth right now, inside a ring that empties until the next drop. */
export class RescueVipBadge {
  readonly root = new Container({ label: 'VIP reward', eventMode: 'none', visible: false });
  private readonly ring = new RingMesh('progress', 6);
  private readonly gem;
  private readonly amount;
  private shown = '';
  private pulse = 0;

  constructor(kit: HudKit, parent: Container) {
    kit.label(this.root, 'VIP', 0, -42, 17, rescueGroups.vip, 'black', .5);
    this.root.addChild(this.ring);
    this.gem = kit.icon(this.root, 'gem', 0, -8, 20, 0xffffff);
    this.amount = kit.label(this.root, '', 0, 12, 20, ink, 'black', .5);
    parent.addChild(this.root);
  }

  clear() { this.shown = ''; this.pulse = 0; this.root.visible = false; }
  layout(x: number, y: number, cssScale: number) {
    this.root.position.set(x, y);
    this.ring.setRing(27, 27, cssScale, -Math.PI / 2, 1);
  }

  update(dt: number, puzzle: RescuePuzzle, playing: boolean) {
    const reward = puzzle.vipReward;
    // Once every red hat is safe or lost, the clock has nothing left to count.
    this.root.visible = playing && !!reward && puzzle.survivors.some(person => person.group === 'vip' && person.state === 'walking');
    if (!reward || !this.root.visible) return;
    this.show(dt, formatRings(reward.amount), reward.fill);
  }

  /** Also used by the introduction, so the player meets the very same badge on the board. */
  show(dt: number, amount: string, fill: number) {
    if (amount !== this.shown) {
      if (this.shown) playSound('short');
      this.pulse = 1;
      this.shown = amount; this.amount.text = amount;
      // Out of time: nothing left to win.
      this.gem.alpha = this.amount.alpha = amount === '0' ? .35 : 1;
    }
    this.pulse = Math.max(0, this.pulse - dt / .35);
    this.amount.scale.set(1 + .5 * this.pulse ** 2);
    this.ring.fill = fill;
  }
}
