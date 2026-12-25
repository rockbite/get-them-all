import { CampaignStandingRow, standingStride as stride } from './CampaignStandingRow';
import { LeaderboardRowWindow } from './LeaderboardRowWindow';
import { Container, type Texture } from 'pixi.js';
import type { CampaignRanks } from '../../accounts/CampaignRanks';
import { LteError } from '../../lte/net/LteHttp';
import { currentLocale, t } from '../../localization';
import { inlineX, rightToLeft } from '../../localization/direction';
import { campaignTabs, type CampaignTab, type CampaignStanding } from '../../shared/campaignLeaderboard';
import { HudModal } from '../HudModal';
import { HudInput } from '../HudInput';
import { shopBack } from '../boxes/ShopTile';
import { HudKit, ink, muted } from '../HudKit';
import { loadManagerArt } from '../managers/ManagerArt';
import { ShopScroll } from '../boxes/ShopScroll';

const width = 390, gutter = 12, headerHeight = 144, footerHeight = 64;
// The pinned row floats 8 units above the footer's top rule.
const pinnedY = -56;
const headingY = 58, retryButtonY = 193, weeklyButtonY = 318, weeklyButtonWidth = 170, tabGap = 10, tabHeight = 34, tabY = 84, statusY = 186;

export class CampaignLeaderboard {
  readonly root = new Container({ label: 'Campaign leaderboard', visible: false });
  private readonly modal = new HudModal(this.root, () => this.close(), 'fullscreen');
  private readonly header = new Container();
  /** Holds Retry: under the empty-list message as in Figma, or in the header while standings are shown. */
  private readonly retrySpot = new Container();
  private readonly footer = new Container();
  private readonly heading = new Container();
  private readonly background;
  private readonly title;
  private readonly columns = new Container();
  private readonly level;
  private readonly rank;
  private readonly player;
  private readonly tabStrip = new Container();
  private tabInput?: HudInput;
  private readonly headerInput;
  private readonly footerInput;
  private readonly scroll: ShopScroll;
  private readonly pinned = new Container({ eventMode: 'none' });
  private readonly status;
  private readonly retry;
  /** Shown on Global until the player reaches Location 3: a lock, the condition and a way to the weekly tabs. */
  private readonly locked = new Container({ visible: false });
  private readonly lockedTitle;
  private readonly lockedHint;
  private readonly weeklyButton;

  private levelFormat!: Intl.NumberFormat;
  private tab: CampaignTab = 'location';
  private globalUnlocked = false;
  /** Each tab's pill face and its label, restyled when the selection changes. */
  private readonly tabs = new Map<CampaignTab, {
    face: Container; pill: ReturnType<HudKit['pill']>; label: ReturnType<HudKit['label']>; lock?: ReturnType<HudKit['icon']>; x: number; width: number;
  }>();
  private rows: (CampaignStanding | null)[] = [];
  private portraits!: ReadonlyMap<string, Texture>;
  private selfIndex = -1;
  private readonly window = new LeaderboardRowWindow(stride,
    () => this.scroll.content.addChild(this.createRow()),
    (view, index) => view.bind(this.rows[index], index === this.selfIndex));
  private self?: CampaignStanding;
  private next: number | null = 0;
  private snapshot?: string;
  private loading = false;
  private refreshAt = Infinity;
  private generation = 0;
  private listHeight = 0;
  private height = -1;
  private scale = 0;
  private top = 0;
  private bottom = 0;
  private offset = 0;

  constructor(private kit: HudKit, private ranks: CampaignRanks) {
    this.background = kit.rule(this.root, 0, 0, width, 1, 0xfaefe3);
    this.scroll = new ShopScroll(0, false, (offset, room) => this.viewport(offset, room), width - 2 * gutter);
    this.scroll.root.x = gutter;
    this.root.addChild(this.scroll.root, this.header, this.footer);
    this.header.addChild(this.heading, this.tabStrip, this.columns);
    kit.icon(this.heading, 'event-trophy', 14, 0, 28, ink);
    this.title = kit.label(this.heading, '', 34, 0, 24, ink, 'black');
    this.rank = kit.label(this.columns, '', 0, 133, 12, muted, false, .5);
    this.player = kit.label(this.columns, '', 0, 133, 12, muted, false);
    this.level = kit.label(this.columns, '', 0, 133, 12, muted, false, .5);
    this.status = kit.label(this.header, '', width / 2, statusY, 15, muted, true, .5);
    this.retry = kit.finishButton(this.header.addChild(this.retrySpot), '', width / 2 - 52, retryButtonY, 104, 30, 14);
    this.header.addChild(this.locked);
    kit.icon(this.locked, 'lock', width / 2, 214, 44, muted);
    this.lockedTitle = kit.label(this.locked, '', width / 2, 262, 15, muted, true, .5);
    this.lockedHint = kit.label(this.locked, '', width / 2, 298, 15, muted, true, .5);
    this.weeklyButton = kit.finishButton(this.locked, '', width / 2 - weeklyButtonWidth / 2, weeklyButtonY, weeklyButtonWidth, 34, 17);
    this.headerInput = new HudInput(this.header);
    kit.rule(this.footer, 0, 0, width, 1, 0xd3c3b3);
    shopBack(this.footer, kit);
    this.footerInput = new HudInput(this.footer);
    this.pinned.x = gutter;
    this.footer.addChild(this.pinned);
  }

