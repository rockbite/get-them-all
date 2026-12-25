import { Container, Rectangle } from 'pixi.js';
import { inlineX } from '../../localization/direction';
import { t, plural, tContent, localeRevision } from '../../localization';
import { managerDef } from '../../game/managers/ManagerEconomy';
import { RewardDetails } from '../rewards/RewardDetails';
import type { Award } from '../../lte/contract/awards';
import { BoxRevealHud } from '../boxes/BoxRevealHud';
import type { StandingsResponse } from '../../lte/contract/competition';
import { LeaderboardPage } from './LeaderboardPage';
import { BigNumber } from '../../game-data/BigNumber';
import { formatRings } from '../../game-data/formatAmount';
import { drawRewardTier, tierHeight, type InspectPrize, type RewardRow as Row } from './RewardTier';
import { EventDialog } from './EventDialog';
import type { EventDetails, EventScreenSource } from './EventUiTypes';
import { HudKit } from '../HudKit';
import { rewardItemView } from './rewardItemView';
import { playResourceSound } from '../../audio/ResourceSound';
import { ShopScroll } from '../boxes/ShopScroll';
import { HudInput } from '../HudInput';
import { ink } from '../HudKit';
import { stageFraction } from '../../lte/stageFraction';
import { drawStageRow, finalRowHeight, setStageFill, stageRowHeight, stageRowStep, type StageBar, type StageRow } from './StageRewardRows';

type Page = 'stages' | 'standings' | 'prizes' | 'results';

const stagePrizes = (details?: EventDetails) => details?.content?.stages.filter(stage => stage.items.length) ?? [];

/** Figma "Stage rewards" (23:4895): the list scrolls under the last stage, which stays pinned above the footer. */
const stagesHeight = 490, listTop = 86, pinnedTop = 362, listBottom = pinnedTop + finalRowHeight, footerTop = 433;

