import { Container, Graphics } from 'pixi.js';
import { BigNumber } from '../../game-data/BigNumber';
import { formatRings } from '../../game-data/formatAmount';
import type { GameSession } from '../../game/GameSession';
import { dailyComplete, dailyTemplate, dailyQuestRules, type DailyQuest, type DailyReward } from '../../game/daily-quests/DailyQuestData';
import { localeRevision, plural, t } from '../../localization';
import { inlineX, rightToLeft } from '../../localization/direction';
import { formatEventTime } from '../../lte/formatEventTime';
import { HudDialog } from '../HudDialog';
import type { HudInput } from '../HudInput';
import { HudKit, ink, placeInline } from '../HudKit';
import { rewardTile } from '../rewards/RewardWidget';
import { wrapToFit } from '../twoLines';
import { dailyQuestIcon, dailyQuestTitle, dailyRewardBadge, dailyRewardIcon, dailyRewardName } from './dailyQuestCopy';

/*
 * Figma "Daily Quests" (1069:105522). Figma positions are inside the 330-unit panel body. The game's panel art
 * adds a five-unit shadow margin, so every Figma coordinate sits five units further right and down here.
 *
 * Figma scrolls the quest list in a 330-unit well. A day always has five quests (DailyQuestData checks the count),
 * so the well is as tall as the five cards and the panel grows to keep Figma's 21-unit margin below it.
 */
const listX = 15, listY = 149, listWidth = 310, listInset = 5, gap = 8;
const mainHeight = 84, compactHeight = 58, bonusHeight = 56;
const listHeight = listInset + mainHeight + (dailyQuestRules.questsPerDay - 1) * (gap + compactHeight) + listInset;
const width = 340, height = listY + listHeight + 21, cardWidth = 300;
const summaryRowHeight = 50, summaryRowStep = 54, summaryListY = 61;
const card = 0xfdf3e8, inset = 0xdecab6, mainCard = 0xffdb99, readyOutline = 0xffb547, well = 0xe8ddd0;
const barTrack = 0x0e0911, barOrange = 0xfe790d, barGreen = 0x93e342, checkGreen = 0x66ae4c, disabledLabel = 0x8c7e72;
const badgeOrange = 0xf57920, sparkleGlow = 0xff7931;
const barWidth = 170, barHeight = 12;
/** Room the card-shadow nine-patch leaves around a card for its blur, as `pad` in tools/bake-card-shadow.mjs. */
const shadowPad = 8;

type Status = 0 | 1 | 2; // In progress, ready to claim, claimed.
const questStatus = (quest: DailyQuest): Status => quest.claimedAt !== undefined ? 2 : dailyComplete(quest) ? 1 : 0;
interface Row { id: string; target: BigNumber; progress: BigNumber; status: Status; bar: Bar }
interface Bar { fill: Graphics; label: ReturnType<HudKit['label']>; color: number }

/** The live campaign board in Figma's layout: the bonus card on top, the five quests in a well below it. */
export class DailyQuestsDialog {
  readonly dialog: HudDialog;
  get root() { return this.dialog.root; }
  get open() { return this.dialog.modal.open; }
  private summary = false;
  private drawnRevision = -1;
  private language = -1;
  private second = -1;
  private status = '';
  private shownStatus = '';
  private clock?: { icon: ReturnType<HudKit['icon']>; label: ReturnType<HudKit['label']> };
  private readonly rows: Row[] = [];
  private day = -1;
  private bonusClaimed = false;

  constructor(private readonly game: GameSession, private readonly kit: HudKit,
    private readonly goto: (family: string) => void, private readonly collected: (reward: DailyReward, source: Container, bonus?: boolean) => void) {
    this.dialog = new HudDialog(kit, 'daily-quests', .58, () => this.close());
  }

  show(source?: Container, summary = false) {
    if (!this.game.dailyQuests.active) return;
    this.summary = summary;
    this.status = '';
    this.drawnRevision = -1;
    if (!summary) this.game.dailyQuests.shown();
    this.draw();
    this.dialog.open(source);
  }
  close() {
    if (this.summary) this.game.dailyQuests.dismissSummary();
    this.dialog.close();
  }
  closeImmediately() { this.dialog.closeImmediately(); }

