import { Container } from 'pixi.js';
import type { RescueLayout } from '../../game/minigame/RescueLayout';
import type { RescuePuzzle } from '../../game/minigame/RescuePuzzle';
import type { RescueWheelRegion } from '../../game/minigame/RescueScene';
import { localeRevision, t } from '../../localization';
import type { GameLabel } from '../GameLabel';
import { HudKit, muted } from '../HudKit';

const driveColor = 0x39789a;
const toDegrees = 180 / Math.PI;

interface PendingRow {
  relation: GameLabel;
  amounts: Container;
  positive: GameLabel;
  negative: GameLabel;
  status: GameLabel;
  positiveTimerCopy: string[];
  negativeTimerCopy: string[];
  positiveValue: number;
  negativeValue: number;
  statusValue: number;
  directionValue: number;
}

/** Noninteractive cues retain every committed direction, including a queued reversal. */
export class RescueDelayedDriveHud {
  readonly root = new Container({ label: 'Rescue delayed doors', eventMode: 'none', visible: false });
  private readonly badges = new Container({ eventMode: 'none' });
  private readonly legend = new Container({ eventMode: 'none' });
  private readonly wheelBadges: Container[] = [];
  private readonly delayLabels: GameLabel[] = [];
  private readonly rows: PendingRow[] = [];
  private readonly degreeCopy: string[] = [];
  private layout?: RescueLayout;
  private language = -1;
  private idleCopy = '';
  private positiveTurningCopy = '';
  private negativeTurningCopy = '';

  constructor(private readonly kit: HudKit) {
    this.root.addChild(this.badges, this.legend);
  }

  configure(puzzle: RescuePuzzle) {
    if (this.layout === puzzle.layout) return;
    this.layout = puzzle.layout;
    for (const parent of [this.badges, this.legend])
      for (const child of parent.removeChildren()) child.destroy({ children: true });
    this.wheelBadges.length = this.delayLabels.length = this.rows.length = 0;
    this.degreeCopy.length = 0;
    this.language = -1;
    const links = this.layout.delayedDrives;
    if (!links?.length) { this.root.visible = false; return; }
    let maxDelay = 0;
    for (const link of links) maxDelay = Math.max(maxDelay, link.delay);
    const maxDegrees = Math.ceil(maxDelay * Math.min(puzzle.crank.rating,
      this.layout.maxAngularSpeed ?? Infinity) * toDegrees) + 2;
    for (let value = 0; value <= maxDegrees; value++) this.degreeCopy.push(`${value}°`);
    for (let wheel = 0; wheel < this.layout.wheels.length; wheel++) {
      const badge = this.badges.addChild(new Container({ eventMode: 'none' }));
      const link = links.find(item => item.driver === wheel || item.follower === wheel);
      const follower = link?.follower === wheel;
      const color = link ? driveColor : 0x8a775e;
      this.kit.pill(badge, -13, -13, 26, 26).tint = color;
      if (follower) this.kit.pill(badge, -10, -10, 20, 20).tint = 0xfff4e7;
      this.kit.label(badge, this.letter(wheel), 0, 0, 15, follower ? color : 0xffffff, true, .5);
      if (follower) {
        this.kit.pill(badge, -16, 13, 32, 15).tint = color;
        this.delayLabels.push(this.kit.label(badge, '', 0, 20, 10, 0xffffff, true, .5));
      }
      this.wheelBadges.push(badge);
    }
    for (let index = 0; index < links.length; index++) {
      const link = links[index];
      const x = 195 + (index - (links.length - 1) / 2) * 174;
      const relation = this.kit.label(this.legend,
        `${this.letter(link.driver)} ↻  →  ${this.letter(link.follower)} ↺`, x, 0, 16, driveColor, true, .5);
      const amounts = this.legend.addChild(new Container({ eventMode: 'none' }));
      amounts.position.set(x, 0);
      this.kit.label(amounts, this.letter(link.follower), -72, 0, 16, driveColor, true, .5);
      this.kit.label(amounts, '↻', -44, 0, 16, driveColor, true, .5);
      const positive = this.kit.label(amounts, '', -15, 0, 15, driveColor, true, .5);
      this.kit.label(amounts, '↺', 28, 0, 16, driveColor, true, .5);
      const negative = this.kit.label(amounts, '', 57, 0, 15, driveColor, true, .5);
      const status = this.kit.label(this.legend, '', x, 21, 12, muted, false, .5);
      this.rows.push({ relation, amounts, positive, negative, status, positiveTimerCopy: [], negativeTimerCopy: [],
        positiveValue: -1, negativeValue: -1, statusValue: -3, directionValue: 0 });
    }
    this.refreshCopy();
  }

