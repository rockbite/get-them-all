import { Container, type Renderer, type Sprite } from 'pixi.js';
import type { WebGPURenderer } from 'three/webgpu';
import type { GameSession } from '../../game/GameSession';
import type { GameMarkerManager } from '../../game-markers/GameMarkerManager';
import { dailyQuestRules, type DailyReward } from '../../game/daily-quests/DailyQuestData';
import { remainingSeconds } from '../../game/rewards/Consumables';
import { localeRevision, t } from '../../localization';
import { formatEventTime } from '../../lte/formatEventTime';
import { playSound } from '../../audio/GameSound';
import type { GameLabel } from '../GameLabel';
import { HudInput } from '../HudInput';
import type { HudKit } from '../HudKit';
import { HudTile, tileSize } from '../hud/HudTile';
import { HudModal } from '../HudModal';
import type { TopBar } from '../TopBar';
import { RingFlyout } from '../RingFlyout';
import { BoxRevealHud } from '../boxes/BoxRevealHud';
import { DailyQuestsDialog } from './DailyQuestsDialog';

export class DailyQuestsHud {
  readonly entry = new Container({ label: 'Daily quests entry' });
  readonly root = new Container();
  private readonly input = new HudInput(this.entry);
  private readonly dialog;
  private readonly reveal;
  private readonly cash;
  private readonly gems;
  private readonly tile: HudTile;
  private readonly boostRows: { root: Container; icon: Sprite; label: GameLabel }[];
  private readonly unbindMarker: () => void;
  private revision = -1;
  private language = -1;
  private second = -1;
  private completed = -1;
  private extent = tileSize;
  get open() { return this.dialog.open || this.reveal.active; }
  get revealing() { return this.reveal.active; }
  get revealRoot() { return this.reveal.root; }
  get bottom() { return this.entry.y + this.extent; }

  constructor(private readonly game: GameSession, private readonly kit: HudKit, renderer: Renderer, topbar: TopBar,
    private readonly markers: GameMarkerManager, private readonly prepare: () => void, goto: (family: string) => void) {
    this.entry.x = 326;
    // The tile and the boost rows under it move together on press.
    const face = this.entry.addChildAt(new Container(), 0);
    // HUD tile "Daily quests" (Figma 1080:131919): a plain tile, the clipboard 36 at (8, 2), the done count
    // in a 32-wide Count pill and the "!" alert when a quest can be collected.
    this.tile = new HudTile(kit, 'plain', { alias: 'daily-quest', extent: 36, x: 26, y: 20 });
    face.addChild(this.tile.root);
    // Running boosts hang under the tile as dark status pills, 2 apart: the boost's icon and its time left.
    this.boostRows = boostKeys.map((_, index) => {
      const root = face.addChild(new Container({ visible: false }));
      root.position.set(0, tileSize + boostGap + index * (boostHeight + boostGap));
      kit.panel(root, 'status-dark', 0, 0, tileSize, boostHeight);
      return { root, icon: kit.icon(root, 'boost-super-door', 8, boostHeight / 2, 12, 0xffffff),
        label: kit.label(root, '', 29.5, boostHeight / 2, 10.4, 0xffffff, true, .5) };
    });
    this.dialog = new DailyQuestsDialog(game, kit, goto, (reward, source, bonus) => this.collected(reward, source, bonus));
    this.reveal = new BoxRevealHud(kit, renderer, game);
    this.cash = new RingFlyout(kit, topbar.cashIcon, 'cash');
    this.gems = new RingFlyout(kit, topbar.gem, 'gems');
    this.root.addChild(this.dialog.root, this.cash.root, this.gems.root);
    this.input.set('daily-quests', { x: 0, y: 0, width: tileSize, height: tileSize }, {
      label: t('Daily quests'), press: down => { face.y = down ? 2 : 0; }, activate: source => this.show(source),
    });
    this.unbindMarker = markers.subscribe('daily-quests', count => this.tile.setCorner(count > 0 && 'action'));
  }

