import { absoluteCampaignLevel } from '../economy/Balance';
import { dailyQuestsFlag, remoteConfig } from '../../remote-config/RemoteConfig';
import { BigNumber } from '../../game-data/BigNumber';
import type { GameAnalytics } from '../../analytics/GameAnalytics';
import type { GameSession } from '../GameSession';
import { dailyCashDay, nextDailyCashDay } from './CampaignDailyCash';
import { cloneDailyQuests, dailyComplete, dailyTemplate, dailyQuestRules as rules,
  type DailyQuest, type DailyQuestFamily, type DailyQuestState, type DailyReward } from '../daily-quests/DailyQuestData';
import { drawDailyBoard, drawDailyCard, drawReplacement, replacementPool, ringQuestAllowed, ringQuestTarget } from '../daily-quests/DailyQuestDraw';
import { dailyQuestDate, recordDailyQuest } from '../daily-quests/DailyQuestAnalytics';
import { dailyCardFields, grantDailyReward } from '../daily-quests/DailyQuestRewards';

export interface DailyRerollTarget { day: number; dayNumber: number; slot: number; id: string; assignedAt: number }
const quarter = new BigNumber('0.25');
const one = new BigNumber('1');

/** Campaign-only board, with reward receipts and analytics committed alongside the grant. */
export class CampaignDailyQuests {
  revision = 0;
  private committing = false;
  constructor(private readonly game: GameSession, private readonly analytics: GameAnalytics, private readonly random = Math.random) {}
  get state() { return this.game.data.dailyQuests; }
  get unlocked() {
    return absoluteCampaignLevel(this.game.data.location, this.game.levelIndex) >= rules.unlockLevel
      && remoteConfig.flag(dailyQuestsFlag, false);
  }
  get active() { return this.unlocked && !this.game.suspended && !this.game.levelFinished; }
  get completed() {
    let count = 0;
    for (const quest of this.state?.quests ?? []) if (dailyComplete(quest)) count++;
    return count;
  }
  get claimable() {
    let count = 0;
    for (const quest of this.state?.quests ?? []) if (dailyComplete(quest) && quest.claimedAt === undefined) count++;
    return count;
  }
  get bonusReady() { return !!this.state && !this.state.bonusClaimed && this.completed === rules.questsPerDay; }

  /** Clock rollback cannot shorten a saved set. Event mode defers rollover until campaign resume. */
  refresh(now = Date.now(), force = false) {
    if (!this.active || this.committing) return;
    const current = this.state;
    const venue = absoluteCampaignLevel(this.game.data.location, this.game.levelIndex);
    if (!force && current && now < current.nextResetAt && current.venue === venue) return;
    this.commit(() => {
      const old = this.state;
      if (!force && old && now < old.nextResetAt) {
        for (const quest of old.quests) {
          const row = dailyTemplate(quest.id);
          if (row.family !== 'rings' || dailyComplete(quest)) continue;
          const target = ringQuestTarget(this.game, row.seconds!);
          quest.progress.div(quest.target).mul(target);
          quest.target = target;
        }
        old.venue = venue;
        return;
      }
      const paid = old?.summary ? [...old.summary] : [];
      if (old) {
        for (const quest of old.quests) if (dailyComplete(quest) && quest.claimedAt === undefined) paid.push(this.payQuest(old, quest, 'auto_reset', now));
        if (this.bonusReady) paid.push(this.payBonus(old, 'auto_reset', now));
      }
      let nextResetAt = nextDailyCashDay(now, rules.resetHour);
      if (!old && nextResetAt - now < rules.firstDayMinimumHours * 3_600_000) nextResetAt = nextDailyCashDay(nextResetAt, rules.resetHour);
      const dayNumber = (old?.dayNumber ?? 0) + 1;
      const quests = drawDailyBoard(this.game, now, this.random, ringQuestAllowed(old?.lastRingQuestDay, dayNumber));
      const state: DailyQuestState = { day: dailyCashDay(now, rules.resetHour), dayNumber,
        nextResetAt, venue, rerollUsed: false, bonusClaimed: false,
        quests, bonus: drawDailyCard(this.game, true, this.random),
        rerollReceipts: old?.rerollReceipts ?? [], summary: paid.length ? paid : undefined,
        lastRingQuestDay: quests.some(quest => dailyTemplate(quest.id).family === 'rings') ? dayNumber : old?.lastRingQuestDay };
      this.game.data.dailyQuests = state;
      if (!old) this.analytics.record('feature_unlock', { feature_id: 'daily_quests' });
      for (const quest of state.quests) recordDailyQuest(this.analytics, state, quest, 'assigned');
    });
  }

