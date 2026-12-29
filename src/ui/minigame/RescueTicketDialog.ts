import { Container } from 'pixi.js';
import { playSound } from '../../audio/GameSound';
import { formatRings } from '../../game-data/formatAmount';
import { localeRevision, t } from '../../localization';
import type { RescueSave } from '../../storage/RescueSave';
import { rescueTicketCapacity, rescueTicketIntervalMs } from '../../storage/rescueTickets';
import type { GameLabel } from '../GameLabel';
import { homeFrame } from '../home/HomeLayout';
import type { HudKit } from '../HudKit';
import { PlayerPanel } from '../player/PlayerPanel';
import { ticketTime } from './RescueTicketMeter';

/** Shared entry failure/info dialog, above either the home map or a result panel. */
export class RescueTicketDialog {
  private readonly panel: PlayerPanel;
  private timer?: GameLabel;
  private language = -1;
  private revision = -1;
  private second = -1;
  private seconds = -1;
  private saveFailed = false;
  private entryFailed = false;
  private errorShown = false;

  constructor(kit: HudKit, private readonly host: HTMLElement, private readonly stage: Container,
    private readonly save: RescueSave) {
    this.panel = new PlayerPanel(kit);
    stage.addChild(this.panel.root);
  }

  tryEnter(id: number): boolean {
    this.entryFailed = false;
    try { if (this.save.consumeRescueTicket(id)) return true; }
    catch (error) { console.error('Could not save Rescue entry', error); this.entryFailed = true; }
    playSound('short');
    this.open(false);
    return false;
  }

  open(clearError = true) {
    if (clearError) this.entryFailed = false;
    this.draw();
    this.stage.setChildIndex(this.panel.root, this.stage.children.length - 1);
    const frame = homeFrame(this.host);
    this.panel.layout(0, frame.height, frame.top, frame.bottom);
    this.panel.open();
  }

  private draw() {
    this.language = localeRevision(); this.revision = this.save.revision;
    const p = this.panel;
    p.frame(340, 330, t('Rescue tickets'), 33);
    p.kit.icon(p.face, 'rescue-ticket', 170, 91, 64, 0xffffff);
    p.text(`${formatRings(this.save.tickets)}/${formatRings(rescueTicketCapacity)}`, 170, 139, 26, 280, true);
    p.text(t('Each Rescue attempt costs 1 ticket.'), 170, 179, 14, 302);
    p.text(t('Restore 1 ticket every {minutes} minutes.', { minutes: rescueTicketIntervalMs / 60000 }),
      170, 205, 13, 302);
    this.timer = p.text('', 170, 235, 15, 302, true);
    p.tile('close-tickets', t('Close'), 38, 269, 264, 42, () => p.close(), { clay: 'blue' });
    p.finish();
    this.seconds = -1;
    this.refreshTimer();
  }

  private refreshTimer() {
    const seconds = this.save.ticketSeconds();
    const error = this.entryFailed || this.saveFailed;
    if (seconds === this.seconds && error === this.errorShown) return;
    this.seconds = seconds;
    this.errorShown = error;
    if (this.timer) this.timer.text = error ? t('Could not save. Close and try again.')
      : this.save.tickets.compareTo(rescueTicketCapacity) >= 0 ? t('Full')
        : t('Next ticket in {time}', { time: ticketTime(seconds) });
  }

  update(dt: number) {
    const second = Math.floor(Date.now() / 1000);
    if (second !== this.second) {
      this.second = second;
      try { this.save.refreshTickets(); this.saveFailed = false; }
      catch (error) {
        if (!this.saveFailed) console.error('Could not restore Rescue tickets', error);
        this.saveFailed = true;
      }
    }
    if (!this.panel.root.visible) return;
    if (this.language !== localeRevision() || this.revision !== this.save.revision) this.draw();
    this.refreshTimer();
    const frame = homeFrame(this.host);
    this.panel.layout(dt, frame.height, frame.top, frame.bottom);
  }

  destroy() { this.panel.destroy(); }
}
