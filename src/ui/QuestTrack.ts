import { inlineX } from '../localization/direction';
import { localeRevision, plural, t } from '../localization';
import { playSound } from '../audio/GameSound';
import { playResourceSound } from '../audio/ResourceSound';
import { FinishReadyCue } from '../audio/FinishReadyCue';
import { CollectReadyCue } from '../audio/CollectReadyCue';
import { Container } from 'pixi.js';
import type { QuestPayout } from '../game/economy/CampaignQuestPayouts';
import type { GameSession } from '#rules/GameSession';
import { finishQuest, questGemReward, questReady, type Quest, type QuestDestination } from '#rules/economy/Quests';
import { BigNumber } from '../game-data/BigNumber';
import { subway, stationType, stationQuestIcon } from '../game/stations/StationLayout';
import { formatPrice, formatRings } from '../game-data/formatAmount';
import type { HudEffects } from '../vfx/HudEffects';
import { QuestClaimMotion } from './QuestClaimMotion';
import { questProgressCard } from './QuestProgressCard';
import { QuestCollectCard } from './QuestCollectCard';
import { TutorialFinger } from './TutorialFinger';
import { HudInput } from './HudInput';
import { HudKit, ink, placeInline } from './HudKit';
import type { VenueReward } from './LevelCompleteDialog';

const gap = 6;

type CardButton = { face: Container; id: string; label: string; disabled?: boolean; press?: (down: boolean) => void; activate: () => void };

export { twoLines } from './QuestProgressCard';

/** The level's active quests as cards under the top bar. The last quest's card turns into the finish button. */
export class QuestTrack {
  readonly root = new Container({ label: 'Quest track', eventMode: 'passive' });
  private readonly faces = this.root.addChild(new Container());
  private rewards = new Map<Quest, QuestCollectCard>();
  private readonly finger: TutorialFinger;
  private readonly reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
  private readonly input: HudInput;
  private quests?: readonly Quest[];
  /** One per card that shows progress. Each redraws its card when the progress has moved. */
  private readonly cards: (() => void)[] = [];
  private cardWidth = 0;
  private cardHeight = 0;
  private stationsMaxed = false;
  private canFinish = false;
  private finishShown = false;
  private readonly readyCue = new FinishReadyCue();
  private readonly collectCue = new CollectReadyCue();
  private collectMask = 0;
  private revision = -1;
  private languageRevision = -1;
  private readonly buttons: CardButton[] = [];

  constructor(private readonly game: GameSession, private readonly kit: HudKit,
    private readonly fx: HudEffects, readonly motion: QuestClaimMotion, private readonly onFinish: () => void,
    private readonly onGuide: (destination: QuestDestination) => void,
    private readonly venueReward: () => VenueReward | undefined) {
    this.finger = this.root.addChild(new TutorialFinger(kit));
    this.root.addChild(motion.root);
    this.input = new HudInput(this.root);
  }

  focusQuest(quest?: Quest) {
    const target = quest ?? this.game.quests.active()[0];
    if (!target) return;
    this.input.focus(this.rewards.has(target) ? 'claim-' + target.id : target.id === finishQuest && this.canFinish ? 'finish-level' : 'guide-' + target.id);
  }

  get bottom() { return this.root.y + (this.root.visible ? this.cardHeight : 0); }
  get guidingCollect() {
    return this.game.data.location === 0 && this.game.levelIndex < 2 && this.root.visible && this.rewards.size > 0;
  }

  /** `y` is the top of the cards, in HUD units. */
  layout(y: number, visible: boolean) {
    this.root.y = y;
    this.root.visible = visible;
    this.placeButtons();
  }

  update(dt: number, otherHint: boolean, covered: boolean) {
    if (this.motion.update(dt)) this.placeButtons();
    if (this.root.visible && (this.revision !== this.game.revision || this.languageRevision !== localeRevision())) this.refresh();
    if (this.root.visible && this.readyCue.update(this.game.run, this.finishShown, !covered)) playSound('finish');
    if (this.root.visible && this.quests) {
      let presented = 0;
      if (!covered) for (let i = 0; i < this.quests.length; i++) {
        const card = this.rewards.get(this.quests[i]);
        if (card && card.face.alpha >= .8) presented |= 1 << i;
      }
      if (this.collectCue.update(this.game.run, this.quests, this.collectMask, presented)) playSound('slotReady');
    }
    if (!this.guidingCollect || otherHint || (covered && !this.finger.visible)) { this.finger.visible = false; return; }
    let guided = false;
    for (const [quest, card] of this.rewards) {
      if (card.face.alpha < .8) continue;
      if (!covered && quest.id === 'admit') this.game.tutorialHintShown?.('claim_admission_quest');
      card.update(dt, this.reduced.matches);
      if (guided || card.fingerAlpha <= 0) continue;
      guided = true;
      this.finger.alpha = card.fingerAlpha;
      this.finger.pointAt(card.face.x + this.cardWidth / 2 - 40, card.face.y + this.cardHeight / 2 - 12, dt);
    }
    if (!guided) this.finger.visible = false;
  }