  update(dt: number, viewHeight: number, top: number, bottom: number) {
    if (!this.open) return;
    this.dialog.layout(width, this.summary ? this.summaryHeight() : height, viewHeight, top, bottom);
    this.dialog.update(dt);
    if (!this.game.dailyQuests.active) { this.closeImmediately(); return; }
    if (this.drawnRevision === -1 || this.language !== localeRevision()) this.draw();
    else if (this.drawnRevision !== this.game.dailyQuests.revision) this.refreshRows();
    this.tick();
  }

  /** The reset countdown, or a failed claim's message in its place. */
  private tick() {
    const clock = this.clock;
    if (!clock) return;
    const second = Math.max(0, Math.ceil(((this.game.dailyQuests.state?.nextResetAt ?? 0) - Date.now()) / 1000));
    if (second === this.second && this.status === this.shownStatus) return;
    this.second = second; this.shownStatus = this.status;
    clock.icon.visible = !this.status;
    clock.label.text = this.status || t('New quests in {time}', { time: formatEventTime(second) });
    clock.label.scale.set(1);
    clock.label.scale.set(Math.min(1, 280 / Math.max(1, clock.label.width)));
    placeInline(this.status ? [clock.label] : [clock.icon, clock.label], width / 2, 63, 6, .5);
  }

  private refreshRows() {
    const state = this.game.dailyQuests.state;
    if (!state) return;
    if (this.summary || this.day !== state.dayNumber || this.bonusClaimed !== state.bonusClaimed) { this.draw(); return; }
    for (const quest of state.quests) {
      const row = this.rows[quest.slot - 1];
      if (!row || row.id !== quest.id || row.target.compareTo(quest.target) !== 0 || row.status !== questStatus(quest)) { this.draw(); return; }
    }
    // Live progress moves the retained bars and counters without rebuilding the list.
    for (const quest of state.quests) {
      const row = this.rows[quest.slot - 1];
      if (row.progress.compareTo(quest.progress) === 0) continue;
      this.setQuestBar(row.bar, quest);
      row.progress.set(quest.progress);
    }
    this.drawnRevision = this.game.dailyQuests.revision;
  }

  private draw() {
    const daily = this.game.dailyQuests, state = daily.state;
    if (!state) return;
    this.drawnRevision = daily.revision; this.language = localeRevision();
    this.day = state.dayNumber; this.bonusClaimed = state.bonusClaimed;
    this.rows.length = 0;
    for (const child of this.dialog.face.removeChildren()) child.destroy({ children: true });
    this.dialog.input.begin();
    this.clock = undefined; this.second = -1; this.shownStatus = '';
    if (this.summary) this.drawSummary();
    else {
      this.kit.dialogPanel(this.dialog.face, 0, width, height, t('Daily quests'));
      this.dialog.closeButton(inlineX(width, width - 34), 32, t('Close'), () => this.close());
      const icon = this.kit.icon(this.dialog.face, 'clock', 0, 63, 16, ink);
      const label = this.kit.label(this.dialog.face, '', 0, 63, 13, ink, true);
      icon.alpha = label.alpha = .7;
      this.clock = { icon, label };
      this.tick();
      this.drawBonus(20, 83, state.dayNumber);
      // Figma "Quest list": the inset well behind the quest cards.
      this.dialog.face.addChild(new Graphics().roundRect(listX, listY, listWidth, listHeight, 10).fill(well));
      let y = listY + listInset;
      for (const quest of state.quests) {
        const main = quest.slot === 1;
        this.drawQuest(quest, state.dayNumber, listX + listInset, y, main);
        y += (main ? mainHeight : compactHeight) + gap;
      }
    }
    this.dialog.input.end();
  }