  get isOpen() { return this.modal.open; }

  open(globalUnlocked: boolean) {
    if (this.isOpen) return;
    this.clear();
    this.globalUnlocked = globalUnlocked;
    this.tabStrip.visible = this.columns.visible = false;
    this.setStatus(t('Loading standings...'));
    this.height = -1;
    this.title.text = t('Leaderboard');
    this.title.scale.set(Math.min(1, (width - 76) / Math.max(1, this.title.getLocalBounds().width)));
    this.heading.position.set((width - this.heading.width) / 2 - 10, headingY);
    this.levelFormat = new Intl.NumberFormat(currentLocale(), { minimumFractionDigits: 2, maximumFractionDigits: 2, useGrouping: false });
    this.level.x = inlineX(width, 351);
    this.rank.text = t('Rank');
    this.rank.x = inlineX(width, 35);
    this.player.text = t('Player');
    this.player.x = inlineX(width, 111);
    this.player.anchor.x = this.player.x > width / 2 ? 1 : 0;
    this.retry.setTitle(t('Retry'));
    this.lockedTitle.text = t('Unlocks at Location 3');
    this.lockedHint.text = t('Climb the Weekly leaderboard in the meantime.');
    for (const label of [this.lockedTitle, this.lockedHint]) label.scale.set(Math.min(1, 350 / Math.max(1, label.getLocalBounds().width)));
    this.weeklyButton.setTitle(t('Go to Weekly'));
    this.headerInput.set('weekly', { x: width / 2 - weeklyButtonWidth / 2, y: weeklyButtonY, width: weeklyButtonWidth, height: 34 }, {
      label: t('Go to Weekly'), press: this.weeklyButton.press, activate: () => this.goToWeekly(),
    });
    this.headerInput.get('weekly')!.visible = false;
    this.headerInput.set('retry', { x: width / 2 - 52, y: retryButtonY, width: 104, height: 30 }, {
      label: t('Retry'), press: this.retry.press, activate: () => void this.load(),
    });
    this.footerInput.set('back', { x: inlineX(width, 6, 54), y: 3, width: 54, height: 54 }, {
      label: t('Back to venue'), activate: () => this.close(),
    });
    this.root.visible = true;
    this.modal.showModal();
    this.scroll.scrollTo(0);
    window.addEventListener('keydown', this.key);
    this.retry.face.visible = this.headerInput.get('retry')!.visible = false;
    void this.openTabs(this.generation);
  }

  private async openTabs(generation: number) {
    const order = await this.ranks.tabOrder();
    if (generation !== this.generation || !this.isOpen) return;
    this.tabInput?.destroy();
    this.tabs.clear();
    for (const child of this.tabStrip.removeChildren()) child.destroy({ children: true });
    // Remote Config decides which tabs show and in what order; the pills share the row evenly.
    const tabWidth = (width - 2 * gutter - tabGap * (order.length - 1)) / order.length;
    for (const [index, tab] of order.entries()) {
      const x = inlineX(width, gutter + index * (tabWidth + tabGap), tabWidth);
      const face = this.tabStrip.addChild(new Container());
      const pill = this.kit.pill(face, x, tabY, tabWidth, tabHeight);
      const label = this.kit.label(face, t(campaignTabs[tab]), x + tabWidth / 2, tabY + tabHeight / 2, 17, 0xffffff, true, .5);
      // A locked Global tab leads its name with a lock, the pair centred in the pill.
      const lock = tab === 'global' && !this.globalUnlocked ? this.kit.icon(face, 'lock', 0, tabY + tabHeight / 2, 16, 0xffffff) : undefined;
      const room = tabWidth - 16 - (lock ? 22 : 0);
      label.scale.set(Math.min(1, room / Math.max(1, label.width)));
      if (lock) {
        const group = 22 + label.width, start = x + (tabWidth - group) / 2;
        lock.x = rightToLeft() ? start + group - 8 : start + 8;
        label.x = rightToLeft() ? start + label.width / 2 : start + 22 + label.width / 2;
      }
      this.tabs.set(tab, { face, pill, label, lock, x, width: tabWidth });
    }
    this.tabInput = new HudInput(this.tabStrip);
    this.tab = order[0];
    this.tabStrip.visible = this.columns.visible = true;
    this.refreshTabs();
    void this.load();
  }