  private refresh() {
    this.revision = this.game.revision;
    const { game } = this, quests = game.quests.active();
    const stationsMaxed = game.quests.finishReady;
    const canFinish = stationsMaxed && game.wallet.canAfford(game.run.finishPrice);
    this.finishShown = canFinish && quests.some(quest => quest.id === finishQuest);
    let collectMask = 0;
    for (let i = 0; i < quests.length; i++) {
      const quest = quests[i];
      if (quest.id !== finishQuest && questReady(quest)) collectMask |= 1 << i;
    }
    if (this.languageRevision !== localeRevision() || collectMask !== this.collectMask || quests !== this.quests
      || stationsMaxed !== this.stationsMaxed || canFinish !== this.canFinish) {
      this.languageRevision = localeRevision();
      this.collectMask = collectMask;
      this.stationsMaxed = stationsMaxed;
      this.canFinish = canFinish;
      this.rebuild(quests);
      this.quests = quests;
    }
    for (let k = 0; k < this.cards.length; k++) this.cards[k]();
  }

  private reward(quest: Quest) {
    const session: { questReward?(q: Quest): { currency: 'gems' | 'cash'; amount: BigNumber } } & GameSession = this.game;
    return session.questReward?.(quest) ?? { currency: 'gems', amount: questGemReward };
  }

  /** Called after the reward is saved, while the claimed card is still on screen. */
  celebrate(quest: Quest, paid: QuestPayout) {
    if (!this.root.visible) return;
    const card = this.rewards.get(quest);
    if (!card) return;
    this.rewards.delete(quest);
    this.finger.visible = false;
    if (!this.reduced.matches) card.playOutline(this.fx);
    if (paid.currency === 'cash') {
      playResourceSound('cash', 'collect');
      return;
    }
    this.motion.play(this.game.quests.trackOf(quest), card.face, card.gem, formatRings(this.game.data.gems));
  }

  destroy() { this.input.destroy(); }

  private rebuild(quests: readonly Quest[]) {
    for (const child of this.faces.removeChildren()) child.destroy({ children: true });
    this.cards.length = 0;
    this.buttons.length = 0;
    const previous = this.rewards;
    this.rewards = new Map();
    const tracks = this.game.level.questsShown;
    const single = tracks === 1;
    this.cardWidth = single ? 136 : 116;
    this.cardHeight = single ? 60 : 54;
    const stride = this.cardWidth + gap;
    for (let k = 0; k < quests.length; k++) {
      const centerX = 195 + (k - (quests.length - 1) / 2) * stride;
      // A ready reward restored from a save starts settled. Rebuilding another track keeps its timing.
      const elapsed = previous.get(quests[k])?.elapsed ?? (this.quests ? 0 : .6);
      this.card(quests[k], centerX, single, this.collectMask & (1 << k) ? elapsed : undefined);
    }
    this.placeButtons();
  }