  /** Figma "Daily Quests/All-quests bonus": the five-quest bar and its manager card on the fixed header card. */
  private drawBonus(x: number, y: number, dayNumber: number) {
    const daily = this.game.dailyQuests, state = daily.state!, face = this.dialog.face;
    const status: Status = state.bonusClaimed ? 2 : daily.bonusReady ? 1 : 0;
    const root = face.addChild(new Container());
    root.position.set(x, y);
    this.card(root, bonusHeight, status === 2 ? inset : card, status === 1, status !== 2);
    const content = root.addChild(new Container());
    content.alpha = status === 2 ? .5 : 1;
    this.kit.icon(content, 'manager-cards', this.at(17.5), 17.5, 29, 0xffffff);
    this.title(content, t('Complete all quests'), 34, 18, 14, 148, false);
    const bar = this.bar(content, 9, 35, daily.completed >= dailyQuestRules.questsPerDay ? barGreen : barOrange);
    this.setBar(bar, daily.completed / dailyQuestRules.questsPerDay,
      t('{current} / {target}', { current: daily.completed, target: dailyQuestRules.questsPerDay }));
    // The bonus card is drawn at claim time, so the tile shows the generic manager card.
    this.tileArt(content, plural('{count} manager card', '{count} manager cards', 1), 'manager-cards', '×1', 186, 7);
    if (status === 2) this.kit.icon(root, 'check', this.at(263), 28, 30, checkGreen);
    else this.button(root, this.dialog.input, 'daily-bonus', t('Claim'), x, y, 233, 12, status === 1 ? 'green' : 'gray', source => {
      const claimed = daily.claimBonus(dayNumber); if (claimed) this.collected(claimed, source, true);
    });
    if (status === 1) this.kit.icon(root, 'upgrade-marker', this.at(289), 14, 18, 0xffffff);
  }

  /** Figma "Daily Quests/Main quest" for the first slot, "Quest row · compact" for the others. */
  private drawQuest(quest: DailyQuest, dayNumber: number, x: number, y: number, main: boolean) {
    const status = questStatus(quest), root = this.dialog.face.addChild(new Container());
    root.position.set(x, y);
    // The main quest's card starts ten units down, under its tag.
    const top = main ? 10 : 0, cardHeight = main ? mainHeight - top : compactHeight;
    const cardRoot = root.addChild(new Container());
    cardRoot.y = top;
    if (main) {
      this.card(cardRoot, cardHeight, mainCard, status === 1, true, true);
      cardRoot.alpha = status === 2 ? .6 : 1;
    } else this.card(cardRoot, cardHeight, status === 2 ? inset : card, status === 1, status !== 2);
    const content = root.addChild(new Container());
    content.alpha = status === 2 ? .5 : 1;
    const iconY = main ? 38.5 : 17.5;
    // The venue upgrades icon is a white glyph; Figma draws it in ink. The other quest icons are full-colour art.
    const icon = dailyQuestIcon(quest);
    this.kit.icon(content, icon, this.at(main ? 19.5 : 17.5), iconY, 23, icon === 'upgrades' ? ink : 0xffffff);
    this.title(content, dailyQuestTitle(quest), main ? 36 : 34, main ? 32 : 18.5, 12, main ? 143 : 148, main);
    const barY = main ? 59 : 35;
    const bar = this.bar(content, 9, barY, status === 0 ? barOrange : barGreen);
    this.setQuestBar(bar, quest);
    this.tile(content, quest.reward, 186, main ? 28 : 7);
    if (main) this.mainTag(root, status === 2);
    const buttonX = main ? 234 : 233, buttonY = main ? 33 : 13;
    if (status === 2) this.kit.icon(root, 'check', this.at(main ? 264 : 263), main ? 50 : 29, 30, checkGreen);
    else if (status === 1) {
      this.button(root, this.dialog.input, 'daily-claim-' + quest.slot, t('Claim'), x, y, buttonX, buttonY, 'green', source => {
        const reward = this.game.dailyQuests.claim(quest.slot, dayNumber); if (reward) this.collected(reward, source);
      });
      this.kit.icon(root, 'upgrade-marker', this.at(main ? 290 : 289), main ? 35 : 15, 18, 0xffffff);
    } else this.button(root, this.dialog.input, 'daily-go-' + quest.slot, t('Go'), x, y, buttonX, buttonY, 'blue', () => {
      this.closeImmediately(); this.goto(dailyTemplate(quest.id).family);
    });
    this.rows.push({ id: quest.id, target: new BigNumber().set(quest.target), progress: new BigNumber().set(quest.progress), status, bar });
  }

