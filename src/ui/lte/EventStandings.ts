import { Container, Graphics, type Sprite } from 'pixi.js';
import { playSound } from '../../audio/GameSound';
import {eventStandingCard,standingHeight as rowHeight} from './eventStandingCard';
import { t } from '../../localization';
import { rankTravel, type StandingPosition } from '../../lte/competition/standingMotion';
import { standingsLines } from '../../lte/competition/standingsLines';
import type { StandingsResponse } from '../../lte/contract/competition';
import type { GameLabel } from '../GameLabel';
import { HudInput } from '../HudInput';
import { HudKit, ink, muted } from '../HudKit';
import { ShopScroll } from '../boxes/ShopScroll';

const medals = [0xf2c366, 0xbfcdd6, 0xe0aa87];
const liftTime = .22;
const settleTime = .30;

function ease(t: number) {
  const x = Math.max(0, Math.min(1, t));
  // Zero velocity and acceleration at both ends.
  return x * x * x * (10 + x * (6 * x - 15));
}
const cardWidth = 365;

interface PlayerRow extends StandingPosition {
  node: Container;
  rank: GameLabel;
  badge: Graphics;
  regularTint: number;
  displayedPlace: number;
}

function showRank(row: PlayerRow, place: number) {
  if (row.displayedPlace === place) return false;
  row.displayedPlace = place;
  const medal = medals[place - 1];
  row.badge.tint = medal ?? row.regularTint;
  row.rank.tint = medal === undefined ? 0xffffff : ink;
  row.rank.text = '#' + place;
  return true;
}

/** Player rows share the scrolling surface with the travelling profile button. */
export class EventStandings {
  readonly root = new Container();
  readonly height: number;
  private readonly rows: PlayerRow[] = [];
  private self?: PlayerRow;
  private pinnedBackdrop?: Sprite;
  private profileInput?: HudInput;
  private motion?: { from: Map<number, number>; listY: number; elapsed: number; duration: number; previous: number; lastTick: number; cameraStart: number };
  private follow = true;

  constructor(kit: HudKit, data: StandingsResponse, private scroll: ShopScroll,
    editProfile: () => void) {
    let y = 3;
    for (const line of standingsLines(data.entries)) {
      if (line.kind === 'gap') {
        kit.label(this.root, '· · ·', 195, y + 10, 18, muted, true, .5);
        y += 23;
        continue;
      }
      const player = line.row;
      const {node,art,rank,badge,regularTint} = eventStandingCard(kit,player,390,player.self);
      this.root.addChild(node);
      node.y=y;
      const row = {node,rank,badge,regularTint,
        displayedPlace: 0, y, height: rowHeight, place: player.place };
      showRank(row, player.place);
      if (player.self) {
        this.self = row;
        this.pinnedBackdrop = kit.rule(art, 0, 0, 380, rowHeight, 0xf3eade);
        art.setChildIndex(this.pinnedBackdrop, 0);
        this.pinnedBackdrop.visible = false;
        this.profileInput = new HudInput(node);
        this.profileInput.set('edit-my-profile', { x: 9, y: 1, width: cardWidth, height: rowHeight - 6 },
          { label: t('Player Profile'), activate: editProfile, focus: () => this.releaseCamera() });
      }
      this.rows.push(row);
      y += rowHeight;
    }
    this.height = y;
    if (this.self) this.root.setChildIndex(this.self.node, this.root.children.length - 1);
  }

  start(previous: number, reveal: boolean) {
    const self = this.self;
    if (!self) return;
    if (previous === self.place || window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      if (reveal || previous !== self.place) this.scroll.reveal(self.y, self.height);
      return;
    }
    const from = rankTravel(this.rows, self, previous);
    const start = from.get(self.place)!;
    this.scroll.reveal(start, self.height);
    const distance = Math.abs(self.y - start) / rowHeight;
    this.motion = { previous, from, listY: start, elapsed: 0, cameraStart: -this.scroll.content.y,
      duration: Math.min(2.4, .80 + .08 * distance), lastTick: 0 };
    this.update(0);
  }

  get moving() { return !!this.motion; }

  releaseCamera() { this.follow = false; }
  updateViewport(offset: number, height: number) {
    const self = this.self;
    if (self && this.pinnedBackdrop) {
      // Keep the same card and profile hit area as it slides onto either edge.
      const listY = this.motion?.listY ?? self.y;
      self.node.y = Math.max(offset, Math.min(listY, offset + height - self.height));
      this.pinnedBackdrop.visible = self.node.y !== listY;
    }
    for (const { node, height: h } of this.rows) node.renderable = node.y + h >= offset && node.y <= offset + height;
  }

  update(dt: number) {
    const m = this.motion, self = this.self;
    if (!m || !self) return;
    m.elapsed += dt;
    const progress = ease((m.elapsed - liftTime) / m.duration);
    const start = m.from.get(self.place)!;
    const y = start + (self.y - start) * progress;
    let rank = m.previous;
    const direction = Math.sign(self.place - m.previous);
    for (const row of this.rows) {
      const from = m.from.get(row.place);
      if (from === undefined || row === self) continue;
      // Each overtaken row gives way as the player's card reaches its centre.
      const midpoint = (from + row.y) / 2;
      const phase = Math.max(0, Math.min(1, .5 + direction * (y - midpoint) / rowHeight));
      const passed = phase >= .5;
      const oldPlace = row.place + direction;
      showRank(row, passed ? row.place : oldPlace);
      if (passed) rank = direction > 0 ? Math.max(rank, oldPlace) : Math.min(rank, oldPlace);
      row.node.y = from + (row.y - from) * ease(phase);
    }
    m.listY = y;
    const settle = ease((m.elapsed - liftTime - m.duration) / settleTime);
    const lift = ease(m.elapsed / liftTime) * (1 - settle);
    self.node.scale.set(1 + .018 * lift);
    self.node.x = -195 * .018 * lift;
    if (progress === 1) rank = self.place;
    if (showRank(self, rank) && m.elapsed - m.lastTick >= .13 && dt > 0) {
      playSound('tab');
      m.lastTick = m.elapsed;
    }
    if (this.follow) {
      // Ease between valid scroll offsets. Clamping a camera locked to the moving
      // card would abruptly start or stop the list near the first and last rows.
      const destination = this.scroll.centeredOffset(self.y + self.height / 2);
      this.scroll.scrollTo(m.cameraStart + (destination - m.cameraStart) * progress);
    } else this.scroll.refresh();
    if (settle === 1) this.motion = undefined;
  }

  destroy() {
    this.profileInput?.destroy();
    this.root.destroy({ children: true });
  }
}
