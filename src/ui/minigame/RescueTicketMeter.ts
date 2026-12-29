import { Container } from 'pixi.js';
import { formatRings } from '../../game-data/formatAmount';
import { localeRevision, t } from '../../localization';
import { rescueTicketCapacity, type RescueTicketBalance } from '../../storage/rescueTickets';
import { HudInput } from '../HudInput';
import { HudKit, ink } from '../HudKit';

export function ticketTime(seconds: number) {
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
}

/** Retained atlas art and labels; the timer never rebuilds the map or header. */
export class RescueTicketMeter {
  readonly root = new Container({ label: 'Rescue tickets' });
  private readonly input = new HudInput(this.root);
  private readonly count;
  private readonly timer;
  private amount = '';
  private seconds = -1;
  private language = -1;
  private second = -1;
  private full = false;

  constructor(kit: HudKit, private readonly model: RescueTicketBalance, open: () => void) {
    // The narrower tab sits behind the main pill, sharing its silhouette and baked shadow.
    kit.pill(this.root, 13, 34, 64, 26).tint = 0xf6e0c4;
    kit.pill(this.root, 0, 12, 90, 34);
    kit.icon(this.root, 'rescue-ticket', 20, 29, 31, 0xffffff);
    this.count = kit.label(this.root, '', 61, 29, 19, ink, true, .5);
    this.timer = kit.label(this.root, '', 45, 52.5, 11, 0x755133, true, .5);
    this.input.set('rescue-tickets', { x: 0, y: 6, width: 90, height: 56 }, {
      label: t('Rescue tickets'), activate: open,
      press: down => { this.root.alpha = down ? .8 : 1; },
    });
    this.update(true);
  }

  update(force = false) {
    const second = Math.floor(Date.now() / 1000), language = localeRevision();
    if (!force && second === this.second && language === this.language) return;
    this.second = second;
    const amount = formatRings(this.model.tickets), seconds = this.model.ticketSeconds();
    const full = this.model.tickets.compareTo(rescueTicketCapacity) >= 0;
    if (amount !== this.amount) {
      this.amount = amount;
      this.count.text = `${amount}/${formatRings(rescueTicketCapacity)}`;
    }
    if (seconds !== this.seconds || language !== this.language || full !== this.full) {
      this.seconds = seconds; this.language = language;
      this.full = full;
      this.timer.text = full ? t('Full') : ticketTime(seconds);
      this.timer.scale.set(Math.min(1, 52 / Math.max(1, this.timer.getLocalBounds().width)));
      this.input.describe('rescue-tickets', t('Rescue tickets'));
    }
  }

  destroy() { this.input.destroy(); this.root.destroy({ children: true }); }
}
