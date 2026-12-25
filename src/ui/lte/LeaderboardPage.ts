import { inlineX } from '../../localization/direction';
import { shopBack } from '../boxes/ShopTile';
import { refreshCopy } from '../boxes/refreshCopy';
import { t, plural, localeRevision } from '../../localization';
import { Container } from 'pixi.js';
import { eventRankCheat } from '../../debug/EventRankCheat';
import { rememberStanding } from '../../lte/competition/standingMotion';
import { EventStandings } from './EventStandings';
import type { StandingsResponse } from '../../lte/contract/competition';
import type { AwardItem } from '../../game/rewards/RewardItem';
import { HudInput } from '../HudInput';
import { HudKit, ink, muted } from '../HudKit';
import { HudModal } from '../HudModal';
import { ShopScroll } from '../boxes/ShopScroll';
import { loadManagerArt } from '../managers/ManagerArt';
import type { EventDetails } from './EventUiTypes';
import { drawTierItems, type InspectPrize } from './RewardTier';

export type LeaderboardTab = 'standings' | 'prizes';
const prizeGrid = { left: 82, top: 5, size: 48, columns: 5, stride: 58 };

export class LeaderboardPage {
  readonly root = new Container({ label: 'Leaderboard', visible: false });
  private readonly modal;
  private readonly background;
  private readonly header = new Container();
  private readonly footer = new Container();
  private readonly controls;
  private readonly headerInput;
  private readonly chrome = new Container();
  private readonly rows = new Container({ eventMode: 'none' });
  private readonly scroll = new ShopScroll(0, true, (offset, height) => {
    this.standings?.updateViewport(offset, height);
    this.rows.children.forEach((row, i, rows) => {
      row.renderable = row.y < offset + height && (rows[i + 1]?.y ?? this.contentHeight) > offset;
    });
  });
  private readonly items = new HudInput(this.scroll.content);
  private contentHeight = 0;
  private listTop = 0;
  private layoutKey = '';
  private standings?: EventStandings;
  private pending?: StandingsResponse;
  private standingsKey = '';
  private viewedBucket?: string;
  private revealSelf = false;
  private tab?: LeaderboardTab;

  constructor(private kit: HudKit, private storage: Storage, private inspect: InspectPrize, back: () => void,
    private select: (tab: LeaderboardTab) => void, private retry: () => void, private editProfile: () => void) {
    this.modal = new HudModal(this.root, back, 'fullscreen');
    this.background = kit.rule(this.root, 0, 0, 390, 1, 0xf3eade);
    this.root.addChild(this.scroll.root, this.header, this.footer);
    this.scroll.content.addChildAt(this.rows, 0);
    const releaseCamera = () => this.standings?.releaseCamera();
    this.scroll.root.on('wheel', releaseCamera).on('pointerdowncapture', releaseCamera);
    kit.rule(this.footer, 0, 0, 390, 1, 0xd3c3b3);
    shopBack(this.footer, kit);
    this.controls = new HudInput(this.footer);
    refreshCopy(this.footer, () => {
      this.controls.set('back', { x: inlineX(390, 6, 54), y: 3, width: 54, height: 54 }, { label: t('Back'), activate: back });
    });
    this.header.addChild(this.chrome);
    this.headerInput = new HudInput(this.header);
  }

  get moving() { return this.standings?.moving ?? false; }

  open(tab: LeaderboardTab) {
    this.tab = tab;
    this.revealSelf = tab === 'standings';
    this.clearStandings();
    this.root.visible = true;
    this.modal.showModal();
    this.scroll.scrollTo(0);
  }

