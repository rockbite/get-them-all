import { inlineX, rightToLeft } from '../../localization/direction';
import { t, localeRevision, currentLocale } from '../../localization';
import type { WebGPURenderer } from 'three/webgpu';
import { EventCover } from './EventCover';
import { HudNotice } from './HudNotice';
import type { Award } from '../../lte/contract/awards';
import { Container, Graphics } from 'pixi.js';
import { formatEventTime } from '../../lte/formatEventTime';
import { EventEntryButton } from './EventEntryButton';
import { EventDialog } from './EventDialog';
import { EventRewards } from './EventRewards';
import type { CampaignEventOptions } from './EventUiTypes';
import { briefingRewards } from './BriefingRewards';
import { cream, ink, placeInline } from '../HudKit';

import { briefingFailures } from './briefingFailure';
import type { EntryPhase } from '../../lte/EventEntryFlow';

export class CampaignEventEntry {
  readonly root = new Container();
  readonly entries = new Container();
  private readonly tile;
  private readonly briefing;
  private readonly cover;
  private readonly notice;
  private readonly rewards;
  private id?: string;
  private last = '';
  private transferLabel?: ReturnType<EventDialog['text']>;
  private transferFill?: ReturnType<EventDialog['kit']['panel']>;
  private compact = false;
  private previewPhase?: EntryPhase;
  private requestedPreview?: string;
  private stageRow?: ReturnType<typeof briefingRewards>;
  private rankRow?: ReturnType<typeof briefingRewards>;
  private rowsFor?: string;
  constructor(private opt: CampaignEventOptions) {
    this.cover = new EventCover(opt.kit);
    this.tile = new EventEntryButton(opt.kit, () => this.open());
    this.briefing = new EventDialog(opt.kit, t('Event briefing'));
    this.notice = new HudNotice(opt.kit);
    this.rewards = new EventRewards(opt.kit, opt, (a) => this.notifyDelivered(a));
    this.briefing.cancel = () => {
      if (!this.entering || this.opt.phase().kind === 'downloading') this.close();
    };
    this.entries.addChild(this.tile.root);
    this.root.addChild(
      this.briefing.root,
      this.rewards.panel.root,
      this.rewards.leaderboard.root,
      this.rewards.details.layer,
      this.notice.root,
      this.cover.root
    );
  }
  get rewardReveal() {
    return this.rewards.reveal;
  }
  renderOverlayScene(renderer: WebGPURenderer, dt: number) {
    return this.rewards.reveal.render(renderer, dt);
  }
  notifyDelivered(awards: readonly Award[]) {
    this.notice.enqueue(awards);
  }
  markerCount() {
    const state = this.opt.entry();
    return Number(state.kind === 'active' && !state.joined) + this.opt.inbox.outstanding();
  }
  get busy() {
    return this.briefing.dialog.modal.open || this.rewards.visible;
  }
  get visible() {
    return this.tile.root.visible;
  }
  private get entering() {
    const p = this.opt.phase().kind;
    return p === 'downloading' || p === 'joining' || p === 'switching';
  }
  preview(screen: string) {
    this.requestedPreview = screen;
    if (import.meta.env.DEV && screen === 'briefing') {
      const query = new URLSearchParams(location.search),
        kind = query.get('phase');
      if (kind === 'downloading') this.previewPhase = { kind, progress: 0.42, transfer: {received: 420000, total: 1000000, bytesPerSecond: 82000} };
      else if (kind === 'joining' || kind === 'switching') this.previewPhase = { kind };
      else if (kind === 'failed' || (kind && kind in briefingFailures)) {
        const reason = kind === 'failed' ? query.get('reason') ?? 'offline' : kind;
        if (reason in briefingFailures)
          this.previewPhase = { kind: 'failed', reason: reason as Extract<EntryPhase, { kind: 'failed' }>['reason'] };
      }
    }
  }
  close() {
    this.previewPhase = undefined;
    this.cover.hide();
    this.rewards.details.close();
    this.briefing.close();
    this.id = undefined;
    this.last = '';
    this.rowsFor = undefined;
    this.opt.closeBriefing?.();
  }
  private open() {
    const s = this.opt.entry();
    if (s.kind === 'hidden') return;
    if (s.kind === 'results') {
      this.opt.refreshResults?.();
      this.rewards.open('results', s.occurrenceId);
      return;
    }
    const wasOpen = this.briefing.dialog.modal.open;
    this.showBriefing(s.occurrence.id);
    if (!wasOpen && this.briefing.dialog.modal.open)
      this.opt.analytics?.briefingOpen(s.occurrence, s.kind === 'active' && s.updateRequired ? 'update-required' : s.kind);
  }
  private showBriefing(id: string) {
    const state = this.opt.entry();
    if (state.kind === 'active' && !state.updateRequired && !this.previewPhase) this.opt.prepareEntry(id);
    else this.opt.prepare?.(id);
    this.id = id;
    this.last = '';
    this.draw();
    this.briefing.open();
  }
  private locale = -1;
  private draw() {
    if (this.locale !== localeRevision()) { this.locale = localeRevision(); this.last = ''; }
    const id = this.id;
    if (!id) return;
    const p = this.briefing,
      d = this.opt.details(id),
      s = this.opt.entry(),
      phase = this.previewPhase ?? this.opt.phase();
    if (phase.kind === 'downloading') {
      this.downloadDialog(phase);
      return;
    }
    if (phase.kind === 'failed' && (phase.reason === 'download' || phase.reason === 'storage')) {
      if (this.last !== phase.reason) {
        this.last = phase.reason;
        p.begin(220, t('Event download paused'));
        p.text(phase.reason === 'storage' ? t('Check available storage and try again.') : t('Check your connection and try again.'), 170, 96, 14);
        p.text(t('Saved files will be reused.'), 170, 120, 13);
        p.button('close', t('Cancel'), 22, 154, 136, 43, () => this.close(), false, false, undefined, 'continue');
        p.button('retry-download', t('Retry'), 174, 154, 144, 43, () => {
          this.previewPhase = undefined;
          this.opt.retry();
        }, false, true);
        p.finish(false);
      }
      return;
    }
    const active = s.kind === 'active' && s.occurrence.id === id;
    const upcoming = s.kind === 'upcoming' && s.occurrence.id === id;
    const time = active
      ? t('Ends in {time}', { time: formatEventTime(s.seconds) })
      : upcoming && s.seconds
      ? t('Starts in {time}', { time: formatEventTime(s.seconds) })
      : upcoming
      ? t('Starting...')
      : t('Event ended');
    if (phase.kind === 'failed' && String(phase.reason) === 'occurrence_not_started') {
      this.close();
      return;
    }
    const failure = phase.kind === 'failed' ? briefingFailures[phase.reason] ?? briefingFailures.server : undefined;
    const old = this.opt.olderResults?.(id);
    const key = [
      id,
      this.compact,
      d?.name,
      d?.description,
      d?.header?.uid,
      d?.content?.stages.length,
      d?.place,
      d?.stagesReached,
      s.kind,
      active && s.joined,
      active && s.updateRequired,
      time,
      phase.kind,
      failure,
      old,
    ].join('|');
    if (this.last === key) return;
    this.last = key;
    const progress = phase.kind === 'joining' || phase.kind === 'switching';
    const rankHeight = d?.place ? 20 : 0;
    const stages = d?.content?.stages ?? [];
    // A redraw keeps how far the player scrolled each reward row in the same briefing.
    const sameEvent = this.rowsFor === id;
    const stageScroll = sameEvent ? this.stageRow?.scroll : 0, rankScroll = sameEvent ? this.rankRow?.scroll : 0;
    const stageRewards = this.stageRow = briefingRewards(p, 'stages', stages, () => this.rewards.open('stages', id),
      (prize, source) => this.rewards.inspect(prize, source, () => t('All stages')));
    const ranks = d?.content?.rewardPack.ranks ?? [];
    const rankRewards = this.rankRow = briefingRewards(p, 'ranks', ranks, () => this.rewards.open('prizes', id),
      (prize, source) => this.rewards.inspect(prize, source, () => t('By placement')));
    this.rowsFor = id;
    const bannerHeight = this.compact ? 76 : 118;
    const bannerEnd = 73 + bannerHeight;
    const body = new Container();
    const desc = p.kit.label(body, d?.description ?? '', inlineX(340, 20), bannerEnd + 10, 14, ink);
    desc.anchor.set(rightToLeft() ? 1 : 0, 0);
    if (rightToLeft()) desc.style.align = 'right';
    desc.style.wordWrap = true;
    desc.style.wordWrapWidth = 300;
    const bodyEnd = bannerEnd + Math.max(60, 16 + desc.height);
    const stageY = bodyEnd + rankHeight;
    const rankY = stageY + stageRewards.height + 5;
    const footerY = rankY + rankRewards.height + 9;
    p.begin(footerY + 65 + (failure || old ? 38 : 0), d?.name ?? t('New event'));
    if (d?.header) {
      // Cover the wide slot without distorting the disaster artwork.
      const width = 310, height = bannerHeight;
      const scale = Math.max(width / d.header.width, height / d.header.height);
      const imageWidth = d.header.width * scale, imageHeight = d.header.height * scale;
      const image = p.image(d.header, 15 + (width - imageWidth) / 2, 73 + (height - imageHeight) / 2, imageWidth, imageHeight);
      const mask = p.face.addChild(new Graphics().roundRect(15, 73, width, height, 8).fill(0xffffff));
      if (image) image.mask = mask;
    }
    const timer = p.face.addChild(new Container());
    const clock = p.kit.icon(timer, 'clock', 0, 0, 12, cream);
    const timerText = p.kit.label(timer, time, 0, 0, 12, cream, true);
    const timerWidth = placeInline([clock, timerText], 31, bannerEnd - 19, 5, 0);
    const badge = p.kit.panel(timer, 'action', 22, bannerEnd - 32, timerWidth + 20, 27);
    timer.setChildIndex(badge, 0);
    p.face.addChild(body);
    if (d?.place) p.text(t('Stage {stage} · Place {place}', { stage: d.stagesReached, place: d.place }), 20, bodyEnd + 4, 13, 300, true, ink, 0);
    stageRewards.mount(stageY, stageScroll);
    rankRewards.mount(rankY, rankScroll);
    let button = active ? (s.joined ? t('Continue') : t('Enter event')) : time;
    if (active && s.updateRequired) button = t('Update the game to play');
    if (phase.kind === 'joining') button = t('Joining...');
    if (phase.kind === 'switching') button = t('Opening evacuation map…');
    if (failure) button = t(failure[1]);
    p.button(
      'enter',
      button,
      20,
      footerY,
      300,
      50,
      () => {
        if (failure && failure[1] !== 'Retry') {
          this.close();
          return;
        }
        this.previewPhase = undefined;
        if (failure && this.opt.phase().kind === 'failed') this.opt.retry();
        else this.opt.enter(id);
      },
      !failure && (!active || s.updateRequired || progress),
      !progress
    );
    if (failure) p.text(t(failure[0]), 170, footerY + 68, 13, 308, true);
    else if (old)
      p.button(
        'older',
        this.opt.details(old)?.name ? t('Rewards from {event} are waiting', { event: this.opt.details(old)!.name }) : t('Rewards from a previous event are waiting'),
        20,
        footerY + 54,
        300,
        32,
        () => this.rewards.open('results', old)
      );
    p.finish(!progress);
  }
  private downloadDialog(phase: Extract<EntryPhase, {kind:'downloading'}>) {
    const p = this.briefing;
    if (this.last !== 'download') {
      this.last = 'download';
      p.begin(218, t('Downloading event'));
      p.kit.panel(p.face, 'bar-track', 25, 92, 290, 14);
      this.transferFill = p.kit.panel(p.face, 'bar-orange', 25, 92, 290, 14);
      this.transferLabel = p.text('', 170, 130, 15, 300, true);
      p.button('close', t('Cancel'), 85, 155, 170, 44, () => this.close(), false, false, undefined, 'continue');
      p.finish(false);
    }
    this.transferFill!.width = 290 * Math.max(0, Math.min(1, phase.progress));
    const transfer = phase.transfer;
    const kb = (bytes: number) => Math.round(bytes / 1000).toLocaleString(currentLocale());
    const speed = transfer?.sampledAt && performance.now() - transfer.sampledAt > 2000 ? 0 : transfer?.bytesPerSecond ?? 0;
    this.transferLabel!.text = transfer
      ? kb(transfer.received) + ' / ' + kb(transfer.total) + ' kB   ·   ' + kb(speed) + ' kB/s'
      : t('Checking event files…');
  }
  update(dt: number, height: number, top: number, bottom: number, y: number, blocked: boolean) {
    this.compact = height - top - bottom < 650;
    const s = this.opt.entry();
    const id = s.kind === 'results' ? s.occurrenceId : s.kind === 'hidden' ? undefined : s.occurrence.id;
    const d = id ? this.opt.details(id) : undefined;
    const update = s.kind === 'active' && s.updateRequired;
    this.entries.interactiveChildren = !blocked;
    this.tile.root.visible = !!id;
    this.tile.root.y = y;
    if (this.tile.root.visible && s.kind !== 'hidden') {
      const label =
        s.kind === 'results'
          ? (s.unclaimed ? t('Claim') : t('Checking...'))
          : update
          ? t('Update')
          : s.kind === 'upcoming' && !s.seconds
          ? t('Starting...')
          : formatEventTime(s.seconds);
      this.tile.set(
        s.kind === 'results' ? t('Event rewards') : update ? t('New event') : d?.name ?? t('New event'),
        label,
        s.kind === 'results' || (!update && this.markerCount() > 0),
        this.opt.stale(),
        update ? undefined : d?.icon,
        s.kind === 'upcoming' ? t('Upcoming') : '',
        s.kind === 'results'
      );
      if (this.opt.analytics && s.kind === 'active' && !s.updateRequired && !document.hidden && !this.entering && this.tile.available)
        this.opt.analytics.available(s.occurrence);
      if (!blocked && this.requestedPreview) {
        const screen = this.requestedPreview;
        this.requestedPreview = undefined;
        if (screen === 'briefing') this.open();
        if (id && (screen === 'stages' || screen === 'results' || screen === 'standings' || screen === 'prizes'))
          this.rewards.open(screen, id);
      }
    }
    if (this.id && s.kind === 'results') this.close();
    if (this.id) {
      this.briefing.root.visible = !this.rewards.visible;
      this.draw();
      this.stageRow?.update(dt);
      this.rankRow?.update(dt);
      this.briefing.layout(dt, height, top, bottom);
    }
    if (this.opt.phase().kind === 'switching') this.cover.show(t('Opening evacuation map…'), d?.header, height);
    else if (this.cover.root.visible) this.cover.hide();
    this.notice.update(dt, y + this.tile.height + 6);
    this.rewards.update(dt, height, top, bottom);
  }
  destroy() {
    this.cover.destroy();
    this.tile.destroy();
    this.rewards.destroy();
    this.briefing.destroy();
    this.root.destroy();
  }
}