  private card(quest: Quest, centerX: number, single: boolean, collectElapsed?: number) {
    const { kit } = this, width = this.cardWidth, height = this.cardHeight;
    const face = this.faces.addChild(new Container());
    // Pivoted on its middle, so the finish button shrinks in place while it is pressed.
    face.pivot.set(width / 2, height / 2);
    face.position.set(inlineX(390, centerX), height / 2);
    this.motion.bindReplacement(this.game.quests.trackOf(quest), face);
    const reward = this.reward(quest);
    const icon = reward.currency === 'cash' ? 'cash' : 'gem';
    if (collectElapsed !== undefined) {
      const count = formatPrice(reward.amount);
      const card = new QuestCollectCard(face, kit, width, height, single, count, collectElapsed, this.reduced.matches, icon);
      this.rewards.set(quest, card);
      this.buttons.push({ face, id: 'claim-' + quest.id, label: t(reward.currency === 'cash' ? 'Collect {amount} cash for {quest}' : 'Collect {amount} gems for {quest}', { amount: count, quest: quest.title }),
        press: down => card.press(down), activate: () => {
          this.game.claimQuest(quest, reward);
          this.refresh();
        } });
      return;
    }
    if (quest.id === finishQuest && this.canFinish) {
      const payout = this.venueReward();
      const labels = [t('Finish')];
      const button = kit.finishButton(face, t('Finish'), 4, 3, width - 8, height - 8, single ? 22 : 19, payout ? -height * .15 : 0);
      if (payout) {
        button.face.addChild(this.rewardRow(payout)).position.set(width / 2, height * .69);
        labels.push(t('+{cash} cash', { cash: formatRings(payout.cash) }));
        if (payout.boxes) labels.push(plural('{count} small box', '{count} small boxes', payout.boxes));
      }
      this.buttons.push({ face, id: 'finish-level', label: labels.join(' · '), press: button.press, activate: () => {
        this.onFinish();
      } });
      return;
    }
    const objective = quest.id === finishQuest && this.stationsMaxed ? this.finishRingObjective(quest) : quest;
    this.helpButton(quest, face, t('Show how to complete: {quest}', { quest: objective.title }));
    this.progressCard(face, objective, single, quest.id === finishQuest ? 'quest-finish' : icon);
  }

  private rewardRow(reward: VenueReward) {
    const row = new Container({ label: 'Venue rewards', eventMode: 'none' });
    const { kit, cardWidth } = this;
    const items = [
      kit.icon(row, 'cash', 0, 0, 18, 0xffffff),
      kit.label(row, '+' + formatRings(reward.cash), 0, 0, 13, ink, true),
    ];
    if (reward.boxes) items.push(
      kit.icon(row, 'box-small-mini', 0, 0, 20, 0xffffff),
      kit.label(row, '×' + reward.boxes, 0, 0, 13, ink, true),
    );
    const width = placeInline(items, 0, 0, 3, .5);
    row.scale.set(Math.min(1, (cardWidth - 12) / width));
    return row;
  }

  private finishRingObjective(quest: Quest): Quest {
    const target = this.game.run.finishPrice, balance = new BigNumber();
    return { id: quest.id, guide: quest.guide, kind: 'rings', icon: 'ring', title: t('Have {amount} rings', { amount: formatPrice(target) }),
      target, progress: () => this.game.wallet.balance(balance) };
  }

  private progressCard(face: Container, quest: Quest, single: boolean, reward: string) {
    const station = quest.station;
    const artType = station !== undefined ? stationType(this.game.level, station) : undefined;
    const stationObjective = station !== undefined && (quest.icon === 'quest-level'
      || (quest.icon === 'quest-open' && artType && artType !== subway));
    const art = stationObjective ? stationQuestIcon(this.game.level, station) : { icon: quest.icon, tint: 0xffffff };
    const { setCount, setFill } = questProgressCard(face, this.kit, this.cardWidth, this.cardHeight, single, quest.title, art, reward);
    if (quest.kind === 'rings') {
      const goal = quest.target;
      const progress = quest.progress;
      const target = formatPrice(goal);
      this.cards.push(() => {
        const current = progress();
        setCount(t('{current} / {target}', { current: formatRings(current), target }));
        const ratio = BigNumber.pool(current).div(goal);
        setFill(current.compareToNumber(0) > 0 ? ratio.toNativeFloat() : 0);
        ratio.free();
      });
      return;
    }

    let previous = -1;
    this.cards.push(() => {
      const current = Math.floor(Math.min(quest.target, Math.max(0, quest.progress())));
      if (current === previous) return;
      previous = current;
      setCount(t('{current} / {target}', { current, target: quest.target }));
      setFill(current / quest.target);
    });
  }

  private helpButton(quest: Quest, face: Container, label: string) {
    this.buttons.push({ face, id: 'guide-' + quest.id, label, activate: () => {
      if (!this.game.quests.active().includes(quest)) return;
      this.onGuide(quest.guide());
    } });
  }

  /** Each actionable card keeps a hit area aligned with its face. */
  private placeButtons() {
    this.input.begin();
    for (const button of this.buttons) {
      const { face } = button;
      this.input.set(button.id, { x: face.x - this.cardWidth / 2, y: face.y - this.cardHeight / 2, width: this.cardWidth, height: this.cardHeight }, {
        label: button.label, disabled: button.disabled || face.alpha < .8,
        press: button.press ?? (down => { if (!face.destroyed) face.scale.set(down ? .96 : 1); }),
        activate: button.activate,
      });
    }
    this.input.end();
  }
}