  private selectTab(tab: CampaignTab) {
    if (tab === this.tab) return;
    this.generation++;
    this.scroll.stop();
    this.clear();
    this.tab = tab;
    this.refreshTabs();
    this.scroll.scrollTo(0);
    this.scroll.extendContent(0);
    void this.load();
  }

  private refreshTabs() {
    this.level.text = t('City');
    for (const [tab, { face, pill, label, lock, x, width: tabWidth }] of this.tabs) {
      const selected = tab === this.tab;
      pill.tint = selected ? 0x5a4d45 : 0xe0cbbc;
      // The label is drawn white, so the tint gives white on the selected pill and ink on the others.
      label.tint = selected ? 0xffffff : ink;
      if (lock) lock.tint = label.tint;
      this.tabInput!.set(tab, { x, y: tabY, width: tabWidth, height: tabHeight }, {
        label: t(campaignTabs[tab]), disabled: selected, sound: 'tab',
        press: down => { face.y = down ? 2 : 0; },
        activate: () => this.selectTab(tab),
      });
    }
  }

  private setStatus(text: string, y = statusY) {
    this.status.text = text;
    this.status.y = y;
    this.status.scale.set(Math.min(1, 350 / Math.max(1, this.status.getLocalBounds().width)));
  }

  private close() {
    if (!this.isOpen) return;
    this.generation++;
    this.modal.close();
    this.root.visible = false;
    window.removeEventListener('keydown', this.key);
    this.scroll.stop();
    this.clear();
  }

  private showLocked() {
    this.setStatus('');
    this.locked.visible = true;
    this.columns.visible = false;
    // Remote Config may show Global alone; then there is no weekly tab to send the player to.
    const weekly = [...this.tabs.keys()].some(tab => tab !== 'global');
    this.lockedHint.visible = this.weeklyButton.face.visible = this.headerInput.get('weekly')!.visible = weekly;
  }

  private goToWeekly() {
    const weekly = [...this.tabs.keys()].find(tab => tab !== 'global');
    if (weekly) this.selectTab(weekly);
  }

  private clear() {
    this.locked.visible = false;
    // The first open clears before its controls exist.
    const weekly = this.headerInput.get('weekly');
    if (weekly) weekly.visible = false;
    this.columns.visible = this.tabStrip.visible;
    this.next = 0;
    this.loading = false;
    this.refreshAt = Infinity;
    this.clearRows();
  }

  private clearRows() {
    this.rows = [];
    this.self = this.snapshot = undefined;
    this.selfIndex = -1;
    this.window.clear();
    for (const row of this.scroll.content.removeChildren()) row.destroy({ children: true });
    for (const child of this.pinned.removeChildren()) child.destroy({ children: true });
    this.pinned.visible = false;
    const self = this.footerInput.get('self');
    if (self) self.visible = false;
  }

  private scrollToSelf() {
    if (this.selfIndex < 0) return;
    this.scroll.glideTo(this.scroll.centeredOffset((this.selfIndex + .5) * stride));
  }