  /** Figma's orange "Main Quest" tag with its sparkle, sitting on the card's top edge. */
  private mainTag(parent: Container, faded: boolean) {
    const tag = parent.addChild(new Container());
    tag.alpha = faded ? .5 : 1;
    const label = this.kit.label(tag, t('Main Quest'), 0, 10.5, 12, 0xffffff, 'shadow', .5);
    label.scale.set(Math.min(1, 110 / Math.max(1, label.width)));
    const pillWidth = Math.max(75, label.width + 14), left = this.at(9, pillWidth);
    label.x = left + pillWidth / 2;
    tag.addChildAt(new Graphics()
      .roundRect(left, 4, pillWidth, 17, 8.5).fill({ color: 0x402e21, alpha: .19 })
      .roundRect(left, 2, pillWidth, 17, 8.5).fill(badgeOrange), 0);
    const sparkleX = rightToLeft() ? left + 4.5 : left + pillWidth + 4.5 - 9;
    this.kit.icon(tag, 'quest-glint', sparkleX, 5, 17, sparkleGlow).alpha = .45;
    this.kit.icon(tag, 'quest-glint', sparkleX, 5, 10, 0xffffff);
  }

  /** Figma "Panel/Card": cream with a soft drop shadow, an inset well when claimed, an orange outline when ready. */
  private card(parent: Container, cardHeight: number, color: number, ready: boolean, raised: boolean, highlight = false) {
    // Figma: drop shadow x 0, y 2, blur 5, #362E29 at 24%, baked by tools/bake-card-shadow.mjs.
    if (raised) this.kit.panel(parent, 'card-shadow', -shadowPad, 2 - shadowPad, cardWidth + 2 * shadowPad, cardHeight + 2 * shadowPad);
    const g = parent.addChild(new Graphics());
    // The main quest's inner highlight is a white lip along its top edge.
    if (highlight) g.roundRect(0, 0, cardWidth, cardHeight, 10).fill(0xffffff).roundRect(0, 2, cardWidth, cardHeight - 2, 10).fill(color);
    else g.roundRect(0, 0, cardWidth, cardHeight, 10).fill(color);
    if (ready) g.roundRect(1.25, 1.25, cardWidth - 2.5, cardHeight - 2.5, 8.75).stroke({ color: readyOutline, width: 2.5 });
  }

  private title(parent: Container, text: string, x: number, y: number, size: number, maxWidth: number, wrap: boolean) {
    const label = this.kit.label(parent, '', this.at(x), y, size, ink, 'black');
    if (rightToLeft()) { label.anchor.x = 1; label.style.align = 'right'; }
    if (wrap) { wrapToFit(label, text, maxWidth); label.style.lineHeight = size + 3; }
    else { label.text = text; label.scale.set(Math.min(1, maxWidth / Math.max(1, label.width))); }
    return label;
  }

  /** Figma "Progress/Bar": a translucent track, an orange or green fill, the count in ink across it. */
  private bar(parent: Container, x: number, y: number, color: number): Bar {
    const left = this.at(x, barWidth);
    parent.addChild(new Graphics().roundRect(left, y, barWidth, barHeight, barHeight / 2).fill({ color: barTrack, alpha: .24 }));
    const fill = parent.addChild(new Graphics());
    fill.position.set(left, y);
    const label = this.kit.label(parent, '', left + barWidth / 2, y + barHeight / 2, 11, ink, true, .5);
    return { fill, label, color };
  }
  private setBar(bar: Bar, fraction: number, count: string) {
    const fillWidth = barWidth * Math.max(0, Math.min(1, fraction));
    bar.fill.clear();
    // Below a full cap the fill keeps its rounded height and grows from the bar's start.
    if (fillWidth > 0) {
      const w = Math.max(barHeight, fillWidth);
      bar.fill.roundRect(rightToLeft() ? barWidth - w : 0, 0, w, barHeight, barHeight / 2).fill(bar.color);
    }
    bar.label.text = count;
    bar.label.scale.set(Math.min(1, (barWidth - 12) / Math.max(1, bar.label.getLocalBounds().width)));
  }
  private setQuestBar(bar: Bar, quest: DailyQuest) {
    const fraction = BigNumber.pool(quest.progress).div(quest.target);
    // A bounded display ratio only; objective math and comparisons stay in BigNumber.
    this.setBar(bar, Math.min(1, fraction.toNativeFloat()), t('{current} / {target}', { current: formatRings(quest.progress), target: formatRings(quest.target) }));
    fraction.free();
  }

