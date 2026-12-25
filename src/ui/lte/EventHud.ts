import { hudBottomInset } from '../hudBottomInset';
import { SwordHolder } from './SwordHolder';
import { AwayCard } from '../AwayCard';
import { LeaderboardButton } from '../campaign/LeaderboardButton';
import { hudColumns } from '../hud/hudColumns';
import { eventRankCheat } from '../../debug/EventRankCheat';
import { inlineNoun } from '../../localization/inlineNoun';
import { t, localeRevision } from '../../localization';
import { GameMarkerManager } from '../../game-markers/GameMarkerManager';
import { registerMarker } from '../../game-markers/GameMarkerWidget';
import { eventMarkers } from './eventMarkers';
import { EventCover } from './EventCover';
import { HudNotice } from './HudNotice';
import type { Award } from '../../lte/contract/awards';
import { PackagePayout } from './PackagePayout';
import { EventStarFlights } from './EventStarFlights';
import type { EventReward } from '../../lte/economy/EventReadModel';
import { Container, Graphics } from 'pixi.js';
import type { WebGPURenderer } from 'three/webgpu';
import { BigNumber } from '../../game-data/BigNumber';
import { formatRings } from '../../game-data/formatAmount';
import { formatEventTime } from '../../lte/formatEventTime';
import { stageFraction } from '../../lte/stageFraction';
import type { ModeHud } from '../../lte/ModeController';
import { HudInput } from '../HudInput';
import { ink } from '../HudKit';
import { currencyCounter, menuX } from '../TopBar';
import { EventDialog } from './EventDialog';
import { EventEntryButton } from './EventEntryButton';
import { EventRewards } from './EventRewards';

/** The stage track inside the rail, in rail units (Figma Track 295 × 16 at 33, 5 in the 360 × 26 plate). */
const railTrack = { x: 48, y: 10, width: 295, height: 16 };
import type { EventGoto, EventHudOptions } from './EventUiTypes';