  /** Cold action hook: copy before staging progress so the enclosing transaction can restore its reference. */
  stage(family: DailyQuestFamily, amount = one, now = Date.now()) {
    if (!this.active || !this.state) return;
    this.game.data.dailyQuests = cloneDailyQuests(this.state);
    this.advance(family, amount, now);
  }

  /** Hot fares share the wallet's deferred save; pooled threshold arithmetic allocates only on milestones. */
  earnRings(amount: BigNumber, now = Date.now()) {
    this.refresh(now);
    if (this.active) this.advance('rings', amount, now);
  }

  private advance(family: DailyQuestFamily, amount: BigNumber, now: number) {
    const state = this.state;
    if (!state || amount.compareTo(BigNumber.ZERO) <= 0) return;
    for (const quest of state.quests) {
      if (dailyTemplate(quest.id).family !== family || dailyComplete(quest)) continue;
      quest.progress.add(amount);
      if (quest.progress.compareTo(quest.target) >= 0) quest.progress.set(quest.target);
      const threshold = BigNumber.pool();
      while (quest.progressStep < 3) {
        const step = BigNumber.pool(quest.progressStep + 1);
        threshold.set(quest.target).mul(quarter).mul(step); step.free();
        if (quest.progress.compareTo(threshold) < 0) break;
        quest.progressStep++;
        recordDailyQuest(this.analytics, state, quest, 'progress', { progress_pct: quest.progressStep * 25 });
      }
      threshold.free();
      if (quest.progress.compareTo(quest.target) >= 0) {
        quest.completedAt = now;
        recordDailyQuest(this.analytics, state, quest, 'completed', {
          seconds_since_assigned: Math.max(0, Math.floor((now - quest.assignedAt) / 1000)), completed_today: this.completed });
      }
      this.revision++;
    }
  }

  claim(slot: number, dayNumber: number, now = Date.now()): DailyReward | undefined {
    this.refresh(now);
    const quest = this.state?.quests[slot - 1];
    if (!this.active || this.state?.dayNumber !== dayNumber || !quest || !dailyComplete(quest) || quest.claimedAt !== undefined) return;
    let reward: DailyReward | undefined;
    this.commit(() => { reward = this.payQuest(this.state!, this.state!.quests[slot - 1], 'tap', now); });
    return reward;
  }

  claimBonus(dayNumber: number, now = Date.now()) {
    this.refresh(now);
    if (!this.active || this.state?.dayNumber !== dayNumber || !this.bonusReady) return;
    let reward: DailyReward | undefined;
    this.commit(() => { reward = this.payBonus(this.state!, 'tap', now); });
    return reward;
  }

  private payQuest(state: DailyQuestState, quest: DailyQuest, source: 'tap' | 'auto_reset', now: number) {
    grantDailyReward(this.game.data, quest.reward, now);
    quest.claimedAt = now;
    recordDailyQuest(this.analytics, state, quest, 'claimed', { claim_source: source,
      seconds_since_completed: Math.max(0, Math.floor((now - quest.completedAt!) / 1000)), ...dailyCardFields(quest.reward) });
    if (quest.reward.kind === 'gems') this.analytics.gems('source', 'reward', 'daily_quest', quest.reward.amount);
    return quest.reward;
  }
  private payBonus(state: DailyQuestState, source: 'tap' | 'auto_reset', now: number) {
    grantDailyReward(this.game.data, state.bonus, now);
    state.bonusClaimed = true;
    this.analytics.record('daily_quest', { action: 'bonus_claimed', quest_day: dailyQuestDate(state.day), quest_day_number: state.dayNumber,
      claim_source: source, ...dailyCardFields(state.bonus), rerolled_today: state.rerollUsed });
    if (state.bonus.kind === 'gems') this.analytics.gems('source', 'reward', 'daily_quest_bonus', state.bonus.amount);
    return state.bonus;
  }