/** Both HUDs can inspect the same prizes. Closing these panels never changes game mode. */
export class EventRewards {
  readonly panel;
  readonly leaderboard;
  readonly reveal;
  readonly details;
  private reveals: { type: 'small' | 'big'; ids: readonly string[]; copies?: ReadonlyMap<string, number> }[] = [];
  private page?: Page;
  private id = '';
  private offset = 0;
  private response?: StandingsResponse;
  private rewardsFailed = false;
  private finalAwardsListed = false;
  private standingsFailed = false;
  private loading = false;
  private elapsed = 0;
  private generation = 0;
  private signature = '';
  private status?: () => string;
  private returnTo?: () => void;
  private rows: Row[] = [];
  private dragY?: number;
  private readonly stageScroll = new ShopScroll(0, false, undefined, 340);
  private readonly stageArt = this.stageScroll.content.addChild(new Container({ eventMode: 'none' }));
  private readonly stageInput = new HudInput(this.stageScroll.content);
  /** The last stage, drawn above the list so rows slide under it. Taps on its card never reach a hidden row. */
  private readonly pinned = new Container({ eventMode: 'static', hitArea: new Rectangle(6, pinnedTop, 328, finalRowHeight) });
  private readonly pinnedArt = this.pinned.addChild(new Container({ eventMode: 'none' }));
  private readonly pinnedInput = new HudInput(this.pinned);
  private stageScale = 0;
  /** The stage to bring into view when the page opens. */
  private stageTarget?: number;
  private stageBar?: { bar: StageBar; from?: BigNumber; next: BigNumber };
  /** The live event score, which fills the bar of the stage being played. */
  stageScore?: () => BigNumber | undefined;
  constructor(kit: HudKit, private source: EventScreenSource, private delivered: (awards: readonly Award[]) => void) {
    this.reveal = new BoxRevealHud(kit, source.uiRenderer);
    this.details = new RewardDetails(kit, source.inspectManager);
    this.panel = new EventDialog(kit, t('Event rewards'));
    this.panel.cancel = () => this.close();
    this.panel.dialog.input.root.addChild(this.stageScroll.root, this.pinned);
    this.stageScroll.root.visible = this.pinned.visible = false;
    this.leaderboard = new LeaderboardPage(kit, source.storage, this.inspect, () => this.close(),
      tab => this.open(tab, this.id, this.returnTo), () => this.fetchStandings(), () => this.editProfile(false));
    const node = this.panel.root;
    node.on('wheel', (e) => this.move(Math.sign(e.deltaY)));
    node.on('pointerdown', (e) => {
      this.dragY = node.toLocal(e.global).y;
    });
    node.on('pointermove', (e) => {
      if (this.dragY === undefined) return;
      const y = node.toLocal(e.global).y,
        delta = this.dragY - y;
      if (Math.abs(delta) > 40) {
        this.move(Math.sign(delta));
        this.dragY = y;
      }
    });
    node
      .on('pointerup', () => {
        this.dragY = undefined;
      })
      .on('pointerupoutside', () => {
        this.dragY = undefined;
      });
  }
  readonly inspect: InspectPrize = (prize, source, context) => {
    this.details.inspect(prize.payload, prize.amount, context, source);
  };
  get visible() {
    return !!this.page;
  }
  open(page: Page, id: string, returnTo?: () => void) {
    // A rank cheat can request the board again while it is already onscreen.
    // Retain its scroll position and use the standings we already fetched.
    if (page === 'standings' && this.page === page && this.id === id && this.response) {
      this.signature = '';
      return;
    }
    this.generation++;
    this.loading = false;
    this.rewardsFailed = false;
    this.standingsFailed = false;
    this.response = undefined;
    this.finalAwardsListed = false;
    this.page = page;
    this.id = id;
    this.offset = 0;
    this.returnTo = returnTo;
    this.status = undefined;
    this.signature = '';
    this.elapsed = 0;
    this.source.prepare?.(id);
    if (page === 'results') this.sync();
    if (page === 'standings' || page === 'results') this.fetchStandings();
    if (page === 'stages') {
      void this.source.syncStage?.(id).catch(() => {});
      const details = this.source.details(id);
      const first = this.source.inbox
        .awards()
        .find((a) => a.occurrenceId === id && a.kind === 'stage' && this.source.inbox.status(a) === 'ready');
      this.stageTarget = first?.stage ?? (details?.stagesReached ?? 0) + 1;
    }
    if (page === 'prizes' || page === 'standings') {
      this.panel.close();
      this.leaderboard.open(page);
    } else {
      this.leaderboard.close();
      this.draw();
      this.panel.open();
    }
  }
  private sync() {
    const gen = this.generation, final = this.response?.phase === 'final';
    void this.source.inbox
      .sync()
      .then((awards) => {
        this.delivered(awards);
        if (gen === this.generation) {
          this.rewardsFailed = false;
          if (final) this.finalAwardsListed = true;
          this.status = undefined;
          this.signature = '';
        }
      })
      .catch(() => {
        if (gen === this.generation) {
          if (this.recoverBackup()) return;
          this.rewardsFailed = true;
          this.status = () => t('Could not collect the reward. Please try again.');
          this.signature = '';
        }
      });
  }
  private editProfile(firstVisit: boolean) {
    if (!this.response || this.page !== 'standings') return;
    const generation = this.generation;
    this.source.playerMenu?.showStandingsProfile(firstVisit, this.response.self, () => {
      if (generation !== this.generation) return;
      this.generation++;
      this.loading = false;
      this.fetchStandings();
    });
  }
  private fetchStandings() {
    if (this.loading) return;
    this.loading = true;
    this.standingsFailed = false;
    this.elapsed = 0;
    const gen = this.generation;
    const id = this.id;
    void Promise.resolve(this.source.playerMenu?.syncPublicProfile()).then(() => this.source.standings(id))
      .then((data) => {
        if (gen !== this.generation) return;
        const first = !this.response;
        const becameFinal = data.phase === 'final' && this.response?.phase !== 'final';
        this.response = data;
        if (this.page === 'results' && becameFinal) {
          this.sync();
          this.source.refreshResults?.();
        }
        this.signature = '';
        if (first && data.phase === 'live') this.editProfile(true);
      })
      .catch(() => {
        if (gen === this.generation) this.standingsFailed = true;
      })
      .finally(() => {
        if (gen === this.generation) {
          this.loading = false;
          if (this.page === 'results') this.signature = '';
        }
      });
  }
  private readonly pageSize = 3;
  private move(delta: number) {
    if (this.page === 'stages') return;
    const next = Math.max(0, Math.min(this.rows.length - this.pageSize, this.offset + delta));
    if (next !== this.offset) {
      this.offset = next;
      this.signature = '';
    }
  }
  close() {
    this.details.close();
    const done = this.returnTo;
    if (this.page === 'results') this.source.resultsSeen?.(this.id);
    this.generation++;
    this.page = undefined;
    this.returnTo = undefined;
    this.panel.close();
    this.leaderboard.close();
    done?.();
  }
  private claim(ids: string[]) {
    const generation = this.generation;
    void this.source.inbox.claim(ids).then(results => {
      if (generation === this.generation) this.presentClaim(results);
    }).catch(() => {
      if (generation !== this.generation) return;
      if (this.recoverBackup()) return;
      this.status = () => t('Could not collect the reward. Please try again.');
      this.rewardsFailed = true;
      this.signature = '';
    });
  }
  private recoverBackup() {
    return this.source.playerMenu?.showBackupConflict(() => {
      // Recovery replaces the reward flow; do not navigate to another event over it.
      this.returnTo = undefined;
      this.close();
    });
  }
  private presentClaim(results: import('../../lte/awards/AwardInbox').ClaimResult[]) {
    this.rewardsFailed = false;
    const applied = results.flatMap((r) => (r.ok ? r.applied : []));
    if (applied.length) this.source.presentAwards?.(applied);
    const cards = new Map<string, number>();
    for (const item of applied) {
      if (item.kind === 'cash' || item.kind === 'gems') playResourceSound(item.kind, 'collect');
      if (item.kind === 'manager-cards' && item.cashInstead) playResourceSound('cash', 'collect');
      if (item.kind === 'box') playResourceSound('boxes', 'collect');
      if (item.kind === 'box') this.reveals.push({ type: item.box, ids: item.cards });
      if (item.kind === 'manager-cards' && !item.cashInstead)
        cards.set(item.managerId, (cards.get(item.managerId) ?? 0) + item.count);
      if (item.kind === 'event-manager-level')
        cards.set(item.managerId, (cards.get(item.managerId) ?? 0) + 1);
    }
    if (cards.size) this.reveals.push({ type: 'small', ids: [...cards.keys()], copies: cards });
    this.nextReveal();
    const gifts = () => applied.map((item) => {
      if (item.kind === 'consumable') return rewardItemView(item).label;
      if (item.kind === 'box') return item.box === 'small' ? plural('{count} card from small box', '{count} cards from small box', item.cards.length) : plural('{count} card from big box', '{count} cards from big box', item.cards.length);
      if (item.kind === 'manager-cards')
        return item.cashInstead ? t('{amount} cash', { amount: formatRings(item.cashInstead) }) : rewardItemView(item).label;
      if (item.kind === 'event-manager-level')
        return t('{name} Lv {level}', { name: tContent(managerDef(item.managerId).name), level: item.level });
      return t(item.kind === 'cash' ? '{amount} cash' : '{amount} gems', { amount: formatRings(item.amount) });
    });
    this.status = applied.length ? () => gifts().join(', ') : undefined;
    this.signature = '';
  }
  private nextReveal = () => {
    if (this.reveal.active) return;
    const next = this.reveals.shift();
    if (next) this.reveal.open(next.type, next.ids, this.nextReveal, next.copies);
  };
  private collectRows(): Row[] {
    const inbox = this.source.inbox;
    if (this.page === 'results')
      return inbox
        .awards()
        .filter((a) => a.occurrenceId === this.id && inbox.status(a) !== 'claimed')
        .map((a) => ({
          title: () => a.kind === 'rank' ? t('Rank prize') : t('Stage {stage}', { stage: a.stage ?? 0 }),
          items: a.items,
          state: inbox.status(a),
          awardId: inbox.status(a) === 'ready' ? a.id : undefined,
        }));
    return [];
  }
  private draw() {
    const { panel: p } = this,
      d = this.source.details(this.id),
      inbox = this.source.inbox;
    const pageSize = this.pageSize;
    const standings = this.response,
      page = this.page;
    if (page === 'standings' || page === 'prizes') {
      this.leaderboard.draw(d, standings, this.standingsFailed);
      return;
    }
    this.stageScroll.root.visible = this.pinned.visible = page === 'stages';
    if (page === 'stages') {
      this.drawStages(d);
      return;
    }
    this.clearStages();
    this.rows = this.collectRows();
    this.offset = Math.max(0, Math.min(this.offset, this.rows.length - pageSize));
    const visibleRows = this.rows.slice(this.offset, this.offset + pageSize);
    const firstRowY = 146;
    const pagerY = firstRowY + visibleRows.reduce((height, row) => height + tierHeight(row), 0) + 6;
    const footerY = pagerY + (this.rows.length > pageSize ? 48 : 8);
    const ready = this.rows.flatMap(row => row.awardId ? [row.awardId] : []);
    const retry = this.rewardsFailed || this.rows.some(row => row.state === 'pending') || (page === 'results' && !inbox.listed);
    const hasFooter = retry || page === 'results' || ready.length > 1;
    p.begin(footerY + (hasFooter ? 58 : 10) + (this.status ? 25 : 0), d?.name ?? t('Event results'));
    let info = '';
    if (page === 'results') {
      info =
        standings?.phase === 'final'
          ? t('Place {place} of {count}', { place: standings.self.place, count: standings.bucketSize })
          : this.standingsFailed ? t('Standings unavailable.')
          : !standings ? t('Loading standings...') : t('Final ranks are being calculated.');
      p.text(t('Event results'), 170, 85, 16, 285, true);
      if (standings && standings.phase !== 'final')
        p.text(t('Tap the gift again in a moment.'), 170, 108, 14, 300);
      if (this.finalAwardsListed && !d?.stagesReached && !inbox.rankAward(this.id))
        p.text(t('Reach stage 1 to earn a rank prize'), 170, 109, 12);
    }
    p.text(info, 170, 128, 14, 305, true);
    let y = firstRowY;
    for (const row of visibleRows) {
      drawRewardTier(p, row, y, this.inspect, id => this.claim([id]));
      y += tierHeight(row);
    }
    if (this.rows.length > pageSize) {
      p.button('prev', t('Previous'), inlineX(340, 21, 81), pagerY, 81, 36, () => this.move(-pageSize), this.offset === 0, false, undefined, 'continue');
      p.text(
        this.offset + 1 + ' - ' + Math.min(this.rows.length, this.offset + pageSize) + ' / ' + this.rows.length,
        170,
        pagerY + 18,
        12
      );
      p.button('next', t('Next'), inlineX(340, 238, 81), pagerY, 81, 36, () => this.move(pageSize), this.offset + pageSize >= this.rows.length, false, undefined, 'continue');
    }
    if (retry)
      // Figma's results states (152:34863) put Retry on the same blue clay as Claim all and Done.
      p.button('sync', t('Retry'), 24, footerY, 292, 44, () => this.sync(), false, true);
    else if (ready.length && (page === 'results' || ready.length > 1))
      p.button('all', t('Claim all'), 24, footerY, 292, 44, () => this.claim(ready), false, true);
    else if (page === 'results') p.button('done', standings?.phase === 'final' ? t('Done') : t('Close'), 24, footerY, 292, 44, () => this.close(), false, true);
    if (!this.rows.length && !info && !d?.content) p.text(t('Loading prizes...'), 170, firstRowY + 21);
    if (this.status) p.text(this.status(), 170, p.height - 16, 11, 310, true);
    p.finish();
  }
  /** Every stage with a prize, in the state the inbox and the score give it. */
  private stageRows(d?: EventDetails) {
    const inbox = this.source.inbox, reached = d?.stagesReached ?? 0;
    let pending = false, current = false;
    const rows = stagePrizes(d).map((s): StageRow => {
      const award = inbox.stageAward(this.id, s.stage), status = award && inbox.status(award);
      pending ||= status === 'pending';
      // A reached stage waits for its award, or for an update that can apply it.
      const state: StageRow['state'] = status === 'claimed' ? 'claimed' : status === 'ready' ? 'ready'
        : status || s.stage <= reached ? 'waiting' : current ? 'locked' : 'current';
      if (state === 'current') current = true;
      return {
        stage: s.stage,
        goal: t('{amount} rings', { amount: formatRings(new BigNumber(s.threshold)) }),
        items: s.items,
        state,
        note: state !== 'waiting' ? undefined : status === 'needs-update' ? t('Update to collect') : t('Syncing'),
        awardId: state === 'ready' ? award?.id : undefined,
      };
    });
    return { rows, pending };
  }
  private clearStages() {
    for (const child of this.stageArt.removeChildren()) child.destroy({ children: true });
    for (const child of this.pinnedArt.removeChildren()) child.destroy({ children: true });
    this.stageInput.begin();
    this.stageInput.end();
    this.pinnedInput.begin();
    this.pinnedInput.end();
    this.stageBar = undefined;
  }
  private drawStages(d?: EventDetails) {
    const { panel: p } = this, { kit } = p, scroll = this.stageScroll;
    const { rows, pending } = this.stageRows(d);
    const ready = rows.flatMap(row => row.awardId ? [row.awardId] : []);
    const retry = this.rewardsFailed || pending;
    p.begin(stagesHeight + (this.status ? 22 : 0), t('Stage rewards'));
    // The list and the pinned stage sit above the panel surface, which the dialog registers first.
    p.dialog.input.root.addChild(scroll.root, this.pinned);
    if (d?.name) {
      const name = kit.label(p.face, d.name, 170, 70, 18, ink, 'black', .5);
      name.scale.set(Math.min(1, 290 / Math.max(1, name.width)));
    }
    this.clearStages();
    this.stageInput.begin();
    this.pinnedInput.begin();
    const final = rows.at(-1), listed = rows.slice(0, -1);
    const thresholds = d?.content?.stages ?? [];
    const follow = (row: StageRow, bar?: StageBar) => {
      if (!bar) return;
      const at = (stage: number) => thresholds.find(s => s.stage === stage)?.threshold;
      const next = at(row.stage), from = at(row.stage - 1);
      if (next) this.stageBar = { bar, next: new BigNumber(next), from: from ? new BigNumber(from) : undefined };
    };
    const claim = (id: string) => this.claim([id]);
    listed.forEach((row, i) => {
      const y = 3 + i * stageRowStep;
      // A focused row clears the pinned stage, which covers the bottom of the list.
      const reveal = () => scroll.reveal(y, stageRowHeight + listBottom - pinnedTop + 6);
      follow(row, drawStageRow(kit, this.stageArt, this.stageInput, row, 6, y, false, { inspect: this.inspect, claim, reveal }).bar);
    });
    if (final) follow(final, drawStageRow(kit, this.pinnedArt, this.pinnedInput, final, 6, pinnedTop, true, { inspect: this.inspect, claim }).bar);
    this.stageInput.end();
    this.pinnedInput.end();
    // The last listed row comes to rest just above the pinned stage.
    const content = listed.length * stageRowStep + 3 + listBottom - pinnedTop;
    if (!this.stageScale) scroll.layout(listTop, listBottom - listTop, this.panel.face.worldTransform.a || 1, content);
    else scroll.extendContent(content);
    scroll.stop();
    if (this.stageTarget !== undefined) {
      const index = listed.findIndex(row => row.stage >= this.stageTarget!);
      this.stageTarget = undefined;
      // Show the row before the target too, so the player sees where they came from.
      scroll.scrollTo(index < 0 ? content : Math.max(0, index - 1) * stageRowStep);
    }
    this.updateStageBar();
    if (retry) p.button('sync', t('Retry'), 95, footerTop, 150, 44, () => this.sync(), false, true);
    else if (ready.length > 1) p.button('all', t('Claim all'), 95, footerTop, 150, 44, () => this.claim(ready), false, true, undefined, 'buy', 'green');
    else p.button('done', t('OK'), 120, footerTop, 100, 44, () => this.close(), false, true, undefined, 'buy', 'green');
    if (!rows.length && !d?.content) p.text(t('Loading prizes...'), 170, 200);
    if (this.status) p.text(this.status(), 170, p.height - 18, 11, 310, true);
    p.finish();
  }
  private updateStageBar() {
    const follow = this.stageBar, score = this.stageScore?.();
    if (follow) setStageFill(follow.bar, score ? stageFraction(score, follow.from, follow.next) : 0);
  }
  update(dt: number, h: number, top: number, bottom: number) {
    if (this.details.dialog.modal.open) this.details.layout(dt, h, top, bottom);
    this.reveal.update(dt, h, this.panel.root.worldTransform.a || 1, top, bottom);
    if (!this.page) return;
    const d = this.source.details(this.id);
    const leaderboard = this.page === 'standings' || this.page === 'prizes';
    const key = leaderboard ? [
      localeRevision(), this.page, d?.content?.rewardPack.ranks.length, d?.stagesReached === 0, this.standingsFailed,
      this.response?.phase, this.response?.revision, this.response?.self.score,
    ].join('|') : [
      localeRevision(), this.page,
      this.offset,
      this.source.inbox.revision,
      d?.stagesReached,
      d?.content?.stages.length,
      this.response?.phase, this.standingsFailed,
      this.loading,
      this.rewardsFailed,
      !!this.status,
    ].join('|');
    // Keep the moving rows alive until they land. The latest poll or cheat
    // will redraw on the next frame, using the rank the player just saw.
    if (key !== this.signature && !(this.page === 'standings' && this.leaderboard.moving)) {
      this.signature = key;
      this.draw();
    }
    if (this.page === 'standings' || this.page === 'results') {
      this.elapsed += dt;
      if (this.response?.phase !== 'final' && this.elapsed >= (this.response?.phase === 'closing' ? 5 : 30))
        this.fetchStandings();
    }
    if (leaderboard) this.leaderboard.update(dt, h, top, bottom);
    else this.panel.layout(dt, h, top, bottom);
    if (this.page === 'stages') {
      const { face } = this.panel, scroll = this.stageScroll, scale = face.worldTransform.a || 1;
      if (Math.abs(scale - this.stageScale) > 1e-4) {
        this.stageScale = scale;
        scroll.layout(listTop, listBottom - listTop, scale);
      }
      scroll.update(dt);
      scroll.root.alpha = this.pinned.alpha = face.alpha;
      this.updateStageBar();
    }
  }
  destroy() {
    this.generation++;
    this.details.destroy();
    this.reveal.destroy();
    this.leaderboard.destroy();
    this.panel.destroy();
  }
}