  draw(details: EventDetails | undefined, data: StandingsResponse | undefined, failed: boolean) {
    const { kit, chrome, tab } = this;
    const standings = tab === 'standings';
    if (import.meta.env.DEV && standings && data && eventRankCheat.active(data.occurrenceId)) {
      data = eventRankCheat.standings(data);
    }
    this.controls.describe('back', t('Back'));
    for (const child of chrome.removeChildren()) child.destroy({ children: true });
    this.headerInput.begin();
    kit.label(chrome, data?.phase === 'final' ? t('Final standings') : t('Leaderboard'), 195, 28, 24, ink, true, .5);
    for (const [i, name] of (['standings', 'prizes'] as const).entries()) {
      const x = inlineX(390, 12 + i * 186, 180), label = name === 'standings' ? t('Standings') : t('Prizes');
      // Figma's segmented control: a dark selected tab and tan tabs on flat rounded pills.
      const face = chrome.addChild(new Container()), selected = tab === name;
      const pill = kit.pill(face, x, 53, 180, 36);
      pill.tint = selected ? 0x5b514c : 0xe2d5cf;
      kit.label(face, label, x + 90, 71, 16, selected ? 0xffffff : ink, true, .5);
      const press = (down: boolean) => { face.y = down ? 2 : 0; pill.tint = down ? 0xcabbb3 : 0xe2d5cf; };
      this.headerInput.set(name, { x, y: 53, width: 180, height: 36 },
        { label, sound: 'tab', disabled: selected, press, activate: () => this.select(name) });
    }
    const info = !standings ? details?.content ? t('Reach stage 1 to earn a rank prize') : t('Loading prizes...')
      : failed ? t('Standings unavailable.') : !data ? t('Loading standings...')
      : data.phase === 'closing' ? t('Final ranks are being calculated.') : plural('Your group · {count} player', 'Your group · {count} players', data.bucketSize);
    kit.label(chrome, info, failed && standings ? 148 : 195, 111, 14, muted, false, .5);
    if (standings && failed) {
      const button = kit.dialogButton(chrome, 'continue', 272, 98, 96, 30, false);
      kit.label(button.face, t('Retry'), 320, 113, 14, button.color, true, .5);
      this.headerInput.set('retry', { x: 272, y: 98, width: 96, height: 30 },
        { label: t('Retry'), press: button.press, activate: this.retry });
    }
    this.headerInput.end();
    this.listTop = 130;
    const pack = details?.content?.rewardPack;
    // Profile edits can change entries without changing the competition revision.
    // Keep controls, scroll gestures and any active movement on identical polls.
    const key = standings && data && JSON.stringify([localeRevision(), data.occurrenceId, data.bucketId, data.entries]);
    if (key && key === this.standingsKey) return;
    this.clearStandings();
    this.items.begin();
    for (const child of this.rows.removeChildren()) child.destroy({ children: true });
    this.contentHeight = 0;
    if (standings) {
      if (data?.entries.length) {
        if (this.viewedBucket !== data.bucketId) this.revealSelf = true;
        this.viewedBucket = data.bucketId;
        this.standings = new EventStandings(kit, data, this.scroll, this.editProfile);
        this.scroll.content.addChildAt(this.standings.root, 0);
        this.contentHeight = this.standings.height;
        this.pending = data;
        this.standingsKey = key || '';
      }
    } else for (const rank of pack?.ranks ?? []) {
      const lastBand = rank === pack?.ranks.at(-1);
      const singlePlace = rank.from === rank.to && !lastBand;
      const range = lastBand ? rank.from + '+' : singlePlace ? String(rank.from) : rank.from + '-' + rank.to;
      this.drawRow(() => singlePlace ? t('Place {place}', { place: range }) : t('Places {places}', { places: range }), rank.items, range);
    }
    this.items.end();
    this.layoutKey = '';
    // Portraits may finish loading after their row was first cached.
    void loadManagerArt().then(() => {
      for (const row of this.rows.children) if (row.isCachedAsTexture) row.updateCacheTexture();
    }).catch(() => {});
  }

  private newRow() {
    const row = this.rows.addChild(new Container());
    row.y = this.contentHeight;
    return row;
  }

  private drawRow(title: () => string, items: readonly AwardItem[] | undefined, place: string) {
    const row = this.newRow(), kit = this.kit;
    const grid = prizeGrid;
    const height = grid.top + Math.max(1, Math.ceil((items?.length ?? 0) / grid.columns)) * (grid.size + 23);
    kit.rule(row, 10, 0, 361, 1, 0xd8c4ae);
    kit.panel(row, 'quiet', inlineX(390, 9, 59), 2, 59, 59);
    kit.icon(row, 'event-trophy', inlineX(390, 38.5), 21, 20);
    const rank = kit.label(row, place, inlineX(390, 38.5), 41, 16, ink, true, .5);
    rank.scale.set(Math.min(1, 47 / rank.width));
    drawTierItems(kit, row, this.items, items, title, 0, grid, this.inspect,
      { rowY: row.y, reveal: (y, h) => this.scroll.reveal(y, h) });
    row.cacheAsTexture({ resolution: 2 });
    this.contentHeight += height;
  }

  update(dt: number, height: number, top: number, bottom: number) {
    this.scroll.update(dt);
    const scale = this.root.worldTransform.a || 1;
    const key = [height, top, bottom, scale].join('/');
    if (key !== this.layoutKey) {
      this.layoutKey = key;
      this.background.height = height;
      this.header.y = top;
      this.footer.y = height - bottom - 62;
      const y = top + this.listTop;
      this.scroll.layout(y, this.footer.y - y, scale, this.contentHeight);
    }
    if (HudModal.top !== this.modal || !this.standings) return;
    if (this.pending) {
      const previous = import.meta.env.DEV && eventRankCheat.active(this.pending.occurrenceId)
        ? eventRankCheat.remember(this.pending.self.place) : rememberStanding(this.storage, this.pending);
      this.standings.start(previous, this.revealSelf);
      this.revealSelf = false;
      this.pending = undefined;
    }
    this.standings.update(dt);
  }

  private clearStandings() {
    this.standingsKey = '';
    this.standings?.destroy();
    this.standings = undefined;
    this.pending = undefined;
  }

  close() {
    this.clearStandings();
    this.scroll.stop();
    this.modal.close();
    this.root.visible = false;
  }

  destroy() {
    this.clearStandings();
    this.modal.destroy();
    this.items.destroy();
    this.controls.destroy();
    this.headerInput.destroy();
    this.root.destroy({ children: true });
  }
}