  /** Figma "Reward/Tile" at 41 units, the same tile the shop and event rewards use. */
  private tile(parent: Container, reward: DailyReward, x: number, y: number, area = cardWidth) {
    // Figma tints the ×2 ring income tile yellow, like rings, where the shop uses green.
    this.tileArt(parent, dailyRewardName(reward), dailyRewardIcon(reward), dailyRewardBadge(reward), x, y, area,
      reward.kind === 'double_income' ? 'ring' : undefined);
  }
  private tileArt(parent: Container, name: string, icon: string, badge: string, x: number, y: number, area = cardWidth, finish?: string) {
    const size = 41;
    rewardTile(this.kit, parent, { name, icon, badge, finish, caption: false }, size).position.set(inlineX(area, x, size), y);
  }

  /** A 60 × 32 clay button. Gray is Figma's disabled Claim on the bonus card before all five quests are done. */
  private button(parent: Container, input: HudInput, id: string, label: string, ox: number, oy: number, x: number, y: number,
    color: 'blue' | 'green' | 'gray', action: (source: Container) => void, w = 60, h = 32, size = 16, area = cardWidth) {
    x = inlineX(area, x, w);
    let press: (down: boolean) => void = () => {};
    if (color === 'gray') {
      this.kit.clay(parent, 'gray', x, y, w, h);
      const text = this.kit.label(parent, label, x + w / 2, y + (h - 4) / 2, size, disabledLabel, true, .5);
      text.scale.set(Math.min(1, (w - 12) / Math.max(1, text.width)));
    } else press = this.kit.finishButton(parent, label, x, y, w, h, size, 0, color).press;
    input.set(id, { x: ox + x, y: oy + y - 3, width: w, height: h + 6 }, { label, disabled: color === 'gray', press, activate: source => {
      try { action(source); } catch (error) {
        console.error('Daily quest action could not be saved', error);
        this.status = t('Could not collect the reward. Please try again.'); this.second = -1;
      }
    } });
  }

  private at(x: number, w = 0) { return inlineX(cardWidth, x, w); }

  private summaryHeight() {
    const count = this.game.dailyQuests.state?.summary?.length ?? 0;
    return summaryListY + count * summaryRowStep - 4 + 16 + 47 + 21;
  }
  /** Figma "Rewards from yesterday's quests": one inset row per reward that was paid at the reset, then Collect. */
  private drawSummary() {
    const face = this.dialog.face, rewards = this.game.dailyQuests.state?.summary ?? [], h = this.summaryHeight();
    this.kit.panel(face, 'panel', 0, 0, width, h);
    const heading = this.kit.label(face, t("Rewards from yesterday's quests"), width / 2 - 14, 32, 16, ink, 'black', .5);
    heading.scale.set(Math.min(1, (width - 100) / Math.max(1, heading.width)));
    this.dialog.closeButton(inlineX(width, width - 34), 32, t('Close'), () => this.close());
    rewards.forEach((reward, i) => {
      const row = face.addChild(new Container());
      row.position.set(15, summaryListY + i * summaryRowStep);
      row.addChild(new Graphics().roundRect(0, 0, listWidth, summaryRowHeight, 10).fill(well));
      this.tile(row, reward, 16, 4, listWidth);
      const name = this.kit.label(row, dailyRewardName(reward), inlineX(listWidth, 72), 25, 16, ink, 'black');
      if (rightToLeft()) name.anchor.x = 1;
      name.scale.set(Math.min(1, 222 / Math.max(1, name.width)));
    });
    const y = summaryListY + rewards.length * summaryRowStep - 4 + 16;
    this.button(face, this.dialog.input, 'daily-summary-collect', t('Collect'), 0, 0, 20, y, 'green', () => this.close(), 300, 47, 18, width);
  }

  destroy() { this.dialog.destroy(); }
}
