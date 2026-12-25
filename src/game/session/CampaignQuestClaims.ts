import type { GameSession } from '../GameSession';
import type { GameAnalytics } from '../../analytics/GameAnalytics';
import { stationProgress } from '../../analytics/GameAnalyticsRegistry';
import { campaignQuestCash, questGemInterval, type QuestPayout } from '../economy/CampaignQuestPayouts';
import { finishQuest, questGemReward, type Quest } from '../economy/Quests';
import { ordinaryQuestCash } from '../managers/ManagerEconomy';
import { levels } from '../economy/Balance';

export class CampaignQuestClaims {
  constructor(private readonly game: GameSession, private readonly telemetry: GameAnalytics, private readonly requireCurrent: () => void) {}

  private get usesQuestCadence() {
    return this.game.data.location * levels.length + this.game.levelIndex + 1 >= this.game.data.questPayouts.fromVisit;
  }

  /** Ordinary cards quote what they would pay if claimed next. */
  reward(quest: Quest): QuestPayout {
    if (quest.id === finishQuest) return { currency: 'cash', amount: this.game.venueReward.cash };
    if (this.usesQuestCadence) {
      return this.game.data.questPayouts.position === questGemInterval - 1
        ? { currency: 'gems', amount: questGemReward } : { currency: 'cash', amount: campaignQuestCash };
    }
    const cash = Boolean(this.game.quests.indexOf(quest) % 2) !== this.game.data.questCashFirst;
    return cash ? { currency: 'cash', amount: ordinaryQuestCash } : { currency: 'gems', amount: questGemReward };
  }

  claim(quest: Quest, displayed?: QuestPayout) {
    const reward = this.reward(quest);
    if (displayed && (reward.currency !== displayed.currency || !reward.amount.equals(displayed.amount))) return false;
    if (this.game.levelFinished || !this.game.quests.claim(quest, () => {
      this.requireCurrent();
      const state = this.game.data.analytics, pending = state.pending.length;
      const tutorial = { ...state.tutorial }, priorStep = state.nextTutorialStep;
      const priorPosition = this.game.data.questPayouts.position;
      try {
        if (this.usesQuestCadence) this.game.data.questPayouts.position = (priorPosition + 1) % questGemInterval;
        // The receipt, cadence, wallet and telemetry share the same save.
        this.game.creditCurrency(reward.currency, reward.amount, () => {
          this.telemetry.record('quest', { action: 'claimed', quest_id: quest.id, venue_id: this.game.level.id,
            quest_number: this.game.quests.indexOf(quest) + 1, reward_currency: reward.currency, reward_amount: reward.amount.toSaveString(),
            ...stationProgress(this.game.run.stationLevels, this.game.level.maxStationLevel) });
          if (quest.id === 'admit') this.telemetry.tutorial('complete', 'claim_admission_quest');
          if (reward.currency === 'gems') this.telemetry.gems('source', 'reward', 'quest', reward.amount);
        });
      } catch (error) {
        this.game.data.questPayouts.position = priorPosition;
        state.pending.length = pending;
        state.tutorial = tutorial;
        state.nextTutorialStep = priorStep;
        throw error;
      }
    })) return false;
    if (quest.id === 'admit') this.game.tutorial.events.emit('admission-quest-claimed');
    this.game.onQuestCollected?.(quest, reward);
    if (reward.currency === 'gems') this.game.tutorial.events.emit('gem-earned');
    return true;
  }

}