  private letter(wheel: number) { return String.fromCharCode(65 + wheel); }

  refreshCopy() {
    if (!this.layout?.delayedDrives?.length || this.language === localeRevision()) return;
    this.language = localeRevision();
    this.idleCopy = t('No queued turns');
    this.positiveTurningCopy = `↻ ${t('Turning now')}`;
    this.negativeTurningCopy = `↺ ${t('Turning now')}`;
    let followerIndex = 0;
    for (let wheel = 0; wheel < this.layout.wheels.length; wheel++) {
      const link = this.layout.delayedDrives.find(item => item.follower === wheel);
      if (link) this.delayLabels[followerIndex++].text = t('{seconds}s', { seconds: link.delay });
    }
    for (let index = 0; index < this.rows.length; index++) {
      const row = this.rows[index];
      row.positiveTimerCopy.length = row.negativeTimerCopy.length = 0;
      for (let tenth = 0; tenth <= Math.ceil(this.layout.delayedDrives[index].delay * 10); tenth++) {
        const copy = t('Next in {seconds}s', { seconds: (tenth / 10).toFixed(1) });
        row.positiveTimerCopy.push(`↻ ${copy}`); row.negativeTimerCopy.push(`↺ ${copy}`);
      }
      row.statusValue = -3;
    }
  }

  frame(regions: readonly RescueWheelRegion[], legendY: number) {
    this.legend.y = legendY;
    for (let wheel = 0; wheel < this.wheelBadges.length; wheel++)
      this.wheelBadges[wheel].position.set(regions[wheel].x, regions[wheel].y);
  }

  show(playing: boolean) { this.root.visible = playing && !!this.layout?.delayedDrives?.length; }

  pose(puzzle: RescuePuzzle) {
    if (!this.root.visible) return;
    for (let wheel = 0; wheel < this.wheelBadges.length; wheel++)
      this.wheelBadges[wheel].scale.set(Math.abs(puzzle.wheels[wheel].angularSpeed) > .01 ? 1.1 : 1);
    for (let index = 0; index < this.rows.length; index++) {
      const row = this.rows[index], drive = puzzle.delayedDrives[index];
      const pending = drive.pendingTravel > .00001 || Math.abs(drive.angularSpeed) > .00001;
      row.relation.visible = !pending;
      row.amounts.visible = pending;
      const positive = Math.round(drive.pendingPositiveRadians * toDegrees);
      const negative = Math.round(drive.pendingNegativeRadians * toDegrees);
      if (positive !== row.positiveValue) {
        row.positiveValue = positive; row.positive.text = this.degreeCopy[positive];
      }
      if (negative !== row.negativeValue) {
        row.negativeValue = negative; row.negative.text = this.degreeCopy[negative];
      }
      const status = !pending ? -2 : Math.abs(drive.angularSpeed) > .00001 ? -1 : Math.ceil(drive.nextSeconds * 10);
      const direction = status === -1 ? Math.sign(drive.angularSpeed) : drive.nextDirection;
      if (status !== row.statusValue || direction !== row.directionValue) {
        row.statusValue = status; row.directionValue = direction;
        row.status.text = status === -2 ? this.idleCopy : status === -1
          ? direction > 0 ? this.positiveTurningCopy : this.negativeTurningCopy
          : direction > 0 ? row.positiveTimerCopy[status] : row.negativeTimerCopy[status];
        row.status.scale.set(1);
        row.status.scale.set(Math.min(1, (this.rows.length > 1 ? 165 : 330) / Math.max(1, row.status.width)));
      }
    }
  }

  destroy() { this.root.destroy({ children: true }); }
}