export class EventHud implements ModeHud {
  readonly root = new Container();
  private readonly layers = this.root.addChild(new Container());
  private readonly venue = this.layers.addChild(new Container());
  readonly taps;
  private readonly bar = new Container();
  private readonly rail = new Container();
  private readonly home;
  private readonly input;
  private readonly railInput;
  private readonly wallets;
  private readonly fill;
  private readonly amount;
  private readonly stage;
  private readonly rankButton;
  readonly sword;
  readonly markers;
  private inboxRevision = -1;
  private readonly cover;
  private homeFrames = 0;
  private saveBlocked = false;
  private readonly flights;
  readonly packagePayout;
  private readonly notice;
  private readonly rewards;
  private readonly alert;
  private readonly restoreEffects;
  private ended = false;
  private readonly away: AwayCard;
  private shownOver = false;
  private revision = -1;
  private lastStage = -1;
  private from?: BigNumber;
  private sizeKey = '';
  private readonly invalidateInsets = () => { this.sizeKey = ''; };
  private top = 0;
  private bottom = 0;
  private locale = localeRevision();
  constructor(private opt: EventHudOptions) {
    const { kit, play } = opt;
    opt.host.addEventListener('hud-insets', this.invalidateInsets);
    this.taps = {
      balloon: (until: number) => { if (!this.busy && !this.ended) play.taps.balloon?.(until); },
      markerAt: (x: number, y: number) => (this.busy ? undefined : play.taps.markerAt(x, y)),
      open: (i: number) => {
        if (!this.busy) play.taps.open(i);
      },
      dismiss: () => play.taps.dismiss(),
      fieldActionAt: (x: number, y: number) => {
        const action = !this.busy && play.taps.fieldActionAt?.(x, y);
        if (action) return () => { if (!this.busy) action(); };
      },
    };
    this.cover = new EventCover(kit);
    this.flights = new EventStarFlights(kit, icon => this.walletIcon(icon));
    this.home = new EventEntryButton(
      kit,
      () => {
        if (!this.busy) {
          this.homeFrames = 2;
        }
      },
      true
    );
    this.wallets = (['ring', 'cash-blue', 'gem'] as const).map((key, i) => {
      const counter = currencyCounter(this.bar, kit, key, '0', 110);
      counter.panel.x = 11 + i * 108;
      return counter;
    });
    this.packagePayout = new PackagePayout(kit, this.wallets[0].icon);
    kit.pill(this.bar, menuX - 17, 13, 34);
    kit.icon(this.bar, 'menu', menuX, 30, 21);
    // Figma "HUD/Event stage progress": a 360 × 26 plate at x 15 (the panel adds 5 of shadow room), the stage
    // medal, a 295 × 16 track with the score in white ExtraBold 14, and the finish flag.
    kit.panel(this.rail, 'panel', 10, 0, 370, 36);
    kit.icon(this.rail, 'event-stage', 34, 18, 24, ink);
    this.stage = kit.label(this.rail, '0', 34, 20, 10, 0xffffff, true, 0.5);
    this.rail.addChild(new Graphics().roundRect(railTrack.x, railTrack.y, railTrack.width, railTrack.height, railTrack.height / 2)
      .fill({ color: 0x0e0911, alpha: .24 }));
    this.fill = this.rail.addChild(new Graphics());
    this.amount = kit.label(this.rail, '', railTrack.x + railTrack.width / 2, railTrack.y + railTrack.height / 2, 14, 0xffffff, 'shadow', 0.5);
    kit.icon(this.rail, 'quest-finish', 356, 18, 22, 0xffffff);
    this.markers = new GameMarkerManager(
      eventMarkers(
        opt.model,
        () =>
          opt.inbox
            .awards()
            .filter((a) => a.occurrenceId === opt.id && a.kind === 'stage' && opt.inbox.status(a) === 'ready').length
      )
    );
    registerMarker(this.markers, 'event:stages', kit, this.rail, 372, 6, 14);
    this.sword = new SwordHolder(kit,opt.http,opt.id,opt.world,opt.serverNow,opt.storage,opt.onPlace);
    this.rankButton = new LeaderboardButton(kit, true, () => this.goto('leaderboard'));
    this.railInput = new HudInput(this.rail);
    this.input = new HudInput(this.bar);
    this.bindControls();
    this.notice = new HudNotice(kit);
    this.rewards = new EventRewards(kit, opt, (a) => this.notifyDelivered(a));
    this.rewards.stageScore = () => opt.model().score.value;
    this.away = new AwayCard(kit, opt.away, (origin, amount) => this.fly({ kind: 'event-rings', amount }, origin));
    this.alert = new EventDialog(kit, 'Evacuation');
    this.venue.addChild(
      this.sword.field.root,
      this.rail,
      this.bar,
      // World-space markers, such as collector callouts, pass behind the fixed Home and leaderboard controls.
      play.entries,
      this.home.root,
      this.rankButton.root,
      this.sword.button
    );
    this.layers.addChild(
      play.root,
      this.rewards.panel.root,
      this.rewards.leaderboard.root,
      this.rewards.details.layer,
      this.flights.root,
      this.packagePayout.root,
      this.notice.root
    );
    this.restoreEffects = opt.lendEffects(this.layers);
    this.root.addChild(this.sword.panel.root, this.rewards.reveal.root, this.away.root, this.alert.root, this.cover.root);
  }
  private bindControls() {
    const controls = [
      ['earn-rings', t('Event rings'), 11, 9, 110, 44],
      ['shop:blue-cash', t('Blue cash'), 119, 9, 110, 44],
      ['shop:gems', t('Gems'), 227, 9, 110, 44],
    ] as const;
    for (const [id, label, x, y, width, height] of controls)
      this.input.set(id, { x, y, width, height }, { label, activate: () => this.goto(id) });
    this.railInput.set('stages', { x: 15, y: 5, width: 360, height: 26 },
      { label: t('Stage rewards'), activate: () => this.goto('stages') });
    this.input.set('menu', { x: menuX - 22, y: 9, width: 44, height: 44 },
      { label: t('Player menu'), activate: () => this.opt.playerMenu?.toggle() });
  }
  attachToPage(page: Container) {
    const parent = this.bar.parent!,
      index = parent.getChildIndex(this.bar);
    page.addChild(this.bar);
    return () => {
      if (!parent.destroyed) {
        parent.addChildAt(this.bar, Math.min(index, parent.children.length));
      }
    };
  }
  walletIcon(icon: 'ring' | 'cash-blue' | 'gem') {
    return this.wallets[icon === 'ring' ? 0 : icon === 'cash-blue' ? 1 : 2].icon;
  }
  fly(reward: EventReward, origin: Container) {
    const bounds = origin.getBounds();
    const point = this.root.toLocal({ x: (bounds.minX + bounds.maxX) / 2, y: (bounds.minY + bounds.maxY) / 2 });
    this.flights.play([reward], point.x, point.y, (r) =>
      inlineNoun(t(r.kind === 'event-rings' ? 'Rings' : r.kind === 'blue-cash' ? 'Blue cash' :
        r.kind === 'gems' ? 'Gems' : r.kind === 'manager' ? 'Manager' : 'Cards'))
    );
  }
  notifyDelivered(awards: readonly Award[]) {
    this.notice.enqueue(awards);
  }
  get busy() {
    return this.sword.active || !!this.opt.playerMenu?.open || this.opt.play.busy || this.rewards.visible || this.away.root.visible || this.alert.dialog.modal.open;
  }
  goto(id: EventGoto) {
    if (this.ended || this.sword.active || this.away.root.visible || this.alert.dialog.modal.open) return;
    if (id === 'leaderboard' || id === 'stages') {
      this.opt.play.dismiss();
      this.rewards.open(id === 'leaderboard' ? 'standings' : 'stages', this.opt.id);
    } else this.opt.play.goto(id);
  }
  preview(screen: string) {
    if (screen === 'over') this.over();
    else if (screen === 'results' || screen === 'prizes' || screen === 'stages' || screen === 'standings')
      this.rewards.open(screen, this.opt.id);
    else if (screen !== 'hud') this.goto(screen as EventGoto);
  }
  over() {
    this.ended = true;
    this.sword.end();
  }
  private showOver() {
    this.shownOver = true;
    if (this.rewards.visible) this.rewards.close();
    this.opt.play.dismiss();
    this.alert.close();
    const p = this.alert,
      details = this.opt.details(this.opt.id),
      score = this.opt.model().score;
    p.begin(360);
    p.image(details?.header, 10, 10, 320, 112);
    p.text(t('Evacuation over!'), 170, 146, 23, 300, true);
    p.text(t('{amount} rings', { amount: formatRings(score.value) }), 170, 188, 32, 295, true);
    p.text(t('Stage {stage} of {count}', { stage: score.stagesReached, count: score.stageCount }), 170, 219);
    p.button(
      'results',
      t('See results'),
      24,
      241,
      292,
      47,
      () => {
        p.close();
        this.rewards.open('results', this.opt.id, () => {
          this.homeFrames = 2;
        });
      },
      false,
      true
    );
    p.button('home', t('Home'), 24, 296, 292, 43, () => {
      p.close();
      this.homeFrames = 2;
    });
    p.finish(false);
    p.cancel = () => {};
    p.open();
  }
  update(dt: number) {
    const o = this.opt,
      { host } = o,
      scale = host.clientWidth / 390;
    if (!scale) return;
    if (this.locale !== localeRevision()) {
      this.locale = localeRevision();
      this.bindControls();
      this.revision = -1;
    }
    const h = host.clientHeight / scale,
      size = host.clientWidth + 'x' + host.clientHeight;
    if (this.sizeKey !== size) {
      this.sizeKey = size;
      const css = getComputedStyle(host);
      this.top = parseFloat(css.getPropertyValue('--hud-top')) / scale || 0;
      this.bottom = hudBottomInset(css, scale);
    }
    const d = o.details(o.id),
      m = o.model(),
      top = this.top + 4;
    o.playerMenu?.update(dt,h,top,this.bottom);
    this.bar.y = top;
    this.rail.y = top + 48;
    this.home.set(t('Home'), formatEventTime(d?.seconds ?? 0), false, false);
    if (this.revision !== m.revision) {
      this.revision = m.revision;
      this.markers.requestRefresh();
      [m.wallets.eventRings, m.wallets.blueCash, m.wallets.gems].forEach((v, i) => {
        const l = this.wallets[i].label;
        l.text = formatRings(v);
        l.scale.set(Math.min(1, 42 / Math.max(1, l.getLocalBounds().width)));
      });
      const s = m.score;
      if (s.stagesReached !== this.lastStage) {
        if (this.lastStage >= 0 && s.stagesReached > this.lastStage) o.fx.play('slot-ready', 378, top + 60);
        this.lastStage = s.stagesReached;
        const prev = d?.content?.stages[s.stagesReached - 1];
        this.from = prev ? new BigNumber(prev.threshold) : undefined;
      }
      this.stage.text = String(s.stagesReached);
      this.amount.text = formatRings(s.value) + (s.nextThreshold ? ' / ' + formatRings(s.nextThreshold) : '');
      const fraction = Math.min(1, stageFraction(s.value, this.from, s.nextThreshold));
      this.fill.clear();
      if (fraction > 0) this.fill.roundRect(railTrack.x, railTrack.y, Math.max(railTrack.height, railTrack.width * fraction),
        railTrack.height, railTrack.height / 2).fill(0xfe790d);
    }
    const testPlace = import.meta.env.DEV ? eventRankCheat.placeFor(o.id) : undefined;
    this.rankButton.setRank(testPlace ?? d?.place);
    if (this.inboxRevision !== o.inbox.revision) {
      this.inboxRevision = o.inbox.revision;
      this.markers.requestRefresh();
    }
    if (this.homeFrames > 0) {
      this.cover.show(t('Returning home...'), d?.header, h);
      if (--this.homeFrames === 0) {
        this.cover.hide();
        try {
          o.goHome();
        } catch (error) {
          if (!o.saveError?.()) throw error;
        }
        if (this.root.destroyed) return;
      }
    }
    if (o.saveError?.() && !this.saveBlocked) {
      this.saveBlocked = true;
      this.opt.play.dismiss();
      const p = this.alert;
      p.close();
      p.begin(200, t('Progress could not be saved'));
      p.text(t('Free some storage and try again.'), 170, 100, 15);
      p.button(
        'retry',
        t('Retry'),
        24,
        134,
        292,
        47,
        () => {
          o.retrySave?.();
          if (!o.saveError?.()) {
            this.saveBlocked = false;
            p.close();
            this.shownOver = false;
          }
        },
        false,
        true
      );
      p.finish(false);
      p.cancel = () => {};
      p.open();
    }
    if (!this.saveBlocked) this.away.update(dt, h, this.top, this.bottom);
    if (!this.saveBlocked && this.ended && !this.shownOver && !this.away.root.visible && !o.play.revealing && !this.rewards.reveal.active)
      this.showOver();
    this.packagePayout.update(dt, h, top, this.bottom);
    this.notice.update(dt, top + 255);
    const blocked = !!o.playerMenu?.open || this.rewards.visible || this.away.root.visible || this.alert.dialog.modal.open || this.ended;
    this.venue.visible = !o.play.showingBox;
    this.layers.visible = !this.rewards.reveal.active;
    this.sword.update(dt,h,this.top,this.bottom);
    o.play.update(dt, h, scale, this.top, this.bottom, blocked || this.sword.active);
    const dock = o.play.dock;
    // Figma event HUD: Rank in the right top band, Event home in the fixed slot 64 under it.
    this.rankButton.root.position.set(hudColumns.right, dock.band);
    this.home.root.position.set(hudColumns.right, dock.band + hudColumns.eventDrop);
    this.sword.place(dock.band);
    this.flights.update(dt, dock);
    this.venue.interactiveChildren = !this.busy && !this.ended;
    this.rewards.update(dt, h, this.top, this.bottom);
    this.rewards.details.managerPreview?.update(dt, h, this.top, this.bottom);
    this.alert.layout(dt, h, this.top, this.bottom);
    o.fx.update(dt);
  }
  beforeWorldRender(renderer: WebGPURenderer, dt: number) {
    this.opt.play.beforeWorldRender?.(renderer, dt);
    this.rewards.details.managerPreview?.portrait.render(renderer, dt);
  }
  renderOverlayScene(renderer: WebGPURenderer, dt: number) {
    return this.rewards.reveal.render(renderer, dt) || (this.opt.play.renderOverlayScene?.(renderer, dt) ?? false);
  }
  destroy() {
    this.opt.host.removeEventListener('hud-insets', this.invalidateInsets);
    this.restoreEffects();
    this.markers.dispose();
    this.cover.destroy();
    this.rewards.destroy();
    this.away.destroy();
    this.alert.destroy();
    this.input.destroy();
    this.railInput.destroy();
    this.sword.destroy();
    this.rankButton.destroy();
    this.home.destroy();
    this.opt.play.destroy();
    this.root.destroy({ children: true });
  }
}