  rerollTarget(slot: number): DailyRerollTarget | undefined {
    const state = this.state, quest = state?.quests[slot - 1];
    if (!this.active || !state || !quest || state.rerollUsed || dailyComplete(quest) || !replacementPool(this.game, state.quests, quest).length) return;
    return { day: state.day, dayNumber: state.dayNumber, slot, id: quest.id, assignedAt: quest.assignedAt };
  }

  reroll(receipt: string, target: DailyRerollTarget, source: 'rewarded_ad' | 'ad_ticket' = 'rewarded_ad', now = Date.now()) {
    this.refresh(now);
    if (!receipt || !target || !this.active || !this.state) return false;
    if (this.state.rerollReceipts.includes(receipt)) return true;
    const quoted = this.rerollTarget(target.slot);
    if (!quoted || quoted.day !== target.day || quoted.dayNumber !== target.dayNumber || quoted.id !== target.id || quoted.assignedAt !== target.assignedAt) {
      // A late video still counts as a completed ad, but cannot consume the new day's reroll.
      if (source === 'rewarded_ad') this.commit(() => { this.stage('ads'); this.rememberReroll(receipt, source); });
      return source === 'rewarded_ad';
    }
    this.commit(() => {
      const state = this.state!, old = state.quests[target.slot - 1];
      const next = drawReplacement(this.game, state.quests, old, now, this.random);
      if (!next) throw Error('Daily quest reroll no longer available');
      state.quests[target.slot - 1] = next;
      state.rerollUsed = true;
      const row = dailyTemplate(next.id);
      recordDailyQuest(this.analytics, state, old, 'rerolled', { reroll_source: source,
        new_quest_id: next.id, new_quest_type: row.type, new_quest_difficulty: row.difficulty,
        new_quest_target: next.target.toSaveString(), new_reward_type: next.reward.kind, new_reward_amount: next.reward.amount.toSaveString() });
      recordDailyQuest(this.analytics, state, next, 'assigned');
      // The ad completes before its replacement is assigned; a new ads quest starts at zero.
      for (const quest of state.quests) if (quest !== next && dailyTemplate(quest.id).family === 'ads') this.advance('ads', one, now);
      this.rememberReroll(receipt, source);
    });
    return true;
  }

  private rememberReroll(receipt: string, source: 'rewarded_ad' | 'ad_ticket') {
    this.state!.rerollReceipts = [...this.state!.rerollReceipts, receipt];
    this.game.data[source === 'ad_ticket' ? 'lastTicketGrant' : 'lastAdGrant'] = receipt;
  }

  shown() {
    this.refresh();
    if (!this.active || !this.state?.quests.some(quest => !quest.shown)) return;
    this.commit(() => {
      for (const quest of this.state!.quests) if (!quest.shown) {
        quest.shown = true;
        recordDailyQuest(this.analytics, this.state!, quest, 'shown', { open_source: 'hud_button' });
      }
    });
  }

  dismissSummary() {
    if (this.state?.summary) this.commit(() => { this.state!.summary = undefined; });
  }

  complete(slot?: number) {
    this.refresh();
    if (!this.active) return;
    this.commit(() => {
      for (const quest of this.state!.quests) if ((slot === undefined || quest.slot === slot) && !dailyComplete(quest))
        this.advance(dailyTemplate(quest.id).family, quest.target, Date.now());
    });
  }
  restoreReroll() {
    this.refresh();
    if (this.active) this.commit(() => { this.state!.rerollUsed = false; });
  }

  private commit(change: () => void) {
    this.committing = true;
    try {
      this.game.inventory.commitPermanent(() => {
        if (this.state) this.game.data.dailyQuests = cloneDailyQuests(this.state);
        change();
      });
      this.revision++;
    } finally { this.committing = false; }
  }
}