  show(source?: Container) {
    this.prepare();
    try { this.dialog.show(source); }
    catch (error) { console.error('Daily quests could not be opened', error); }
  }

  private collected(reward: DailyReward, source: Container, bonus = false) {
    if (reward.kind === 'manager_cash') this.cash.play(source, reward.amount);
    else if (reward.kind === 'gems') this.gems.play(source, reward.amount);
    else if (reward.kind === 'manager_card') {
      this.dialog.closeImmediately();
      this.reveal.open(bonus ? 'big' : 'small', [reward.managerId!], () => this.dialog.show());
    } else playSound('upgrade');
    this.markers.requestRefresh();
  }

  render(renderer: WebGPURenderer, dt: number) { return this.reveal.render(renderer, dt); }
  closeImmediately() { this.dialog.closeImmediately(); }

  update(dt: number, height: number, scale: number, top: number, bottom: number, enabled: boolean) {
    const daily = this.game.dailyQuests;
    this.entry.visible = daily.active;
    this.entry.interactiveChildren = enabled && !this.open;
    const language = localeRevision();
    if (this.revision !== daily.revision || this.language !== language) {
      const completed = daily.completed;
      if (this.completed !== completed || this.language !== language) {
        this.completed = completed;
        // The done count is orange in Figma's "1 / 5". Mark where it lands in the translated phrase.
        const marked = t('{current} / {target}', { current: countMark, target: dailyQuestRules.questsPerDay });
        const start = marked.indexOf(countMark), current = String(completed);
        const text = marked.replace(countMark, current);
        this.tile.setInner({ kind: 'count', width: countWidth, text,
          accent: start >= 0 ? [start, start + current.length] : undefined });
      }
      this.revision = daily.revision; this.language = language;
      this.input.describe('daily-quests', t('Daily quests'));
      this.markers.requestRefresh();
    }
    const second = Math.floor(Date.now() / 1000);
    if (this.second !== second) {
      this.second = second;
      let rows = 0;
      for (const key of boostKeys) {
        const remaining = remainingSeconds(this.game.data.consumableUntil, key, Date.now());
        if (!remaining) continue;
        const { icon, label } = this.boostRows[rows];
        this.kit.setIcon(icon, boostIcons[key], 12);
        label.text = formatEventTime(remaining);
        label.scale.set(1);
        label.scale.set(Math.min(1, 31 / Math.max(1, label.width)));
        rows++;
      }
      this.boostRows.forEach((row, index) => { row.root.visible = index < rows; });
      this.extent = tileSize + rows * (boostGap + boostHeight);
    }
    if (daily.active && daily.state?.summary?.length && enabled && !this.open && !HudModal.top) {
      try { this.prepare(); this.dialog.show(undefined, true); }
      catch (error) { console.error('Daily quest summary could not be shown', error); }
    }
    this.dialog.update(dt, height, top, bottom);
    this.reveal.update(dt, height, scale, top, bottom);
    this.cash.update(dt); this.gems.update(dt);
  }

  destroy() {
    this.unbindMarker();
    this.dialog.destroy(); this.reveal.destroy(); this.input.destroy();
    this.entry.destroy({ children: true }); this.root.destroy({ children: true });
  }
}
const boostKeys = ['doubleIncome', 'fivefoldIncome', 'superDoor'] as const;
/** The shop's boost art, as the daily reward tiles show it, so each row says which boost is running. */
const boostIcons: Record<(typeof boostKeys)[number], string> = {
  doubleIncome: 'shop-doubleIncome', fivefoldIncome: 'shop-fivefoldIncome', superDoor: 'boost-super-door',
};
/** Rows are the tiles' 48 × 14 status pill. */
const boostHeight = 14, boostGap = 2;
/** Figma's Count pill here is 32 wide, room for "5 / 5". */
const countWidth = 32;
/** Stands in for the count while finding where the translation puts it. */
const countMark = '\u0001';