  private async load() {
    const refreshWeekly = this.tab !== 'global' && this.next === null;
    if (!this.isOpen || this.loading || (this.next === null && !refreshWeekly)) return;
    if (this.tab === 'global' && !this.globalUnlocked) {
      this.showLocked();
      this.retry.face.visible = this.headerInput.get('retry')!.visible = false;
      return;
    }
    this.loading = true;
    this.refreshAt = Infinity;
    this.setStatus(this.rows.length ? '' : t('Loading standings...'));
    this.retry.face.visible = this.headerInput.get('retry')!.visible = false;
    const generation = this.generation;
    let restart = false;
    try {
      this.portraits = (await loadManagerArt()).icons;
      let nearby: CampaignStanding[] = [];
      let offset = refreshWeekly ? 0 : this.next;
      while (this.generation === generation && offset !== null) {
        const replace = refreshWeekly && offset === 0;
        const page = await this.ranks.page(offset, replace ? undefined : this.snapshot, this.tab);
        if (this.generation !== generation) return;
        if (replace) {
          const dayChanged = this.snapshot !== page.snapshot;
          this.clearRows();
          if (dayChanged) this.scroll.scrollTo(0);
        }
        if (!this.snapshot && page.self) {
          this.self = page.self;
          this.pinned.addChild(this.createRow()).bind(page.self, true);
          // Tapping the pinned row glides the list to the player's own row.
          this.footerInput.set('self', { x: gutter, y: pinnedY, width: width - 2 * gutter, height: stride - 4 }, {
            label: t('{name} (You)', { name: page.self.name }), activate: () => this.scrollToSelf(),
          });
        }
        if (page.nearby?.length) nearby = page.nearby;
        const selfId = this.self?.id;
        if (selfId !== undefined && this.selfIndex === -1) {
          const index = page.entries.findIndex(p => p.id === selfId);
          if (index >= 0) this.selfIndex = this.rows.length + index;
        }
        this.rows.push(...page.entries);
        this.next = page.next;
        offset = page.next;
        this.snapshot = page.snapshot;
        if (page.refreshAfterMs !== undefined) this.refreshAt = performance.now() + page.refreshAfterMs;
      }
      if (this.generation !== generation) return;
      if (nearby.length) {
        this.rows.push(null);
        const index = nearby.findIndex(row => row.id === this.self?.id);
        if (index >= 0) this.selfIndex = this.rows.length + index;
        this.rows.push(...nearby);
      }
      this.setStatus(this.rows.length ? '' : t('No standings yet'));
    } catch (err) {
      if (this.generation !== generation) return;
      if (err instanceof LteError && err.code === 'global_leaderboard_locked') {
        this.clear();
        this.scroll.scrollTo(0);
        this.showLocked();
      } else if (err instanceof LteError && err.code === 'standings_changed') {
        this.clear();
        this.scroll.scrollTo(0);
        restart = true;
      } else {
        this.setStatus(this.rows.length ? '' : t('Standings unavailable.'), 168);
        this.retry.face.visible = this.headerInput.get('retry')!.visible = true;
        const retryY = this.rows.length ? 123 : retryButtonY;
        this.retrySpot.y = retryY - retryButtonY;
        this.headerInput.get('retry')!.y = retryY;
      }
    } finally {
      if (this.generation === generation) {
        this.loading = false;
        this.scroll.extendContent(this.rows.length * stride);
        if (restart) void this.load();
      }
    }
  }

  private createRow() {
    return new CampaignStandingRow(this.kit, width - 2 * gutter, this.portraits, this.levelFormat);
  }

  private viewport(offset: number, room: number) {
    if (!this.isOpen) return;
    this.offset = offset;
    this.window.update(offset, room, this.rows.length);
    this.pinned.visible = !!this.self && (this.selfIndex < 0 || (this.selfIndex + 1) * stride > offset + room);
    const self = this.footerInput.get('self');
    if (self) self.visible = this.pinned.visible && this.selfIndex >= 0;
  }

  private readonly key = (e: KeyboardEvent) => {
    if (HudModal.top !== this.modal) return;
    const steps: Record<string, number> = { ArrowDown: stride, ArrowUp: -stride, PageDown: this.listHeight, PageUp: -this.listHeight };
    const step = steps[e.key];
    if (step) { e.preventDefault(); this.scroll.scrollTo(this.offset + step); }
  };

  update(dt: number, h: number, scale: number, top: number, bottom: number) {
    if (!this.isOpen) return;
    if (h !== this.height || scale !== this.scale || top !== this.top || bottom !== this.bottom) {
      this.height = h;
      this.scale = scale;
      this.top = top;
      this.bottom = bottom;
      this.background.height = h;
      this.header.y = top;
      this.footer.y = h - bottom - footerHeight;
      const y = top + headerHeight;
      // The player's own row is pinned in the space kept free above the footer.
      this.listHeight = Math.max(1, this.footer.y - y - 68);
      this.pinned.y = pinnedY;
      this.scroll.layout(y, this.listHeight, scale, this.rows.length * stride);
    }
    if (!this.loading && performance.now() >= this.refreshAt) void this.load();
    this.scroll.update(dt);
  }

  destroy() {
    this.close();
    this.modal.destroy();
    this.tabInput?.destroy();
    this.headerInput.destroy();
    this.footerInput.destroy();
    this.root.destroy({ children: true });
  }
}
